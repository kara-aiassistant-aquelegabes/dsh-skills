/**
 * Shared source-file helpers and folder threshold for the AGENTS.md index
 * generator, the Python audit and the plugin audit.
 */
import path from 'node:path'

export const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.rs'])

export const IGNORED_DIRS = new Set([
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
  'target',
])

export const FILE_LINE_THRESHOLD = 200

/**
 * Whether a file name is an indexable source file.
 *
 * @param {string} name - base file name.
 * @returns {boolean}
 */
export function isSourceFile(name) {
  const lower = name.toLowerCase()
  if (/\.d\.(?:[cm]?ts)$/.test(lower)) return false
  if (/\.min\.(?:js|mjs|cjs)$/.test(lower)) return false
  return SOURCE_EXTENSIONS.has(path.extname(lower))
}

/**
 * Count physical lines, not counting a trailing newline as an extra line.
 *
 * @param {string} text - file content.
 * @returns {number}
 */
export function countPhysicalLines(text) {
  if (text.length === 0) return 0
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines.length
}

/**
 * Whether a folder qualifies for an AGENTS.md index.
 *
 * A folder meets the source threshold with two or more direct source files or
 * any source file above 200 lines. An existing managed block keeps the folder
 * in recursive runs even below the source threshold.
 *
 * @param {Array<{lines: number}>} files - direct source files of the folder.
 * @param {{hasManagedBlock?: boolean}} [options]
 * @returns {boolean}
 */
export function meetsIndexThreshold(files, { hasManagedBlock = false } = {}) {
  if (hasManagedBlock) return true
  return files.length >= 2 || files.some((file) => file.lines > FILE_LINE_THRESHOLD)
}
