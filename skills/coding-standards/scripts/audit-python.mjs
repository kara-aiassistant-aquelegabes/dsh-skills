#!/usr/bin/env node
/**
 * Static PEP 8 and house-style audit for a Python project.
 *
 * Reports hand-written file length, typing.Any, AGENTS.md indexes and the
 * mechanically checkable PEP 8 rules without executing target code.
 */
import { existsSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { auditPython } from './python-audit/check.mjs'

const SELF = fileURLToPath(import.meta.url)

/** Whether this script is the process entry point, following symlinks. */
function isMain() {
  if (process.argv[1] === undefined) return false
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF)
  } catch {
    return false
  }
}

const USAGE = `Usage: node audit-python.mjs <dir> [options]

Run static PEP 8 and house-style checks on a Python project.

Options:
  --json                  Print {ok, problems, warnings, summary} as JSON
  --agents-index <path>   Override the agents-index.mjs script path
  --line-length <n>       Code line limit; comments and docstrings stay at 72 (default: 79)
  --help                  Show this message

Problem lines use: file:line: rule (source-skill) message
Warnings go to stderr as: warning: file:line: rule (source-skill) message

Exit codes: 0 clean (warnings allowed), 1 problems found, 2 usage or environment error.`

/** Usage error; the CLI maps it to exit 2. */
export class UsageError extends Error {
  /** Creates a usage error from a message. */
  constructor(message) {
    super(message)
    this.name = 'UsageError'
  }
}

/**
 * Parse the command line arguments.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {{projectDir: string, json: boolean, agentsIndex?: string, lineLength?: number, help: boolean}}
 */
export function parseArgs(argv) {
  const options = { projectDir: '', json: false, help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--help' || argument === '-h') {
      options.help = true
      continue
    }
    if (argument === '--json') {
      options.json = true
      continue
    }
    if (argument.startsWith('--agents-index')) {
      const value = optionValue(argument, '--agents-index', argv, index)
      if (value === undefined) throw new UsageError('missing value for --agents-index')
      if (!argument.includes('=')) index += 1
      options.agentsIndex = value
      continue
    }
    if (argument.startsWith('--line-length')) {
      const value = optionValue(argument, '--line-length', argv, index)
      if (value === undefined) throw new UsageError('missing value for --line-length')
      if (!argument.includes('=')) index += 1
      if (!/^\d+$/u.test(value) || Number(value) < 1) {
        throw new UsageError('--line-length must be a positive integer')
      }
      options.lineLength = Number(value)
      continue
    }
    if (argument.startsWith('-')) throw new UsageError(`unknown option ${argument}`)
    if (options.projectDir !== '') throw new UsageError(`unexpected argument ${argument}`)
    options.projectDir = argument
  }
  if (options.help) return options
  if (options.projectDir === '') throw new UsageError('missing <dir>')
  options.projectDir = path.resolve(process.cwd(), options.projectDir)
  return options
}

function optionValue(argument, name, argv, index) {
  if (argument === name) {
    const value = argv[index + 1]
    if (value === undefined || value === '' || value.startsWith('--')) return undefined
    return value
  }
  if (argument.startsWith(`${name}=`)) {
    const value = argument.slice(name.length + 1)
    return value === '' ? undefined : value
  }
  throw new UsageError(`unknown option ${argument}`)
}

/**
 * Run the CLI and return the process exit code.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {number}
 */
export function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv)
    if (options.help) {
      process.stdout.write(`${USAGE}\n`)
      return 0
    }
    if (!existsSync(options.projectDir) || !statSync(options.projectDir).isDirectory()) {
      throw new UsageError(`project directory not found: ${options.projectDir}`)
    }
    const result = auditPython(options.projectDir, {
      agentsIndex: options.agentsIndex,
      lineLength: options.lineLength,
    })
    if (options.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    } else {
      for (const problem of result.problems) {
        process.stdout.write(
          `${problem.file}:${problem.line}: ${problem.rule} (${problem.skill}) ${problem.message}\n`,
        )
      }
      for (const warning of result.warnings) {
        process.stderr.write(
          `warning: ${warning.file}:${warning.line}: ${warning.rule} (${warning.skill}) ${warning.message}\n`,
        )
      }
      if (result.problems.length === 0) {
        process.stdout.write(`ok: no problems found (${result.summary.files} source files)\n`)
      } else {
        process.stderr.write(`${result.problems.length} problem(s) found\n`)
      }
    }
    return result.ok ? 0 : 1
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`audit-python: ${message}\n`)
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n')
    return 2
  }
}

if (isMain()) {
  process.exitCode = main()
}
