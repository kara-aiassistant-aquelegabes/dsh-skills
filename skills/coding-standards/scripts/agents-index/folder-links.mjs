import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  BEGIN_MARKER,
  FOLDER_INDEXES_BEGIN_MARKER,
  FOLDER_INDEXES_END_MARKER,
  extractMarkdownLinkTargets,
  readFolderIndexesBlock,
  renderFolderIndexes,
  updateFolderIndexesContent,
} from './markdown.mjs'
import { IGNORED_DIRS } from './threshold.mjs'

const WRITE_HINT = 'run agents-index.mjs --write --recursive'

/**
 * Resolve the root of a recursive run from its first explicit target.
 *
 * The git top-level wins when the target lives inside a worktree; otherwise
 * the resolved target itself is the root.
 *
 * @param {string} targetPath - first explicit folder target.
 * @returns {string} absolute root directory.
 */
export function resolveRoot(targetPath) {
  const resolved = path.resolve(targetPath)
  try {
    const result = spawnSync('git', ['-C', resolved, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
    })
    if (!result.error && result.status === 0) {
      const top = result.stdout.trim()
      if (top !== '') return path.resolve(top)
    }
  } catch {
    // Git is optional; fall back to the explicit target.
  }
  return resolved
}

/**
 * Maintain the folder-indexes managed block in root and ancestor AGENTS.md files.
 *
 * @param {string} root - root directory of the recursive run.
 * @returns {{ changedFiles: string[], errors: string[] }} written files and errors.
 */
export function writeFolderIndexes(root) {
  const rootPath = path.resolve(root)
  const { indexes, managedFiles } = scanTree(rootPath)
  const targets = new Map()
  for (const index of indexes) {
    let directory = path.resolve(path.dirname(index.folder))
    while (directory === rootPath || isStrictDescendant(directory, rootPath)) {
      if (directory === rootPath || existsSync(path.join(directory, 'AGENTS.md'))) {
        targets.set(path.join(directory, 'AGENTS.md'), directory)
      }
      if (directory === rootPath) break
      const parent = path.dirname(directory)
      if (parent === directory) break
      directory = parent
    }
  }
  for (const managed of managedFiles) {
    if (!targets.has(managed.file)) targets.set(managed.file, managed.folder)
  }

  const changedFiles = []
  const errors = []
  const ordered = [...targets.entries()].sort(([left], [right]) =>
    compareText(displayFilePath(left), displayFilePath(right)),
  )
  for (const [agentsPath, directory] of ordered) {
    const existing = existsSync(agentsPath) ? readFileSync(agentsPath, 'utf8') : null
    if (existing === null && path.resolve(directory) !== rootPath) continue
    const block = renderFolderIndexes(expectedEntries(rootPath, directory, indexes))
    let next
    try {
      next = updateFolderIndexesContent(existing, block, folderTitle(rootPath))
    } catch (error) {
      errors.push(`agents-index: ${displayFilePath(agentsPath)}: ${error.message}`)
      continue
    }
    if (next === null || next === existing) continue
    writeFileSync(agentsPath, next, 'utf8')
    changedFiles.push(agentsPath)
  }
  return { changedFiles, errors }
}

/**
 * Check folder-index links and managed blocks without writing.
 *
 * @param {string} root - root directory of the recursive run.
 * @returns {string[]} actionable error lines.
 */
export function checkFolderIndexes(root) {
  const rootPath = path.resolve(root)
  const { indexes, managedFiles } = scanTree(rootPath)
  const errors = []
  for (const index of indexes) {
    const ancestorFile = nearestAncestorAgentsFile(rootPath, index.folder)
    const indexDisplay = displayFilePath(index.file)
    if (!existsSync(ancestorFile)) {
      errors.push(missingLinkMessage(displayFilePath(ancestorFile), indexDisplay))
      continue
    }
    const content = readFileSync(ancestorFile, 'utf8')
    if (!hasLinkToFile(content, ancestorFile, rootPath, index.file)) {
      errors.push(missingLinkMessage(displayFilePath(ancestorFile), indexDisplay))
    }
  }

  for (const managed of managedFiles) {
    const content = readFileSync(managed.file, 'utf8')
    let state
    try {
      state = readFolderIndexesBlock(content)
    } catch (error) {
      errors.push(`agents-index: ${displayFilePath(managed.file)}: ${error.message}`)
      continue
    }
    if (!state.present) continue
    const fileDisplay = displayFilePath(managed.file)
    const entryList = expectedEntries(rootPath, managed.folder, indexes)
    const expected = renderFolderIndexes(entryList)
    if (expected === '') {
      errors.push(`stale folder indexes block: ${fileDisplay}; ${WRITE_HINT}`)
      continue
    }
    if (state.block === expected) continue
    const actualPaths = new Set(parseBlockEntries(state.block).map((entry) => entry.path))
    const expectedPaths = entryList.map((entry) => entry.path)
    const missing = expectedPaths.filter((item) => !actualPaths.has(item)).sort(compareText)
    const stale = [...actualPaths].filter((item) => !expectedPaths.includes(item)).sort(compareText)
    if (missing.length === 0 && stale.length === 0) {
      errors.push(`out of date folder indexes: ${fileDisplay}; ${WRITE_HINT}`)
      continue
    }
    for (const item of missing) {
      errors.push(`missing folder index entry: ${fileDisplay} lacks ${item}; ${WRITE_HINT}`)
    }
    for (const item of stale) {
      errors.push(`stale folder index entry: ${fileDisplay} lists ${item}; ${WRITE_HINT}`)
    }
  }
  return errors
}

function scanTree(rootPath) {
  const indexes = []
  const managedFiles = []
  walk(rootPath, rootPath, indexes, managedFiles)
  indexes.sort((left, right) => compareText(left.relative, right.relative))
  managedFiles.sort((left, right) =>
    compareText(relativePosix(rootPath, left.file), relativePosix(rootPath, right.file)),
  )
  return { indexes, managedFiles }
}

function walk(rootPath, directory, indexes, managedFiles) {
  const agentsPath = path.join(directory, 'AGENTS.md')
  if (existsSync(agentsPath)) {
    const content = readFileSync(agentsPath, 'utf8')
    if (content.includes(BEGIN_MARKER) && directory !== rootPath) {
      indexes.push({
        folder: directory,
        file: agentsPath,
        relative: relativePosix(rootPath, agentsPath),
      })
    }
    if (
      content.includes(FOLDER_INDEXES_BEGIN_MARKER) ||
      content.includes(FOLDER_INDEXES_END_MARKER)
    ) {
      managedFiles.push({ folder: directory, file: agentsPath })
    }
  }
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch (error) {
    throw new Error(`cannot read ${directory}: ${error.message}`)
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || IGNORED_DIRS.has(entry.name)) continue
    walk(rootPath, path.join(directory, entry.name), indexes, managedFiles)
  }
}

function expectedEntries(rootPath, directory, indexes) {
  const absoluteDirectory = path.resolve(directory)
  const directoryRelative = relativePosix(rootPath, absoluteDirectory) || '.'
  const entries = []
  for (const index of indexes) {
    if (!isStrictDescendant(index.folder, absoluteDirectory)) continue
    entries.push({
      path: index.relative,
      target: path.posix.relative(directoryRelative, index.relative),
    })
  }
  return entries.sort((left, right) => compareText(left.path, right.path))
}

function nearestAncestorAgentsFile(rootPath, indexFolder) {
  const fallback = path.join(rootPath, 'AGENTS.md')
  let directory = path.resolve(path.dirname(indexFolder))
  while (true) {
    const agentsPath = path.join(directory, 'AGENTS.md')
    if (existsSync(agentsPath)) return agentsPath
    if (directory === rootPath) return fallback
    const parent = path.dirname(directory)
    if (parent === directory) return fallback
    directory = parent
  }
}

function hasLinkToFile(content, containingFile, rootPath, targetFile) {
  const target = path.resolve(targetFile)
  const containingDir = path.dirname(path.resolve(containingFile))
  for (const raw of extractMarkdownLinkTargets(content)) {
    const cleaned = cleanLinkTarget(raw)
    if (cleaned === '') continue
    const candidates = cleaned.startsWith('/')
      ? [path.resolve(rootPath, cleaned.replace(/^\/+/u, ''))]
      : [path.resolve(containingDir, cleaned), path.resolve(rootPath, cleaned)]
    if (candidates.some((candidate) => candidate === target)) return true
  }
  return false
}

function cleanLinkTarget(raw) {
  let value = raw.trim()
  if (value === '' || value.startsWith('#')) return ''
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(value) || value.startsWith('//')) return ''
  value = value.split('#')[0].split('?')[0].replaceAll('\\', '/')
  if (value === '') return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function parseBlockEntries(block) {
  const entries = []
  for (const line of block.split(/\r?\n/)) {
    const match = /^\s*[-*]\s+\[([^\]]+)\]\(([^)]+)\)\s*$/u.exec(line)
    if (!match) continue
    entries.push({ path: match[1].trim().replaceAll('\\', '/'), target: match[2].trim() })
  }
  return entries
}

function missingLinkMessage(fileDisplay, indexDisplay) {
  return `missing folder index link: ${fileDisplay} does not link ${indexDisplay}; ${WRITE_HINT}`
}

function isStrictDescendant(directory, ancestor) {
  const relative = path.relative(path.resolve(ancestor), path.resolve(directory))
  if (relative === '' || path.isAbsolute(relative)) return false
  return relative !== '..' && !relative.startsWith(`..${path.sep}`)
}

function relativePosix(rootPath, targetPath) {
  return path.relative(rootPath, targetPath).split(path.sep).join('/')
}

function folderTitle(rootPath) {
  return path.basename(rootPath) || rootPath
}

function displayFilePath(filePath) {
  return path.relative(process.cwd(), filePath) || filePath
}

function compareText(left, right) {
  if (left === right) return 0
  return left < right ? -1 : 1
}
