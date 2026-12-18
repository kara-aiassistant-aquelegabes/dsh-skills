/**
 * Node wrapper around analyze.py.
 *
 * Sends file text as JSON and returns parsed functions and PEP 8 findings.
 * Target code is only parsed, never imported or executed.
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ANALYZER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'analyze.py')

/** Error raised when no usable Python 3.10+ interpreter is available. */
export class PythonUnavailableError extends Error {
  /** Creates the error with an actionable message. */
  constructor(message) {
    super(message)
    this.name = 'PythonUnavailableError'
  }
}

/**
 * Parse Python files and return their functions and style findings.
 *
 * @param {{relative: string, text: string}[]} files
 * @param {{lineLength?: number, commentLineLength?: number}} [options]
 * @returns {{relative: string, functions: object[], findings: object[]}[]}
 */
export function analyzePythonFiles(files, options = {}) {
  if (!Array.isArray(files) || files.length === 0) return []
  const lineLength = options.lineLength ?? 79
  const commentLineLength = options.commentLineLength ?? 72
  const payload = JSON.stringify({
    files: files.map((file) => ({ relative: file.relative, text: file.text })),
    line_length: lineLength,
    comment_line_length: commentLineLength,
  })
  const explicit = process.env.PYTHON
  const candidates = explicit ? [explicit] : ['python3', 'python']

  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['-B', ANALYZER], {
      input: payload,
      encoding: 'utf8',
      env: process.env,
      maxBuffer: 64 * 1024 * 1024,
    })
    if (result.error) {
      if (result.error.code === 'ENOENT') {
        continue
      }
      throw new Error(`cannot run Python helper with ${candidate}: ${result.error.message}`)
    }
    const stderr = (result.stderr ?? '').trim()
    if (result.status !== 0) {
      if (stderr.includes('requires Python 3.10')) {
        throw new PythonUnavailableError(
          `cannot find a usable Python 3.10+ interpreter (${candidate}): ${stderr}; set PYTHON to a Python 3.10+ interpreter`,
        )
      }
      const detail = stderr || `exit code ${result.status}`
      throw new Error(`Python analyzer failed: ${detail}`)
    }
    let parsed
    try {
      parsed = JSON.parse(result.stdout)
    } catch (error) {
      throw new Error(`Python analyzer returned invalid JSON: ${error.message}`)
    }
    if (!parsed || !Array.isArray(parsed.files)) {
      throw new Error('Python analyzer returned an invalid payload')
    }
    return parsed.files
  }

  const reason = explicit ? `PYTHON=${explicit} was not found` : 'no python3 or python command was found on PATH'
  throw new PythonUnavailableError(
    `cannot find Python 3.10+ (${reason}); set PYTHON to a Python 3.10+ interpreter or install Python 3.10+`,
  )
}
