#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseSource } from './agents-index/parse.mjs'
import { loadTypeScript } from './agents-index/typescript.mjs'
import {
  BEGIN_MARKER,
  renderIndex,
  readDescriptions,
  updateAgentsContent,
} from './agents-index/markdown.mjs'
import { analyzePythonFiles } from './python/analyze.mjs'

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py'])
const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  '.tox',
])
const USAGE = `Usage: node agents-index.mjs --write|--check [--recursive] [--typescript <path>] <folder>...

Generate or check per-folder AGENTS.md function indexes.

Options:
  --write      Create or update AGENTS.md files
  --check      Report drift and missing descriptions without writing
  --recursive  Process subfolders that qualify or already have an index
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
python3 or python (3.10 or newer); Python-only folders do not need TypeScript.

Exit codes: 0 success, 1 drift/parse/missing description, 2 usage or environment error.`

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
    return run(folders, options)
  } catch (error) {
    console.error(`agents-index: ${error.message}`)
    return error.exitCode ?? 2
  }
}

function parseArgs(argv) {
  const options = { write: false, check: false, recursive: false, help: false, paths: [], typescript: null }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--write') options.write = true
    else if (argument === '--check') options.check = true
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

function run(folders, options) {
  let typescript = null
  const getTypeScript = () => {
    if (typescript === null) typescript = loadTypeScript(options.paths, options)
    return typescript
  }
  let failed = false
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
      console.log(`updated: ${displayPath}`)
    }

    for (const item of result.missing) {
      console.error(`missing description: ${item.file}:${item.name} (${displayPath})`)
      failed = true
    }
  }
  return failed ? 1 : 0
}

function processFolder(folder, explicit, options, getTypeScript) {
  const sourceFiles = readSourceFiles(folder)
  const agentsPath = path.join(folder, 'AGENTS.md')
  const existing = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : null

  if (!explicit) {
    const qualifies =
      sourceFiles.length >= 2 ||
      sourceFiles.some((file) => file.lines > 200) ||
      (existing !== null && existing.includes(BEGIN_MARKER))
    if (!qualifies) return { skipped: true }
  }

  const parsedFiles = []
  const scriptFiles = sourceFiles.filter((file) => path.extname(file.name).toLowerCase() !== '.py')
  const pythonFiles = sourceFiles.filter((file) => path.extname(file.name).toLowerCase() === '.py')
  if (scriptFiles.length > 0) {
    const typescript = getTypeScript()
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
  parsedFiles.sort((left, right) => left.name.localeCompare(right.name))

  const previous = readDescriptions(existing)
  const { block, missing } = renderIndex(parsedFiles, previous)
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

function isSourceFile(name) {
  const lower = name.toLowerCase()
  if (/\.d\.(?:[cm]?ts)$/.test(lower)) return false
  if (/\.min\.(?:js|mjs|cjs)$/.test(lower)) return false
  return SOURCE_EXTENSIONS.has(path.extname(lower))
}

function countPhysicalLines(text) {
  if (text.length === 0) return 0
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines.length
}

function normalizePythonText(text) {
  return text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n')
}

function display(filePath) {
  return path.relative(process.cwd(), filePath) || filePath
}

process.exitCode = main(process.argv.slice(2))
