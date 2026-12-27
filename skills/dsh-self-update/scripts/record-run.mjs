#!/usr/bin/env node
/**
 * Auto-incrementing run counter for the dsh-self-update skill.
 *
 * Each invocation atomically increments `run` in usage.json and appends one
 * record to runs.ndjson so the skill can cite a unique number in its progress
 * entry. State lives outside the repository, under
 * ${DSH_HOME:-/root/.dsh}/self-update by default.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = resolve(fileURLToPath(import.meta.url));
const RUNTIME_PACKAGE = '/usr/local/lib/node_modules/@deepseek-ai/dsh/package.json';
const USAGE_FILE = 'usage.json';
const RUNS_FILE = 'runs.ndjson';
const LOCK_DIR = 'usage.lock';
const LOCK_TIMEOUT_MS = 5000;
const LOCK_POLL_MS = 50;

const USAGE = `Usage: node record-run.mjs [options]

Increment the dsh-self-update run counter and append a record to runs.ndjson.

Options:
  --runtime <version>  Target DSH version (default: installed runtime version)
  --from <version>     Previous runtime version (default: lastRuntime)
  --state-dir <dir>    State directory (default: $DSH_SELF_UPDATE_STATE_DIR,
                       then $DSH_HOME/self-update, then /root/.dsh/self-update)
  --json               Print the result as JSON
  --help               Show this message

Exit codes: 0 recorded, 1 environment or lock error, 2 usage error, 3 corrupt ledger.`;

class UsageError extends Error {}
class LedgerError extends Error {}

function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF);
  } catch {
    return false;
  }
}

/**
 * Resolve the state directory from the flag, environment, then defaults.
 *
 * @param {string | undefined} stateDir
 * @returns {string}
 */
export function resolveStateDir(stateDir) {
  if (typeof stateDir === 'string' && stateDir !== '') return resolve(stateDir);
  if (process.env.DSH_SELF_UPDATE_STATE_DIR) return resolve(process.env.DSH_SELF_UPDATE_STATE_DIR);
  return resolve(process.env.DSH_HOME || '/root/.dsh', 'self-update');
}

/**
 * Parse CLI arguments after the script path.
 *
 * @param {string[]} argv
 * @returns {{runtime: string, from: string, stateDir: string, json: boolean, help: boolean}}
 */
export function parseArgs(argv) {
  const options = { runtime: '', from: '', stateDir: '', json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help') {
      options.help = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (arg === '--runtime' || arg === '--from' || arg === '--state-dir') {
      const value = argv[i + 1];
      if (value === undefined) throw new UsageError(`${arg} needs a value`);
      i += 1;
      if (arg === '--runtime') options.runtime = value;
      else if (arg === '--from') options.from = value;
      else options.stateDir = value;
    } else {
      throw new UsageError(`unknown argument: ${arg}`);
    }
  }
  return options;
}

function installedRuntimeVersion() {
  let text;
  try {
    text = readFileSync(RUNTIME_PACKAGE, 'utf8');
  } catch (error) {
    throw new Error(`cannot read installed DSH version from ${RUNTIME_PACKAGE}: ${error.message}`);
  }
  const version = JSON.parse(text).version;
  if (typeof version !== 'string' || version === '') {
    throw new Error(`installed DSH package at ${RUNTIME_PACKAGE} has no version`);
  }
  return version;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function acquireLock(lockPath) {
  const start = Date.now();
  for (;;) {
    try {
      mkdirSync(lockPath);
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() - start >= LOCK_TIMEOUT_MS) {
        throw new Error(`ledger is locked at ${lockPath}; another record-run is active or the lock is stale`);
      }
      sleep(LOCK_POLL_MS);
    }
  }
}

function releaseLock(lockPath) {
  try {
    rmdirSync(lockPath);
  } catch {
    // A missing lock is already released.
  }
}

function readUsage(usagePath) {
  if (!existsSync(usagePath)) return { run: 0, lastRuntime: null };
  let data;
  try {
    data = JSON.parse(readFileSync(usagePath, 'utf8'));
  } catch (error) {
    throw new LedgerError(`corrupt ${USAGE_FILE}: cannot parse (${error.message})`);
  }
  if (data === null || typeof data !== 'object' || !Number.isInteger(data.run) || data.run < 0) {
    throw new LedgerError(`corrupt ${USAGE_FILE}: "run" must be a non-negative integer`);
  }
  return {
    run: data.run,
    lastRuntime: typeof data.lastRuntime === 'string' && data.lastRuntime !== '' ? data.lastRuntime : null,
  };
}

/**
 * Increment the run counter and append its record.
 *
 * @param {{runtime?: string, from?: string, stateDir?: string}} options
 * @returns {{ok: boolean, run: number, at: string, runtime: string, fromRuntime: string|null, stateDir: string}}
 */
export function recordRun(options = {}) {
  const runtime = options.runtime || installedRuntimeVersion();
  const stateDir = resolveStateDir(options.stateDir);
  const usagePath = join(stateDir, USAGE_FILE);
  const runsPath = join(stateDir, RUNS_FILE);
  const lockPath = join(stateDir, LOCK_DIR);

  mkdirSync(stateDir, { recursive: true });
  acquireLock(lockPath);
  try {
    const previous = readUsage(usagePath);
    const run = previous.run + 1;
    const fromRuntime = typeof options.from === 'string' && options.from !== ''
      ? options.from
      : previous.lastRuntime;
    const at = new Date().toISOString();
    const usageData = {
      version: 1,
      run,
      lastRunAt: at,
      lastRuntime: runtime,
      lastFromRuntime: fromRuntime,
    };
    const entry = { run, at, runtime, fromRuntime };
    const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const tmpUsage = join(stateDir, `.usage.json.${stamp}.tmp`);
    const tmpRuns = join(stateDir, `.runs.ndjson.${stamp}.tmp`);
    const existingRuns = existsSync(runsPath) ? readFileSync(runsPath, 'utf8') : '';
    const prefix = existingRuns !== '' && !existingRuns.endsWith('\n')
      ? `${existingRuns}\n`
      : existingRuns;

    try {
      writeFileSync(tmpUsage, `${JSON.stringify(usageData, null, 2)}\n`, 'utf8');
      writeFileSync(tmpRuns, `${prefix}${JSON.stringify(entry)}\n`, 'utf8');
      renameSync(tmpRuns, runsPath);
      renameSync(tmpUsage, usagePath);
    } catch (error) {
      rmSync(tmpUsage, { force: true });
      rmSync(tmpRuns, { force: true });
      throw error;
    }

    return { ok: true, run, at, runtime, fromRuntime, stateDir };
  } finally {
    releaseLock(lockPath);
  }
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`record-run: ${error.message}`);
    console.error(USAGE);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  try {
    const result = recordRun(options);
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      const from = result.fromRuntime === null ? '' : ` (from ${result.fromRuntime})`;
      console.log(`self-update run #${result.run} (runtime ${result.runtime})${from}`);
    }
    return 0;
  } catch (error) {
    console.error(`record-run: ${error.message}`);
    return error instanceof LedgerError ? 3 : 1;
  }
}

if (isMain()) process.exitCode = main(process.argv.slice(2));
