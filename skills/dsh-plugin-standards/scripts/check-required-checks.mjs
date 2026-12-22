#!/usr/bin/env node
/**
 * Read-only check that a workflow's job contexts match branch protection
 * required status checks for the protected branches.
 *
 * The canonical Node 24 workflow has one job named `test`, producing the
 * required context `test`. A Node 22/24 matrix produced `test (22)` and
 * `test (24)`. Renaming the job or changing its matrix changes the context,
 * so branch protection on `development` and `main` needs the same update.
 *
 * The helper never writes files and only issues a read-only `gh api` GET when
 * `--required` is absent. On a mismatch it prints the exact commands the
 * operator must run to PATCH branch protection.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const DEFAULT_BRANCHES = ['development', 'main'];
const DEFAULT_WORKFLOW = '.github/workflows/test.yml';
const HANDOVER = 'This is an administrator/raw API write; the agent hands these commands to the operator instead of running them.';
const NODE_MATRIX_KEYS = new Set(['node-version', 'node', 'node_version']);

const USAGE = `Usage: node check-required-checks.mjs <owner>/<repo> [options]

Compare workflow job contexts with the required status checks on protected
branches and print the exact PATCH commands for any mismatch.

Options:
  --branch <name>         Branch to check (repeatable; default development, main)
  --workflow <path>       Workflow YAML to parse (default .github/workflows/test.yml)
  --required <json-file>  Offline required contexts: {"<branch>": ["..."]} or
                          {"contexts": ["..."]} for every branch
  --json                  Print {ok, branches, ...} as JSON
  --help                  Show this message

Exit codes: 0 contexts match, 1 mismatch found, 2 usage or environment error.`;

/** Whether this script is the process entry point, following symlinks. */
function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF);
  } catch {
    return false;
  }
}

/** Usage error; the CLI maps it to exit 2. */
export class UsageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

/** Workflow parsing error; the CLI maps it to exit 2. */
export class WorkflowParseError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'WorkflowParseError';
  }
}

/**
 * Parse the command line arguments.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {{repo: string, branches: string[], workflow: string, required?: string, json: boolean, help: boolean}}
 */
export function parseArgs(argv) {
  const options = {
    repo: '',
    branches: [],
    workflow: DEFAULT_WORKFLOW,
    required: undefined,
    json: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (argument === '--json') {
      options.json = true;
      continue;
    }
    const named = argument.match(/^(--[a-z][a-z-]*)(?:=(.*))?$/u);
    if (named && (named[1] === '--branch' || named[1] === '--workflow' || named[1] === '--required')) {
      let value = named[2];
      if (value === undefined) {
        value = argv[index + 1];
        if (value === undefined || value === '' || value.startsWith('--')) {
          throw new UsageError(`missing value for ${named[1]}`);
        }
        index += 1;
      }
      if (value === '') throw new UsageError(`missing value for ${named[1]}`);
      if (named[1] === '--branch') options.branches.push(value);
      else if (named[1] === '--workflow') options.workflow = value;
      else options.required = value;
      continue;
    }
    if (argument.startsWith('-')) throw new UsageError(`unknown option ${argument}`);
    if (options.repo !== '') throw new UsageError(`unexpected argument ${argument}`);
    options.repo = argument;
  }
  if (options.help) return options;
  if (options.repo === '') throw new UsageError('missing <owner>/<repo>');
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/u.test(options.repo)) {
    throw new UsageError(`invalid repository "${options.repo}": expected <owner>/<repo>`);
  }
  if (options.branches.length === 0) options.branches = [...DEFAULT_BRANCHES];
  options.branches = [...new Set(options.branches)];
  return options;
}

/** Strip a YAML comment that starts outside quotes. */
function stripInlineComment(line) {
  let quote = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quote !== null) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '#' && (index === 0 || /\s/u.test(line[index - 1]))) return line.slice(0, index);
  }
  return line;
}

/** Remove one pair of matching single or double quotes. */
function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length < 2) return trimmed;
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) return trimmed.slice(1, -1);
  return trimmed;
}

/** Parse a `key: value` line at its content indentation. */
function parseKeyLine(content) {
  const match = content.match(/^(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_.-]+))\s*:\s*(.*)$/u);
  if (!match) return null;
  const name = match[1] ?? match[2] ?? match[3];
  return { name, value: match[4] ?? '' };
}

/** Split and clean an inline YAML list such as `[22, 24]`. */
function parseInlineList(value, jobName) {
  const trimmed = value.trim();
  if (!trimmed.endsWith(']')) throw new WorkflowParseError(`job ${jobName}: unterminated inline list`);
  const inner = trimmed.slice(1, -1).trim();
  if (inner === '') return [];
  const items = [];
  let current = '';
  let quote = null;
  for (const char of inner) {
    if (quote !== null) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === ',') {
      items.push(unquote(current));
      current = '';
      continue;
    }
    current += char;
  }
  if (quote !== null) throw new WorkflowParseError(`job ${jobName}: unterminated quote in inline list`);
  items.push(unquote(current));
  return items.filter((item) => item !== '');
}

/** Node versions from a job's matrix, preserving order; empty when no node matrix. */
function nodeVersionsForJob(job) {
  const lines = job.lines;
  const matrixIndex = lines.findIndex((line) => /^matrix\s*:\s*(.*)$/u.test(line.content));
  if (matrixIndex === -1) return [];
  const matrixLine = lines[matrixIndex];
  const matrixRest = matrixLine.content.replace(/^matrix\s*:/u, '').trim();
  if (matrixRest !== '' && matrixRest !== '{}') {
    throw new WorkflowParseError(`job ${job.name}: inline matrix definitions are not supported`);
  }
  if (matrixRest === '{}') return [];
  const matrixIndent = matrixLine.indent;
  const block = [];
  for (let index = matrixIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.content === '') continue;
    if (line.indent <= matrixIndent) break;
    block.push(line);
  }
  if (block.length === 0) return [];
  let childIndent = null;
  for (const line of block) {
    if (line.content.startsWith('-')) continue;
    if (!parseKeyLine(line.content)) continue;
    childIndent = childIndent === null ? line.indent : Math.min(childIndent, line.indent);
  }
  if (childIndent === null) throw new WorkflowParseError(`job ${job.name}: matrix is not a key: value mapping`);
  const nodeKeyIndex = block.findIndex((line) => {
    if (line.indent !== childIndent) return false;
    const key = parseKeyLine(line.content);
    return key !== null && NODE_MATRIX_KEYS.has(key.name);
  });
  if (nodeKeyIndex === -1) return [];
  const nodeLine = block[nodeKeyIndex];
  const nodeKey = parseKeyLine(nodeLine.content);
  const inlineValue = nodeKey.value.trim();
  if (inlineValue.startsWith('[')) return parseInlineList(inlineValue, job.name);
  if (inlineValue.startsWith('{')) {
    throw new WorkflowParseError(`job ${job.name}: inline matrix value for ${nodeKey.name} is not supported`);
  }
  if (inlineValue !== '') {
    const scalar = unquote(inlineValue);
    return scalar === '' ? [] : [scalar];
  }
  const versions = [];
  for (let index = nodeKeyIndex + 1; index < block.length; index += 1) {
    const line = block[index];
    if (line.content.startsWith('-')) {
      if (line.indent < childIndent) break;
      const item = unquote(line.content.replace(/^-\s*/u, ''));
      if (item !== '') versions.push(item);
      continue;
    }
    break;
  }
  return versions;
}

/**
 * Derive the required status check contexts from workflow YAML text.
 *
 * A job without a node matrix produces `<job>`. A job with a node matrix
 * produces `<job> (<version>)` for each value in `node-version`, `node` or
 * `node_version`, from an inline list or a block list.
 *
 * @param {string} workflowText - workflow YAML content.
 * @returns {string[]} expected contexts in document order.
 * @throws {WorkflowParseError} when the workflow cannot be parsed or has no jobs.
 */
export function expectedContexts(workflowText) {
  if (typeof workflowText !== 'string') throw new WorkflowParseError('workflow text must be a string');
  const lines = workflowText.split(/\r?\n/u).map((raw, index) => {
    const withoutComment = stripInlineComment(raw);
    const leading = withoutComment.match(/^([ \t]*)/u)?.[1] ?? '';
    if (leading.includes('\t')) throw new WorkflowParseError(`line ${index + 1}: tabs are not valid indentation`);
    return { number: index + 1, indent: leading.length, content: withoutComment.trim() };
  });
  const jobsLineIndex = lines.findIndex(
    (line) => line.indent === 0 && /^jobs\s*:/u.test(line.content),
  );
  if (jobsLineIndex === -1) throw new WorkflowParseError('no top-level jobs: section found');
  const jobsRest = lines[jobsLineIndex].content.replace(/^jobs\s*:/u, '').trim();
  if (jobsRest !== '') throw new WorkflowParseError('jobs: must be a block mapping');
  const jobs = [];
  let jobIndent = null;
  let currentJob = null;
  for (let index = jobsLineIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.content === '') continue;
    if (line.indent === 0) break;
    if (jobIndent === null) {
      if (line.content.startsWith('-')) {
        throw new WorkflowParseError(`line ${line.number}: expected a job mapping under jobs:`);
      }
      jobIndent = line.indent;
    }
    if (line.indent < jobIndent) {
      throw new WorkflowParseError(`line ${line.number}: unexpected indentation under jobs:`);
    }
    if (line.indent === jobIndent) {
      const key = parseKeyLine(line.content);
      if (key === null) throw new WorkflowParseError(`line ${line.number}: expected a job name under jobs:`);
      currentJob = { name: key.name, lines: [] };
      jobs.push(currentJob);
      continue;
    }
    if (currentJob === null) throw new WorkflowParseError(`line ${line.number}: job content before any job name`);
    currentJob.lines.push(line);
  }
  if (jobs.length === 0) throw new WorkflowParseError('no jobs found under jobs:');
  const contexts = [];
  for (const job of jobs) {
    const versions = [...new Set(nodeVersionsForJob(job))];
    if (versions.length === 0) contexts.push(job.name);
    else for (const version of versions) contexts.push(`${job.name} (${version})`);
  }
  return contexts;
}

/** Validate and normalize a context list. */
function normalizeContexts(list, label) {
  if (!Array.isArray(list) || list.some((item) => typeof item !== 'string' || item.trim() === '')) {
    throw new UsageError(`${label} must be an array of non-empty strings`);
  }
  return [...new Set(list.map((item) => item.trim()))];
}

/**
 * Compare required and expected context sets.
 *
 * `missing` lists expected contexts absent from the required list, so the
 * workflow would keep a pull request blocked. `stale` lists required contexts
 * the workflow no longer produces.
 *
 * @param {string[]} required - contexts currently required by branch protection.
 * @param {string[]} expected - contexts the workflow produces.
 * @returns {{match: boolean, required: string[], expected: string[], missing: string[], stale: string[]}}
 */
export function compareContexts(required, expected) {
  const requiredList = normalizeContexts(required, 'required contexts').sort();
  const expectedList = normalizeContexts(expected, 'expected contexts').sort();
  const requiredSet = new Set(requiredList);
  const expectedSet = new Set(expectedList);
  return {
    match: requiredList.length === expectedList.length && requiredList.every((context) => expectedSet.has(context)),
    required: requiredList,
    expected: expectedList,
    missing: expectedList.filter((context) => !requiredSet.has(context)),
    stale: requiredList.filter((context) => !expectedSet.has(context)),
  };
}

/** Quote a shell word only when needed. */
function shellQuote(value) {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/u.test(value)) return value;
  return `'${value.replaceAll("'", "'\\''")}'`;
}

/**
 * Build the handover body and commands for one mismatched branch.
 *
 * @param {string} ownerRepo - `<owner>/<repo>`.
 * @param {string} branch - protected branch name.
 * @param {string[]} contexts - contexts the workflow produces.
 * @returns {{body: string, bodyFile: string, writeCommand: string, patchCommand: string}}
 */
export function formatPatchCommands(ownerRepo, branch, contexts) {
  if (typeof ownerRepo !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/u.test(ownerRepo)) {
    throw new UsageError(`invalid repository "${ownerRepo}": expected <owner>/<repo>`);
  }
  if (typeof branch !== 'string' || branch.trim() === '') throw new UsageError('branch name must be non-empty');
  const list = normalizeContexts(contexts, 'expected contexts').sort();
  const body = JSON.stringify({ strict: true, contexts: list });
  const safeBranch = branch.replace(/[^A-Za-z0-9_.-]/gu, '_');
  const bodyFile = path.join(tmpdir(), `dsh-required-status-checks-${safeBranch}.json`);
  const writeCommand = `printf '%s\\n' ${shellQuote(body)} > ${shellQuote(bodyFile)}`;
  const encodedBranch = encodeURIComponent(branch);
  const patchCommand =
    `gh api -X PATCH repos/${ownerRepo}/branches/${encodedBranch}/protection/required_status_checks` +
    ` --input ${shellQuote(bodyFile)}`;
  return { body, bodyFile, writeCommand, patchCommand };
}

/**
 * Extract required contexts from a `--required` fixture.
 *
 * Accepts `{ "<branch>": ["test"] }` keyed by branch, or `{ "contexts": ["test"] }`
 * for every branch.
 *
 * @param {unknown} fixture - parsed JSON fixture.
 * @param {string} branch - branch to resolve.
 * @returns {string[]} required contexts for the branch.
 */
export function requiredContextsFromFixture(fixture, branch) {
  if (fixture === null || typeof fixture !== 'object' || Array.isArray(fixture)) {
    throw new UsageError('required contexts file must be a JSON object keyed by branch or with a "contexts" array');
  }
  const keys = Object.keys(fixture);
  if (Object.hasOwn(fixture, 'contexts')) {
    if (keys.length !== 1) throw new UsageError('required contexts file cannot mix "contexts" with branch keys');
    return normalizeContexts(fixture.contexts, 'required contexts');
  }
  if (keys.length === 0) throw new UsageError('required contexts file is empty: expected branch keys or "contexts"');
  for (const key of keys) normalizeContexts(fixture[key], `required contexts for branch ${key}`);
  if (!Object.hasOwn(fixture, branch)) {
    throw new UsageError(`required contexts file has no entry for branch ${branch}`);
  }
  return normalizeContexts(fixture[branch], `required contexts for branch ${branch}`);
}

/**
 * Extract required contexts from a branch protection response.
 *
 * @param {unknown} protection - parsed `branches/<branch>/protection` JSON.
 * @param {string} branch - branch name for messages.
 * @returns {string[]} contexts from `required_status_checks.contexts` and `checks[].context`.
 */
export function protectionContexts(protection, branch = 'branch') {
  if (protection === null || typeof protection !== 'object' || Array.isArray(protection)) {
    throw new Error(`branch protection response for ${branch} is not a JSON object`);
  }
  const required = protection.required_status_checks;
  if (required === null || required === undefined || typeof required !== 'object' || Array.isArray(required)) {
    throw new Error(
      `branch ${branch} has no required status checks configured or protection is absent; ` +
      'configure branch protection or pass --required <json-file>',
    );
  }
  const hasContexts = Array.isArray(required.contexts);
  const hasChecks = Array.isArray(required.checks);
  if (!hasContexts && !hasChecks) {
    throw new Error(
      `branch protection for ${branch} has no required_status_checks.contexts or checks; ` +
      'pass --required <json-file> to check offline',
    );
  }
  const contexts = [];
  if (hasContexts) {
    for (const item of required.contexts) {
      if (typeof item === 'string' && item.trim() !== '') contexts.push(item.trim());
    }
  }
  if (hasChecks) {
    for (const check of required.checks) {
      if (check && typeof check === 'object' && typeof check.context === 'string' && check.context.trim() !== '') {
        contexts.push(check.context.trim());
      }
    }
  }
  return [...new Set(contexts)];
}

/** Read required contexts for one branch through a read-only `gh api` GET. */
function readProtectionWithGh(ownerRepo, branch) {
  const endpoint = `repos/${ownerRepo}/branches/${encodeURIComponent(branch)}/protection`;
  const result = spawnSync('gh', ['api', endpoint], { encoding: 'utf8' });
  if (result.error) {
    throw new Error(
      `cannot run gh to read branch protection for ${branch}: ${result.error.message}; ` +
      'install gh and authenticate, or pass --required <json-file>',
    );
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim() || `exit ${result.status}`;
    throw new Error(
      `cannot read branch protection for ${branch} (${endpoint}): ${detail}; ` +
      'ensure the branch is protected and pass --required <json-file> to check offline',
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`gh returned invalid JSON for branch protection of ${branch}: ${error.message}`);
  }
  return protectionContexts(parsed, branch);
}

/** Human-readable context list for the ok line. */
function formatContextList(contexts) {
  return contexts.length === 0 ? '(none)' : contexts.join(', ');
}

/**
 * Run the CLI and return the process exit code.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {Promise<number>}
 */
export async function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    }
    const workflowPath = path.resolve(process.cwd(), options.workflow);
    if (!existsSync(workflowPath)) throw new Error(`workflow file not found: ${workflowPath}`);
    let workflowText;
    try {
      workflowText = readFileSync(workflowPath, 'utf8');
    } catch (error) {
      throw new Error(`cannot read workflow ${workflowPath}: ${error.message}`);
    }
    let expected;
    try {
      expected = expectedContexts(workflowText);
    } catch (error) {
      throw new Error(`cannot parse workflow ${workflowPath}: ${error.message}`);
    }
    let fixture;
    if (options.required !== undefined) {
      const requiredPath = path.resolve(process.cwd(), options.required);
      if (!existsSync(requiredPath)) throw new UsageError(`required contexts file not found: ${requiredPath}`);
      let requiredText;
      try {
        requiredText = readFileSync(requiredPath, 'utf8');
      } catch (error) {
        throw new UsageError(`cannot read required contexts file ${requiredPath}: ${error.message}`);
      }
      try {
        fixture = JSON.parse(requiredText);
      } catch (error) {
        throw new UsageError(`required contexts file ${requiredPath} is not valid JSON: ${error.message}`);
      }
      if (fixture === null || typeof fixture !== 'object' || Array.isArray(fixture)) {
        throw new UsageError('required contexts file must be a JSON object keyed by branch or with a "contexts" array');
      }
    }
    const branches = [];
    for (const branch of options.branches) {
      const required = options.required === undefined
        ? readProtectionWithGh(options.repo, branch)
        : requiredContextsFromFixture(fixture, branch);
      const comparison = compareContexts(required, expected);
      const entry = {
        branch,
        required: comparison.required,
        expected: comparison.expected,
        match: comparison.match,
      };
      if (!comparison.match) {
        const patch = formatPatchCommands(options.repo, branch, comparison.expected);
        entry.body = patch.body;
        entry.bodyFile = patch.bodyFile;
        entry.writeCommand = patch.writeCommand;
        entry.patchCommand = patch.patchCommand;
      }
      branches.push(entry);
    }
    const ok = branches.every((entry) => entry.match);
    const result = {
      ok,
      repository: options.repo,
      workflow: workflowPath,
      expected,
      branches,
      summary: {
        branches: branches.length,
        matched: branches.filter((entry) => entry.match).length,
        mismatched: branches.filter((entry) => !entry.match).length,
      },
      handover: HANDOVER,
    };
    if (options.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (const entry of branches) {
        if (entry.match) {
          process.stdout.write(`ok: ${entry.branch} requires ${formatContextList(entry.required)}\n`);
        } else {
          process.stdout.write(
            `mismatch: ${entry.branch} required [${entry.required.join(', ')}], ` +
            `expected [${entry.expected.join(', ')}]\n`,
          );
          process.stdout.write(`${entry.writeCommand}\n`);
          process.stdout.write(`${entry.patchCommand}\n`);
        }
      }
      if (!ok) process.stdout.write(`${HANDOVER}\n`);
    }
    return ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`check-required-checks: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (isMain()) {
  process.exitCode = await main();
}
