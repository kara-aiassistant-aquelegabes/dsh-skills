#!/usr/bin/env node
/**
 * CLI for the coding-standards config duplication scan.
 *
 * Reports numeric and string constants with the same value in two or more
 * hand-written JavaScript and TypeScript files, including arithmetic forms
 * such as 512 * 1024 and 524288. Findings are warnings; exit code 0 means the
 * scan completed, not that the project is free of duplicates.
 */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractConstants,
  findDuplicatedConstants,
  isScannableFile,
  suggestKey,
} from './config-duplication/scan.mjs';

export { extractConstants, findDuplicatedConstants, suggestKey };

const SELF = fileURLToPath(import.meta.url);
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'vendor', 'fixtures', '__fixtures__', 'snapshots', '__snapshots__', 'testdata', 'test-data', 'test_data', 'test', 'tests', '__tests__']);

/** Whether this script is the process entry point, following symlinks. */
function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF);
  } catch {
    return false;
  }
}

const USAGE = `Usage: node config-duplication.mjs <dir> [options]

Scan hand-written JavaScript and TypeScript files under <dir> for numeric and
string constants with the same value in two or more different files, including
arithmetic forms such as 512 * 1024 and 524288. Test files, fixtures, generated
banners, declaration files and minified files are skipped. Domain constants,
error messages and trivial values are ignored. Findings are warnings: exit
code 0 means the scan completed, even with findings.

Options:
  --json      Print {ok, findings, summary} as JSON
  --help      Show this message

Finding lines use:
file:line: config-duplication (coding-standards) constant NAME = VALUE duplicates OTHER at file:line; move shared limits or defaults to config.json (coding-standards)

Exit codes: 0 scan completed (findings are warnings), 2 usage or environment error.`;

/** Usage error; the CLI maps it to exit 2. */
export class UsageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

/**
 * Parse command line arguments.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {{dir: string, json: boolean, help: boolean}}
 */
export function parseArgs(argv) {
  const options = { dir: '', json: false, help: false };
  for (const argument of argv) {
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--json') options.json = true;
    else if (argument.startsWith('-')) throw new UsageError(`unknown option ${argument}`);
    else if (options.dir !== '') throw new UsageError(`unexpected argument ${argument}`);
    else options.dir = argument;
  }
  if (options.help) return options;
  if (options.dir === '') throw new UsageError('missing <dir>');
  options.dir = path.resolve(process.cwd(), options.dir);
  return options;
}

function isSourceFile(name) {
  const lower = name.toLowerCase();
  if (/\.d\.[cm]?ts$/u.test(lower) || /\.min\.(?:js|mjs|cjs)$/u.test(lower)) return false;
  const dot = lower.lastIndexOf('.');
  return dot !== -1 && SOURCE_EXTENSIONS.has(lower.slice(dot));
}

function isTestPath(relative) {
  const parts = relative.split('/');
  const name = parts.pop() ?? '';
  return parts.some((part) => part === 'test' || part === 'tests' || part === '__tests__') || /\.(?:test|spec)\.[^.]+$/u.test(name);
}

function discoverFiles(root) {
  const files = [];
  const walk = (directory, prefix) => {
    const entries = readdirSync(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isSymbolicLink()) continue;
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path.join(directory, entry.name), relative);
      } else if (entry.isFile() && isSourceFile(entry.name) && !isTestPath(relative)) {
        const record = { relative, text: readFileSync(path.join(directory, entry.name), 'utf8').replace(/^\uFEFF/u, '') };
        if (isScannableFile(record)) files.push(record);
      }
    }
  };
  walk(root, '');
  return files;
}

function formatValue(value) {
  return typeof value === 'string' ? `'${value}'` : String(value);
}

function formatFinding(finding) {
  const others = finding.others.map((other) => `${other.name} at ${other.file}:${other.line}`).join(', ');
  return `${finding.file}:${finding.line}: config-duplication (coding-standards) constant ${finding.name} = ${formatValue(finding.value)} duplicates ${others}; move shared limits or defaults to config.json (coding-standards)`;
}

/**
 * Run the CLI and return the process exit code.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {number}
 */
export function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      process.stdout.write(`${USAGE}\n`);
      return 0;
    }
    let stat;
    try {
      stat = statSync(options.dir);
    } catch {
      throw new UsageError(`directory not found: ${options.dir}`);
    }
    if (!stat.isDirectory()) throw new UsageError(`not a directory: ${options.dir}`);
    const files = discoverFiles(options.dir);
    const findings = findDuplicatedConstants(files);
    if (options.json) {
      const result = { ok: true, findings, summary: { files: files.length, findings: findings.length } };
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (const finding of findings) process.stdout.write(`${formatFinding(finding)}\n`);
      if (findings.length === 0) process.stdout.write(`ok: no duplicated constants (${files.length} source files)\n`);
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`config-duplication: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (isMain()) process.exitCode = main(process.argv.slice(2));
