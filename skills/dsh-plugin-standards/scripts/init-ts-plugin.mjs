#!/usr/bin/env node
/**
 * Write or check the TypeScript plugin scaffold.
 *
 * The scaffold owns the four tsconfig files, a vendored scripts/build-client.mjs
 * with embedded defaults, .github/workflows/test.yml and the canonical
 * package.json fields. --write creates or updates them; --check compares the
 * files byte for byte and validates the manifest without writing.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderClientScript } from './build-client.mjs';
import {
  CANONICAL_FILES,
  DEFAULT_ENTRY,
  DEFAULT_OUT,
  SCRIPT_PATH,
  isRecord,
  mergePackage,
  resolvePackageId,
  validatePackage,
} from './scaffold/templates.mjs';

const SELF = fileURLToPath(import.meta.url);
const USAGE = `Usage: node init-ts-plugin.mjs <plugin-dir> --write|--check [options]

Write or check the canonical TypeScript DSH plugin scaffold: four tsconfig
files, a vendored scripts/build-client.mjs with embedded defaults, the test
workflow and the canonical package.json fields.

Options:
  --write                 Create or update the canonical files and package.json
  --check                 Compare files byte for byte and validate package.json
  --package <id>          Package id when package.json has no name
  --entry <path>          Client entry embedded in the build script (default ${DEFAULT_ENTRY})
  --out <path>            Client bundle path embedded in the build script (default ${DEFAULT_OUT})
  --json                  Print results as JSON: {ok, problems} for --check,
                          {ok, packageId, written, pruned, warnings} for --write
  --help                  Show this message

Problem lines use: file: rule message
Exit codes: 0 clean, 1 --check found problems, 2 usage or environment error.`;

/** Usage or environment error; the CLI maps it to exit 2. */
export class UsageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

/** Store one option value on the parsed options object. */
function applyValue(options, name, value) {
  if (name === '--package') options.packageId = value;
  else if (name === '--entry') options.entry = value;
  else options.out = value;
}

/**
 * Parse the command line arguments.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {{pluginDir: string, write: boolean, check: boolean, packageId: string, entry: string, out: string, json: boolean, help: boolean}}
 */
export function parseArgs(argv) {
  const options = {
    pluginDir: '',
    write: false,
    check: false,
    packageId: '',
    entry: DEFAULT_ENTRY,
    out: DEFAULT_OUT,
    json: false,
    help: false,
  };
  const valueOptions = ['--package', '--entry', '--out'];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (argument === '--write') {
      options.write = true;
      continue;
    }
    if (argument === '--check') {
      options.check = true;
      continue;
    }
    if (argument === '--json') {
      options.json = true;
      continue;
    }
    if (valueOptions.includes(argument)) {
      const value = argv[index + 1];
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new UsageError(`missing value for ${argument}`);
      }
      index += 1;
      applyValue(options, argument, value);
      continue;
    }
    const equals = argument.match(/^(--package|--entry|--out)=(.*)$/u);
    if (equals) {
      if (equals[2] === '') throw new UsageError(`missing value for ${equals[1]}`);
      applyValue(options, equals[1], equals[2]);
      continue;
    }
    if (argument.startsWith('-')) throw new UsageError(`unknown option ${argument}`);
    if (options.pluginDir !== '') throw new UsageError(`unexpected argument ${argument}`);
    options.pluginDir = argument;
  }
  if (options.help) return options;
  if (options.pluginDir === '') throw new UsageError('missing <plugin-dir>');
  if (options.write && options.check) throw new UsageError('choose one of --write or --check');
  if (!options.write && !options.check) throw new UsageError('missing --write or --check');
  options.pluginDir = path.resolve(process.cwd(), options.pluginDir);
  return options;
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
 * @param {{id: string, entry: string, out: string}} options
 * @returns {Array<{path: string, content: string}>}
 */
export function scaffoldFiles({ id, entry, out }) {
  return [
    ...CANONICAL_FILES,
    { path: SCRIPT_PATH, content: renderClientScript({ entry, out, id }) },
  ];
}

/**
 * Write the scaffold files and merged package.json into a plugin directory.
 *
 * Known-stale package.json entries are reported alongside the written files:
 * `pruned` lists `files` entries dropped by the merge, `warnings` lists
 * non-canonical scripts left in place that reference a missing
 * `scripts/*.mjs` target or a `*.test.mjs` glob.
 *
 * @param {{pluginDir: string, packageId: string, entry: string, out: string}} options
 * @returns {{packageId: string, written: string[], pruned: Array<object>, warnings: Array<object>}}
 */
export function writeScaffold(options) {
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
  const files = scaffoldFiles({ id, entry: options.entry, out: options.out });
  mkdirSync(options.pluginDir, { recursive: true });
  for (const file of files) {
    const target = path.join(options.pluginDir, file.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.content, 'utf8');
  }
  const stale = [];
  const merged = mergePackage(current, {
    id,
    staleCollector: stale,
    scriptTargetExists: (relative) => existsSync(path.join(options.pluginDir, relative)),
  });
  writeFileSync(packagePath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  return {
    packageId: id,
    written: [...files.map((file) => file.path), 'package.json'],
    pruned: stale.filter((entry) => entry.action === 'pruned'),
    warnings: stale.filter((entry) => entry.action === 'warned'),
  };
}

/**
 * Compare the scaffold files and package fields without writing.
 *
 * @param {{pluginDir: string, packageId: string, entry: string, out: string}} options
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
  const files = id === '' ? CANONICAL_FILES : scaffoldFiles({ id, entry: options.entry, out: options.out });
  for (const file of files) {
    const target = path.join(options.pluginDir, file.path);
    if (!existsSync(target) || !statSync(target).isFile()) {
      problems.push({
        rule: 'file-missing',
        file: file.path,
        message: 'missing canonical file; run init-ts-plugin --write',
      });
      continue;
    }
    if (readFileSync(target, 'utf8') !== file.content) {
      problems.push({
        rule: 'file-stale',
        file: file.path,
        message: 'differs from the canonical template; run init-ts-plugin --write',
      });
    }
  }
  if (current !== undefined) {
    problems.push(
      ...validatePackage(current, {
        scriptTargetExists: (relative) => existsSync(path.join(options.pluginDir, relative)),
      }),
    );
  }
  return { ok: problems.length === 0, problems };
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
    if (options.write) {
      if (existsSync(options.pluginDir) && !statSync(options.pluginDir).isDirectory()) {
        throw new UsageError(`plugin path is not a directory: ${options.pluginDir}`);
      }
      const result = writeScaffold(options);
      if (options.json) {
        process.stdout.write(
          `${JSON.stringify(
            {
              ok: true,
              packageId: result.packageId,
              written: result.written,
              pruned: result.pruned,
              warnings: result.warnings,
            },
            null,
            2,
          )}\n`,
        );
      } else {
        process.stdout.write(`scaffold: wrote ${result.written.length} files for ${result.packageId}\n`);
        for (const entry of result.pruned) {
          process.stdout.write(`scaffold: pruned package.json ${entry.field} entry "${entry.entry}": ${entry.reason}\n`);
        }
        for (const entry of result.warnings) {
          process.stdout.write(`scaffold: warning package.json ${entry.field} "${entry.entry}": ${entry.reason}\n`);
        }
      }
      return 0;
    }
    if (!existsSync(options.pluginDir) || !statSync(options.pluginDir).isDirectory()) {
      throw new UsageError(`plugin directory not found: ${options.pluginDir}`);
    }
    const result = checkScaffold(options);
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ ok: result.ok, problems: result.problems }, null, 2)}\n`);
    } else {
      for (const problem of result.problems) {
        process.stdout.write(`${problem.file}: ${problem.rule} ${problem.message}\n`);
      }
      if (result.ok) process.stdout.write('ok: scaffold is up to date\n');
      else process.stderr.write(`${result.problems.length} problem(s) found\n`);
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`init-ts-plugin: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === SELF) {
  process.exitCode = main();
}
