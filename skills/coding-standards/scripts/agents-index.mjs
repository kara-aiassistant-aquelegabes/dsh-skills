#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSource } from './agents-index/parse.mjs'
import {
  BEGIN_MARKER,
  renderIndex,
  readDescriptions,
  updateAgentsContent,
} from './agents-index/markdown.mjs'

const SCRIPT = fileURLToPath(import.meta.url)
const HERE = path.dirname(SCRIPT)
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'vendor'])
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
under the target or current-directory ancestors.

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
    const typescript = loadTypeScript(options.paths, options)
    return run(folders, options, typescript)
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

function loadTypeScript(targetPaths, options) {
  const explicit = []
  if (options.typescript) explicit.push({ label: '--typescript', value: options.typescript })
  if (process.env.AGENTS_INDEX_TYPESCRIPT) {
    explicit.push({ label: 'AGENTS_INDEX_TYPESCRIPT', value: process.env.AGENTS_INDEX_TYPESCRIPT })
  }
  for (const source of explicit) {
    const typescript = loadFromDirectory(source.value)
    if (isCompilerApi(typescript)) return typescript
    throw typeScriptError(
      `cannot load a compatible typescript compiler API from ${source.label} ${source.value}; the path must be a project directory, a node_modules directory, or the typescript package directory`,
      targetPaths,
      options,
    )
  }

  const bases = [...targetPaths, process.cwd(), HERE].map((directory) =>
    path.join(path.resolve(directory), '__agents_index__.js'),
  )
  for (const base of bases) {
    const typescript = tryRequireTypescript(base)
    if (isCompilerApi(typescript)) return typescript
  }

  const clones = findSiblingClones(targetPaths)
  for (const clone of clones) {
    const typescript = tryRequireTypescript(path.join(clone, '__agents_index__.js'))
    if (isCompilerApi(typescript)) return typescript
  }

  throw typeScriptError(
    'cannot find a compatible typescript compiler API; pass --typescript <path> (project directory, node_modules directory, or typescript package directory) or set AGENTS_INDEX_TYPESCRIPT to that path; nothing was found in the target folders, the current directory, this skill checkout, or a sibling dsh-skills clone',
    targetPaths,
    options,
    clones[0],
  )
}

function loadFromDirectory(value) {
  const directory = path.resolve(value)
  for (const candidate of [directory, path.join(directory, 'typescript')]) {
    if (!isTypescriptPackage(candidate)) continue
    const typescript = requireTypescriptPackage(candidate)
    if (isCompilerApi(typescript)) return typescript
  }
  return tryRequireTypescript(path.join(directory, '__agents_index__.js'))
}

function isTypescriptPackage(directory) {
  const manifest = path.join(directory, 'package.json')
  if (!existsSync(manifest)) return false
  try {
    return JSON.parse(readFileSync(manifest, 'utf8')).name === 'typescript'
  } catch {
    return false
  }
}

function requireTypescriptPackage(directory) {
  try {
    return createRequire(import.meta.url)(directory)
  } catch (error) {
    if (error && error.code === 'MODULE_NOT_FOUND') return null
    throw error
  }
}

function tryRequireTypescript(base) {
  try {
    return createRequire(base)('typescript')
  } catch (error) {
    if (error && error.code === 'MODULE_NOT_FOUND') return null
    throw error
  }
}

function findSiblingClones(targetPaths) {
  const clones = []
  const seen = new Set()
  for (const input of [...targetPaths, process.cwd()]) {
    let directory = path.resolve(input)
    while (true) {
      for (const suffix of ['dsh-skills', path.join('projects', 'dsh-skills')]) {
        const candidate = path.join(directory, suffix)
        if (seen.has(candidate)) continue
        seen.add(candidate)
        if (isDirectory(candidate)) clones.push(candidate)
      }
      const parent = path.dirname(directory)
      if (parent === directory) break
      directory = parent
    }
  }
  return clones
}

function isDirectory(directory) {
  try {
    return statSync(directory).isDirectory()
  } catch {
    return false
  }
}

function typeScriptError(reason, targetPaths, options, clone) {
  const folders = targetPaths.map((input) => shellQuote(path.resolve(input))).join(' ')
  const mode = options.check ? '--check' : '--write'
  const lines = [`agents-index: ${reason}`]
  if (!clone) {
    lines.push(
      'Clone dsh-skills, run npm install once in the clone, then run:',
      `  cd dsh-skills && node skills/coding-standards/scripts/agents-index.mjs ${folders} ${mode}`,
    )
  } else {
    const cloneScript = path.join(clone, 'skills/coding-standards/scripts/agents-index.mjs')
    const script = existsSync(cloneScript) ? cloneScript : SCRIPT
    lines.push(
      `Detected a dsh-skills clone at ${clone}. Install its dependencies if needed, then run:`,
      `  cd ${shellQuote(clone)} && node ${shellQuote(script)} ${folders} ${mode}`,
    )
  }
  const error = new Error(lines.join('\n'))
  error.exitCode = 2
  return error
}

function shellQuote(value) {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`
}

function isCompilerApi(typescript) {
  return (
    Boolean(typescript) &&
    typeof typescript.createSourceFile === 'function' &&
    Boolean(typescript.ScriptTarget) &&
    typescript.ScriptTarget.Latest !== undefined &&
    Boolean(typescript.ScriptKind)
  )
}

function run(folders, options, typescript) {
  let failed = false
  for (const folder of folders) {
    const result = processFolder(folder.path, folder.explicit, options, typescript)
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

function processFolder(folder, explicit, options, typescript) {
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
  for (const file of sourceFiles) {
    let functions
    try {
      functions = parseSource(file.fullPath, file.text, typescript)
    } catch (error) {
      return { error: `${display(file.fullPath)}: ${error.message}` }
    }
    if (functions.length > 0) parsedFiles.push({ name: file.name, functions })
  }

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
    const text = readFileSync(fullPath, 'utf8')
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

function display(filePath) {
  return path.relative(process.cwd(), filePath) || filePath
}

process.exitCode = main(process.argv.slice(2))
