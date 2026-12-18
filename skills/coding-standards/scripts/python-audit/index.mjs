/**
 * AGENTS.md index rule for the Python audit.
 *
 * Applies the coding-standards threshold to Python files and delegates the
 * actual drift check to agents-index.mjs.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_AGENTS_INDEX = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'agents-index.mjs',
)

/**
 * Check folder thresholds and run agents-index in check mode.
 *
 * @param {object} context
 * @returns {void}
 */
export function checkAgentsIndex({ root, files, agentsIndexOption, addProblem }) {
  const groups = new Map()
  for (const file of files) {
    const folder = path.posix.dirname(file.relative)
    if (!groups.has(folder)) groups.set(folder, [])
    groups.get(folder).push(file)
  }
  const missingAgents = new Set()
  for (const [folder, group] of [...groups.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    const longest = group.reduce((best, file) => (best === undefined || file.lines > best.lines ? file : best), undefined)
    if (group.length < 2 && !(longest !== undefined && longest.lines > 200)) continue
    const agentsRelative = folder === '.' ? 'AGENTS.md' : `${folder}/AGENTS.md`
    const agentsPath = folder === '.' ? path.join(root, 'AGENTS.md') : path.join(root, folder, 'AGENTS.md')
    if (existsSync(agentsPath)) continue
    missingAgents.add(agentsRelative)
    const detail =
      longest !== undefined && longest.lines > 200
        ? `; ${longest.relative} has ${longest.lines} lines (>200)`
        : ''
    addProblem(
      'agents-index',
      agentsRelative,
      1,
      `missing AGENTS.md for folder with ${group.length} Python source file(s)${detail}`,
    )
  }

  const scriptPath = agentsIndexOption !== undefined ? path.resolve(agentsIndexOption) : DEFAULT_AGENTS_INDEX
  if (!existsSync(scriptPath)) {
    addProblem(
      'agents-index',
      '.',
      1,
      `agents-index script not found at ${scriptPath}; run from a dsh-skills checkout or pass --agents-index <path>`,
    )
    return
  }
  const result = spawnSync(process.execPath, [scriptPath, '--check', '--recursive', root], {
    cwd: root,
    encoding: 'utf8',
  })
  if (result.error) {
    addProblem('agents-index', '.', 1, `cannot run agents-index: ${result.error.message}`)
    return
  }
  const stdoutLines = (result.stdout ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const stderrLines = (result.stderr ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (result.status === 2) {
    const first = (stderrLines[0] ?? stdoutLines[0] ?? `exit code ${result.status}`).replace(/^agents-index:\s*/u, '')
    addProblem('agents-index', '.', 1, `agents-index could not run: ${first}`)
    return
  }
  let handled = 0
  /** Add one problem and mark it handled. */
  const add = (rule, file, line, message) => {
    addProblem(rule, file, line, message)
    handled += 1
  }
  for (const line of stdoutLines) {
    const match = line.match(/^out of date: (.+)$/u)
    if (!match) continue
    const relative = match[1].replaceAll('\\', '/')
    if (missingAgents.has(relative)) {
      handled += 1
      continue
    }
    add('agents-index', relative, 1, 'AGENTS.md index is out of date; run agents-index.mjs --write --recursive')
  }
  for (const line of stderrLines) {
    const missing = line.match(/^missing description: (.+?) \(([^)]+)\)$/u)
    if (missing) {
      const agents = missing[2].replaceAll('\\', '/')
      add(
        'agents-index',
        agents,
        1,
        `missing description for ${missing[1]}; run agents-index.mjs --write --recursive`,
      )
      continue
    }
    add('agents-index', '.', 1, line.replace(/^agents-index:\s*/u, ''))
  }
  if (result.status !== 0 && handled === 0) {
    add('agents-index', '.', 1, `agents-index failed with exit code ${result.status}`)
  }
}
