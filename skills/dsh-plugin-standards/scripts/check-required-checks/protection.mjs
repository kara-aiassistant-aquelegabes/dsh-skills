/**
 * Required-context fixture parsing, read-only branch protection lookup,
 * context comparison and PATCH command formatting for check-required-checks.
 *
 * This module never writes files or calls a mutating API. `readProtectionWithGh`
 * runs a read-only `gh api` GET and the PATCH commands are only formatted as
 * text for the operator.
 */
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** Usage error; the CLI maps it to exit 2. */
export class UsageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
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
export function readProtectionWithGh(ownerRepo, branch) {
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
