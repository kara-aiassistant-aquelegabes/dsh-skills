/**
 * Orchestrator for audit-python.
 *
 * Discovers Python source files, applies the 400-line ceiling, delegates the
 * PEP 8 and house-style findings to the shared analyzer, and runs the
 * AGENTS.md index check.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { analyzePythonFiles } from '../python/analyze.mjs'
import { checkAgentsIndex } from './index.mjs'

const SKILL = 'coding-standards'
const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  'build',
  'dist',
  'coverage',
  'vendor',
  '.tox',
])

/**
 * Audit one Python project directory.
 *
 * @param {string} projectDir - project root.
 * @param {{agentsIndex?: string, lineLength?: number}} [options]
 * @returns {{ok: boolean, problems: object[], warnings: object[], summary: {problems: number, files: number}}}
 */
export function auditPython(projectDir, options = {}) {
  const root = path.resolve(projectDir)
  const files = discoverPythonFiles(root)
  const problems = []
  const problemKeys = new Set()

  /** Append one diagnostic once. */
  function push(list, seen, rule, file, line, message) {
    const entry = {
      file: file.replaceAll('\\', '/'),
      line: Number.isInteger(line) && line > 0 ? line : 1,
      rule,
      skill: SKILL,
      message,
    }
    const key = `${entry.file}:${entry.line}:${entry.rule}:${entry.message}`
    if (seen.has(key)) return
    seen.add(key)
    list.push(entry)
  }

  const addProblem = (rule, file, line, message) => push(problems, problemKeys, rule, file, line, message)

  for (const file of files) {
    if (file.lines > 400) {
      addProblem(
        'source-file-length',
        file.relative,
        401,
        `file has ${file.lines} lines, above the 400-line ceiling`,
      )
    }
  }

  if (files.length > 0) {
    const analyzed = analyzePythonFiles(
      files.map((file) => ({ relative: file.relative, text: file.text })),
      { lineLength: options.lineLength ?? 79, commentLineLength: 72 },
    )
    for (const result of analyzed) {
      for (const finding of result.findings) {
        addProblem(finding.rule, result.relative, finding.line, finding.message)
      }
    }
    checkAgentsIndex({
      root,
      files,
      agentsIndexOption: options.agentsIndex,
      addProblem,
    })
  }

  problems.sort((left, right) =>
    left.file.localeCompare(right.file) ||
    left.line - right.line ||
    left.rule.localeCompare(right.rule) ||
    left.message.localeCompare(right.message),
  )

  return {
    ok: problems.length === 0,
    problems,
    warnings: [],
    summary: { problems: problems.length, files: files.length },
  }
}

function discoverPythonFiles(root) {
  const files = []
  walk(root, '', files)
  files.sort((left, right) => left.relative.localeCompare(right.relative))
  return files
}

function walk(root, relativeDir, files) {
  const directory = relativeDir === '' ? root : path.join(root, relativeDir)
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const relative = relativeDir === '' ? entry.name : `${relativeDir}/${entry.name}`
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue
      walk(root, relative, files)
      continue
    }
    if (!entry.isFile()) continue
    if (path.extname(entry.name).toLowerCase() !== '.py') continue
    if (!isFile(full)) continue
    const text = normalizePythonText(readFileSync(full, 'utf8'))
    files.push({ relative, fullPath: full, text, lines: countPhysicalLines(text) })
  }
}

function isFile(fullPath) {
  try {
    return statSync(fullPath).isFile()
  } catch {
    return false
  }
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
