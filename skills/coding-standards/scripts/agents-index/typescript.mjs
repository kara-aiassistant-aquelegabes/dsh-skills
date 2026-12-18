/**
 * TypeScript compiler resolution for agents-index.
 *
 * Keeps the --typescript, AGENTS_INDEX_TYPESCRIPT and sibling-clone lookup
 * behavior in one module so Python-only folders never load TypeScript.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'agents-index.mjs')
const SCRIPTS_DIR = path.dirname(SCRIPT)

/**
 * Load a compatible TypeScript compiler API.
 *
 * @param {string[]} targetPaths
 * @param {{typescript?: string|null, check?: boolean}} options
 * @returns {object}
 */
export function loadTypeScript(targetPaths, options) {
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

  const bases = [...targetPaths, process.cwd(), SCRIPTS_DIR].map((directory) =>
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
