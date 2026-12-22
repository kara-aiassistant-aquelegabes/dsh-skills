/**
 * Write and check the TypeScript plugin scaffold on disk.
 *
 * Owns the canonical file set, package.json merge and validation, prepare
 * mode detection and the --write/--check results; init-ts-plugin.mjs wraps it
 * as the CLI.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderClientScript } from '../build-client.mjs';
import { CLIENT_HARNESS_PATH, CLIENT_TEST_PATH, HARNESS_ASSET, renderClientTest } from './client-test.mjs';
import {
  isDistIgnored,
  isRecord,
  mergePackage,
  packageDeclaresClient,
  packageUsesPrepare,
  resolvePackageId,
  validatePackage,
} from './package.mjs';
import { CANONICAL_FILES, CANONICAL_FILES_HOST_ONLY, SCRIPT_PATH, WORKFLOW_TEST_NO_DIST } from './templates.mjs';

const GITIGNORE_PATH = '.gitignore';
const TRACKED_DIST_MESSAGE = 'dist is tracked by git; run "git rm -r --cached dist" and commit the .gitignore change';

/**
 * Append a dist ignore line to .gitignore when no line ignores dist yet.
 *
 * @param {string} pluginDir - plugin root directory.
 * @returns {{changed: boolean}}
 */
function ensureDistIgnored(pluginDir) {
  const target = path.join(pluginDir, GITIGNORE_PATH);
  const fileExists = existsSync(target) && statSync(target).isFile();
  const current = fileExists ? readFileSync(target, 'utf8') : '';
  if (isDistIgnored(current)) return { changed: false };
  let next = 'dist/\n';
  if (fileExists && current !== '') {
    next = current.endsWith('\n') ? `${current}dist/\n` : `${current}\ndist/\n`;
  }
  writeFileSync(target, next, 'utf8');
  return { changed: true };
}

/**
 * Warn when dist is still tracked by git in a prepare-built plugin.
 *
 * @param {string} pluginDir - plugin root directory.
 * @returns {Array<object>}
 */
function trackedDistWarnings(pluginDir) {
  const result = spawnSync('git', ['-C', pluginDir, 'ls-files', '--', 'dist'], { encoding: 'utf8' });
  if (result.error || result.status !== 0 || (result.stdout ?? '').trim() === '') return [];
  return [
    {
      field: 'git',
      entry: 'dist',
      action: 'warned',
      source: 'git',
      reason: TRACKED_DIST_MESSAGE,
    },
  ];
}

/**
 * Render one --write warning line for text output.
 *
 * @param {object} entry - warning entry from writeScaffold.
 * @returns {string}
 */
export function scaffoldWarningLine(entry) {
  if (entry.source === 'git') return `scaffold: warning ${entry.reason}`;
  return `scaffold: warning package.json ${entry.field} "${entry.entry}": ${entry.reason}`;
}

/** Usage or environment error; the CLI maps it to exit 2. */
export class UsageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

/** Resolve the package id or raise a usage error. */
function packageIdFor(current, flag) {
  try {
    return resolvePackageId(current, flag);
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

/**
 * Generate the canonical scaffold files for one package id.
 *
 * @param {{id: string, entry: string, out: string, hostOnly?: boolean, noCommittedDist?: boolean}} options
 * @returns {Array<{path: string, content: string}>}
 */
export function scaffoldFiles({ id, entry, out, hostOnly = false, noCommittedDist = false }) {
  const canonical = canonicalFilesFor(hostOnly, noCommittedDist);
  if (hostOnly) return [...canonical];
  return [
    ...canonical,
    { path: SCRIPT_PATH, content: renderClientScript({ entry, out, id }) },
  ];
}

/** Canonical files for one mode, swapping the workflow in prepare mode. */
function canonicalFilesFor(hostOnly, noCommittedDist) {
  const base = hostOnly ? CANONICAL_FILES_HOST_ONLY : CANONICAL_FILES;
  if (!noCommittedDist) return base;
  return base.map((file) =>
    file.path === '.github/workflows/test.yml' ? { ...file, content: WORKFLOW_TEST_NO_DIST } : file,
  );
}

/** Whether the plugin root holds any tsconfig*.json file. */
function hasRootTsconfig(pluginDir) {
  try {
    return readdirSync(pluginDir).some((name) => /^tsconfig.*\.json$/u.test(name));
  } catch {
    return false;
  }
}

/**
 * Resolve the scaffold mode for --check.
 *
 * An explicit --host-only always wins. Otherwise a package declaring a client
 * or an existing src/client/entry.ts selects client mode, a root tsconfig
 * without client signals selects host-only mode, and anything else keeps the
 * historical client default.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {object|undefined} pkg - parsed package.json, when present.
 * @param {boolean} explicitHostOnly - whether --host-only was passed.
 * @returns {'client'|'host-only'}
 */
export function resolveCheckMode(pluginDir, pkg, explicitHostOnly) {
  if (explicitHostOnly) return 'host-only';
  if (packageDeclaresClient(pkg) || existsSync(path.join(pluginDir, 'src/client/entry.ts'))) return 'client';
  if (hasRootTsconfig(pluginDir)) return 'host-only';
  return 'client';
}

/**
 * Write the scaffold files and merged package.json into a plugin directory.
 *
 * Known-stale package.json entries are reported alongside the written files:
 * `pruned` lists `files` entries dropped by the merge, `warnings` lists
 * non-canonical scripts left in place that reference a missing
 * `scripts/*.mjs` target or a `*.test.mjs` glob.
 *
 * With `hostOnly`, only the Host-only canonical files are written, the starter
 * client test pair is not emitted, and package.json is merged in Host-only
 * mode. Existing client files on disk are left untouched.
 *
 * @param {{pluginDir: string, packageId: string, entry: string, out: string, hostOnly?: boolean, noCommittedDist?: boolean}} options
 * @returns {{packageId: string, written: string[], pruned: Array<object>, warnings: Array<object>}}
 */
export function writeScaffold(options) {
  const hostOnly = options.hostOnly === true;
  const noCommittedDist = options.noCommittedDist === true;
  const packagePath = path.join(options.pluginDir, 'package.json');
  let current;
  if (existsSync(packagePath)) {
    try {
      current = JSON.parse(readFileSync(packagePath, 'utf8'));
      if (!isRecord(current)) throw new Error('package.json must contain a JSON object');
    } catch (error) {
      throw new UsageError(`cannot read ${packagePath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const id = packageIdFor(current, options.packageId);
  const files = scaffoldFiles({ id, entry: options.entry, out: options.out, hostOnly, noCommittedDist });
  mkdirSync(options.pluginDir, { recursive: true });
  for (const file of files) {
    const target = path.join(options.pluginDir, file.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.content, 'utf8');
  }
  const clientWritten = [];
  if (!hostOnly) {
    // Starter client test pair: emitted on every --write, only when absent, so
    // a locally edited starter (or a locally split harness) is never overwritten.
    const entryPath = path.isAbsolute(options.entry) ? options.entry : path.join(options.pluginDir, options.entry);
    const entryText = existsSync(entryPath) && statSync(entryPath).isFile() ? readFileSync(entryPath, 'utf8') : undefined;
    const clientFiles = [
      { path: CLIENT_HARNESS_PATH, content: readFileSync(HARNESS_ASSET, 'utf8') },
      { path: CLIENT_TEST_PATH, content: renderClientTest({ id, entry: options.entry, entryText }) },
    ];
    for (const file of clientFiles) {
      const target = path.join(options.pluginDir, file.path);
      if (existsSync(target)) continue;
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, file.content, 'utf8');
      clientWritten.push(file.path);
    }
  }
  const gitignore = noCommittedDist ? ensureDistIgnored(options.pluginDir) : { changed: false };
  const stale = [];
  const merged = mergePackage(current, {
    id,
    mode: hostOnly ? 'host-only' : 'client',
    noCommittedDist,
    staleCollector: stale,
    scriptTargetExists: (relative) => existsSync(path.join(options.pluginDir, relative)),
  });
  writeFileSync(packagePath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  const warnings = stale.filter((entry) => entry.action === 'warned');
  if (noCommittedDist) warnings.push(...trackedDistWarnings(options.pluginDir));
  return {
    packageId: id,
    written: [
      ...files.map((file) => file.path),
      ...clientWritten,
      ...(gitignore.changed ? [GITIGNORE_PATH] : []),
      'package.json',
    ],
    pruned: stale.filter((entry) => entry.action === 'pruned'),
    warnings,
  };
}

/**
 * Compare the scaffold files and package fields without writing.
 *
 * @param {{pluginDir: string, packageId: string, entry: string, out: string, hostOnly?: boolean, noCommittedDist?: boolean}} options
 * @returns {{ok: boolean, problems: Array<{rule: string, file: string, message: string}>}}
 */
export function checkScaffold(options) {
  const problems = [];
  const packagePath = path.join(options.pluginDir, 'package.json');
  let current;
  let packageProblem = '';
  if (!existsSync(packagePath)) {
    packageProblem = 'missing package.json; run init-ts-plugin --write';
  } else {
    try {
      current = JSON.parse(readFileSync(packagePath, 'utf8'));
      if (!isRecord(current)) {
        packageProblem = 'package.json must contain a JSON object';
        current = undefined;
      }
    } catch (error) {
      packageProblem = `package.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  if (packageProblem !== '') {
    problems.push({ rule: 'package-json', file: 'package.json', message: packageProblem });
  }
  let id = '';
  try {
    id = packageIdFor(current, options.packageId);
  } catch (error) {
    if (packageProblem === '') {
      problems.push({
        rule: 'package-json',
        file: 'package.json',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const mode = resolveCheckMode(options.pluginDir, current, options.hostOnly === true);
  const hostOnly = mode === 'host-only';
  let gitignoreText = '';
  const gitignorePath = path.join(options.pluginDir, GITIGNORE_PATH);
  if (existsSync(gitignorePath) && statSync(gitignorePath).isFile()) {
    gitignoreText = readFileSync(gitignorePath, 'utf8');
  }
  const ignoresDist = isDistIgnored(gitignoreText);
  const prepareMode = options.noCommittedDist === true || packageUsesPrepare(current) || ignoresDist;
  const writeHint = `run init-ts-plugin${hostOnly ? ' --host-only' : ''} --write${prepareMode ? ' --no-committed-dist' : ''}`;
  const canonicalFiles = canonicalFilesFor(hostOnly, prepareMode);
  const files = id === ''
    ? canonicalFiles
    : scaffoldFiles({ id, entry: options.entry, out: options.out, hostOnly, noCommittedDist: prepareMode });
  for (const file of files) {
    const target = path.join(options.pluginDir, file.path);
    if (!existsSync(target) || !statSync(target).isFile()) {
      problems.push({
        rule: 'file-missing',
        file: file.path,
        message: `missing canonical file; ${writeHint}`,
      });
      continue;
    }
    if (readFileSync(target, 'utf8') !== file.content) {
      problems.push({
        rule: 'file-stale',
        file: file.path,
        message: `differs from the canonical template; ${writeHint}`,
      });
    }
  }
  // The starter client test pair is user-edited after generation, so --check
  // verifies existence only and never byte-compares either file.
  if (!hostOnly) {
    for (const relative of [CLIENT_HARNESS_PATH, CLIENT_TEST_PATH]) {
      const target = path.join(options.pluginDir, relative);
      if (!existsSync(target) || !statSync(target).isFile()) {
        problems.push({
          rule: 'file-missing',
          file: relative,
          message: 'missing starter client test file; run init-ts-plugin --write',
        });
      }
    }
  }
  if (prepareMode && !ignoresDist) {
    problems.push({
      rule: 'gitignore-dist',
      file: GITIGNORE_PATH,
      message: '.gitignore does not ignore dist; add dist/ or remove scripts.prepare',
    });
  }
  if (current !== undefined) {
    problems.push(
      ...validatePackage(current, {
        mode,
        prepareMode,
        scriptTargetExists: (relative) => existsSync(path.join(options.pluginDir, relative)),
      }),
    );
  }
  return { ok: problems.length === 0, problems };
}
