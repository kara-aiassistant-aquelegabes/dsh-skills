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
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expectedContexts } from './check-required-checks/workflow.mjs';
import {
  UsageError,
  compareContexts,
  formatPatchCommands,
  protectionContexts,
  readProtectionWithGh,
  requiredContextsFromFixture,
} from './check-required-checks/protection.mjs';

export { WorkflowParseError, expectedContexts } from './check-required-checks/workflow.mjs';
export { UsageError, compareContexts, formatPatchCommands, protectionContexts, requiredContextsFromFixture };

const SELF = fileURLToPath(import.meta.url);
const DEFAULT_BRANCHES = ['development', 'main'];
const DEFAULT_WORKFLOW = '.github/workflows/test.yml';
const HANDOVER = 'This is an administrator/raw API write; the agent hands these commands to the operator instead of running them.';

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
