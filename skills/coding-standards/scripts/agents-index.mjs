#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseSource } from './agents-index/parse.mjs'
import { parseRustSource } from './agents-index/rust.mjs'
import { loadTypeScript } from './agents-index/typescript.mjs'
import { checkFolderIndexes, resolveRoot, writeFolderIndexes } from './agents-index/folder-links.mjs'
import {
  BEGIN_MARKER,
  renderDataFolder,
  renderIndex,
  readDescriptions,
  updateAgentsContent,
} from './agents-index/markdown.mjs'
import { IGNORED_DIRS, countPhysicalLines, isSourceFile, meetsIndexThreshold } from './agents-index/threshold.mjs'
import { analyzePythonFiles } from './python/analyze.mjs'

const USAGE = `Usage: node agents-index.mjs --write|--check [--recursive] [--typescript <path>] <folder>...

Generate or check per-folder AGENTS.md function indexes.

Options:
  --write      Create or update AGENTS.md files
  --check      Report drift, missing descriptions and folder-index link
               drift without writing
  --fill-from-comments
               With --write only: insert a one-line /** ... */ summary
               harvested from @returns text or a detached comment above
               each function missing a description. JavaScript and
               TypeScript only; Python and Rust files are not rewritten.
  --recursive  Process subfolders that qualify or already have an index,
               and maintain or check folder-index links in AGENTS.md files
  --typescript <path>
               Directory with the typescript compiler API: a project
               directory, a node_modules directory, or the typescript package
               directory. Overrides AGENTS_INDEX_TYPESCRIPT and automatic
               resolution.
  --help       Show this message

Environment:
  AGENTS_INDEX_TYPESCRIPT  Same as --typescript when the flag is absent.

Without an explicit path, typescript is resolved from the target folders, the
current directory, this skill checkout, then sibling dsh-skills clones found
under the target or current-directory ancestors. Python files use PYTHON,
python3 or python (3.10 or newer). Rust files use the bundled dependency-free
parser and need neither TypeScript nor Python. Python-only and Rust-only
folders do not need TypeScript.

Exit codes: 0 success, 1 drift/parse/missing description/missing folder-index
link, 2 usage or environment error.`

function main(argv) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(`agents-index: ${error.message}`)
    console.error('')
    console.error(USAGE)
    return 2
  }
  if (options.help) {
    console.log(USAGE)
    return 0
  }

  try {
    const folders = collectFolders(options.paths, options.recursive)
    const root = options.recursive ? resolveRoot(options.paths[0]) : null
    return run(folders, options, root)
  } catch (error) {
    console.error(`agents-index: ${error.message}`)
    return error.exitCode ?? 2
  }
}

function parseArgs(argv) {
  const options = {
    write: false,
    check: false,
    fillFromComments: false,
    recursive: false,
    help: false,
    paths: [],
    typescript: null,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--write') options.write = true
    else if (argument === '--check') options.check = true
    else if (argument === '--fill-from-comments') options.fillFromComments = true
    else if (argument === '--recursive') options.recursive = true
    else if (argument === '--help' || argument === '-h') options.help = true
    else if (argument === '--typescript' || argument.startsWith('--typescript=')) {
      const value = argument === '--typescript' ? argv[index + 1] : argument.slice('--typescript='.length)
      if (!value || value.startsWith('-')) throw new Error('--typescript requires a path')
      options.typescript = value
      if (argument === '--typescript') index += 1
    } else if (argument.startsWith('-')) throw new Error(`unknown option ${argument}`)
    else options.paths.push(argument)
  }
  if (options.help) return options
  if (options.write && options.check) throw new Error('--write and --check are mutually exclusive')
  if (options.fillFromComments && !options.write) throw new Error('--fill-from-comments requires --write')
  if (!options.write && !options.check) throw new Error('choose --write or --check')
  if (options.paths.length === 0) throw new Error('missing folder path')
  return options
}

function collectFolders(inputs, recursive) {
  const folders = new Map()
  for (const input of inputs) {
    const resolved = path.resolve(input)
    let stats
    try {
      stats = statSync(resolved)
    } catch {
      throw new Error(`not a directory: ${input}`)
    }
    if (!stats.isDirectory()) throw new Error(`not a directory: ${input}`)
    folders.set(resolved, true)
    if (recursive) collectSubfolders(resolved, folders)
  }
  return [...folders.entries()].map(([folder, explicit]) => ({ path: folder, explicit }))
}

function collectSubfolders(directory, folders) {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    throw new Error(`cannot read ${directory}: ${error.message}`)
  }
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory() || IGNORED_DIRS.has(entry.name)) continue
    const child = path.join(directory, entry.name)
    if (!folders.has(child)) folders.set(child, false)
    collectSubfolders(child, folders)
  }
}

function run(folders, options, root) {
  let typescript = null
  const getTypeScript = () => {
    if (typescript === null) typescript = loadTypeScript(options.paths, options)
    return typescript
  }
  let failed = false
  const reportedUpdates = new Set()
  const reportUpdated = (agentsPath) => {
    const line = `updated: ${display(agentsPath)}`
    if (reportedUpdates.has(line)) return
    reportedUpdates.add(line)
    console.log(line)
  }
  for (const folder of folders) {
    const result = processFolder(folder.path, folder.explicit, options, getTypeScript)
    if (result.skipped) continue
    if (result.error) {
      console.error(`agents-index: ${result.error}`)
      failed = true
      continue
    }

    const displayPath = path.relative(process.cwd(), result.agentsPath) || result.agentsPath
    if (options.check) {
      if (result.changed) {
        console.log(`out of date: ${displayPath}`)
        failed = true
      }
    } else if (result.changed) {
      reportUpdated(result.agentsPath)
    }

    for (const item of result.missing) {
      console.error(`missing description: ${item.file}:${item.name} (${displayPath})`)
      failed = true
    }
  }
  if (options.recursive) {
    if (options.write) {
      const { changedFiles, errors } = writeFolderIndexes(root)
      for (const file of changedFiles) reportUpdated(file)
      for (const error of errors) {
        console.error(error)
        failed = true
      }
    } else {
      for (const error of checkFolderIndexes(root)) {
        console.error(error)
        failed = true
      }
    }
  }
  return failed ? 1 : 0
}

function processFolder(folder, explicit, options, getTypeScript) {
  const sourceFiles = readSourceFiles(folder)
  const agentsPath = path.join(folder, 'AGENTS.md')
  const existing = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : null

  const hasManagedBlock = existing !== null && existing.includes(BEGIN_MARKER)
  if (!explicit && !meetsIndexThreshold(sourceFiles, { hasManagedBlock })) {
    return { skipped: true }
  }

  const parsedFiles = []
  const scriptFiles = sourceFiles.filter((file) => {
    const extension = path.extname(file.name).toLowerCase()
    return extension !== '.py' && extension !== '.rs'
  })
  const pythonFiles = sourceFiles.filter((file) => path.extname(file.name).toLowerCase() === '.py')
  const rustFiles = sourceFiles.filter((file) => path.extname(file.name).toLowerCase() === '.rs')
  let typescript = null
  if (scriptFiles.length > 0) {
    typescript = getTypeScript()
    for (const file of scriptFiles) {
      let functions
      try {
        functions = parseSource(file.fullPath, file.text, typescript)
      } catch (error) {
        return { error: `${display(file.fullPath)}: ${error.message}` }
      }
      if (functions.length > 0) parsedFiles.push({ name: file.name, functions })
    }
  }
  if (pythonFiles.length > 0) {
    const results = analyzePythonFiles(pythonFiles.map((file) => ({ relative: file.name, text: file.text })))
    for (const result of results) {
      const syntax = result.findings.find((finding) => finding.rule === 'python-syntax')
      if (syntax) {
        return { error: `${display(path.join(folder, result.relative))}: ${syntax.message}` }
      }
      if (result.functions.length > 0) parsedFiles.push({ name: result.relative, functions: result.functions })
    }
  }
  if (rustFiles.length > 0) {
    for (const file of rustFiles) {
      let functions
      try {
        functions = parseRustSource(file.text)
      } catch (error) {
        return { error: `${display(file.fullPath)}: ${error.message}` }
      }
      if (functions.length > 0) parsedFiles.push({ name: file.name, functions })
    }
  }
  parsedFiles.sort((left, right) => left.name.localeCompare(right.name))

  const previous = readDescriptions(existing)
  if (options.fillFromComments && typescript) {
    const fillError = fillMissingDescriptions(parsedFiles, scriptFiles, previous, typescript)
    if (fillError) return { error: fillError }
  }
  let block
  let missing
  if (parsedFiles.length === 0 && meetsIndexThreshold(sourceFiles)) {
    block = renderDataFolder(sourceFiles.map((file) => file.name))
    missing = []
  } else {
    const rendered = renderIndex(parsedFiles, previous)
    block = rendered.block
    missing = rendered.missing
  }
  let next
  try {
    next = updateAgentsContent(existing, block, path.basename(path.resolve(folder)))
  } catch (error) {
    return { error: `${display(agentsPath)}: ${error.message}` }
  }
  if (next === null) return { skipped: true }

  const changed = next !== existing
  if (options.write && changed) writeFileSync(agentsPath, next, 'utf8')
  return { changed, missing, agentsPath }
}

function fillMissingDescriptions(parsedFiles, scriptFiles, previous, typescript) {
  const byName = new Map(scriptFiles.map((file) => [file.name, file]))
  for (const entry of parsedFiles) {
    const file = byName.get(entry.name)
    if (!file) continue
    const missing = entry.functions.filter(
      (fn) => !fn.description?.trim() && !hasStoredDescription(previous, entry.name, fn.name),
    )
    for (const fn of missing) {
      if (!fn.harvest?.summary) {
        console.error(`agents-index: no harvestable comment for ${entry.name}:${fn.name}`)
      }
    }
    const candidates = missing
      .filter((fn) => fn.harvest?.summary && Number.isInteger(fn.harvest.insertLine))
      .sort((left, right) => right.harvest.insertLine - left.harvest.insertLine)
    if (candidates.length === 0) continue

    const lines = file.text.split('\n')
    const crlf = file.text.includes('\r\n')
    for (const fn of candidates) {
      const at = fn.harvest.insertLine - 1
      if (at < 0 || at > lines.length) continue
      const indent = lines[at]?.match(/^\s*/)?.[0] ?? ''
      lines.splice(at, 0, `${indent}/** ${oneLineSummary(fn.harvest.summary)} */${crlf ? '\r' : ''}`)
    }
    const nextText = lines.join('\n')
    writeFileSync(file.fullPath, nextText, 'utf8')
    file.text = nextText
    try {
      entry.functions = parseSource(file.fullPath, nextText, typescript)
    } catch (error) {
      return `${display(file.fullPath)}: ${error.message}`
    }
  }
  return null
}

function hasStoredDescription(previous, fileName, functionName) {
  const value = previous.get(`${fileName}\u0000${functionName}`)?.trim()
  return Boolean(value) && !value.startsWith('TODO:')
}

function oneLineSummary(summary) {
  return String(summary).replace(/\s+/g, ' ').replace(/\*\//g, '* /').trim()
}

function readSourceFiles(folder) {
  const files = []
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !isSourceFile(entry.name)) continue
    const fullPath = path.join(folder, entry.name)
    const raw = readFileSync(fullPath, 'utf8')
    const text = path.extname(entry.name).toLowerCase() === '.py' ? normalizePythonText(raw) : raw
    files.push({ name: entry.name, fullPath, text, lines: countPhysicalLines(text) })
  }
  files.sort((left, right) => left.name.localeCompare(right.name))
  return files
}

function normalizePythonText(text) {
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
}

function display(filePath) {
  return path.relative(process.cwd(), filePath) || filePath
}

process.exitCode = main(process.argv.slice(2))
