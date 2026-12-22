#!/usr/bin/env node
/**
 * Write or check the TypeScript plugin scaffold.
 *
 * The scaffold owns the four tsconfig files, a vendored scripts/build-client.mjs
 * with embedded defaults, .github/workflows/test.yml, the canonical
 * package.json fields, and a starter client bundle test pair. --write creates
 * or updates the canonical files; test/client-harness.ts and
 * test/client.test.ts are emitted only when absent, so local edits survive a
 * rerun. --check compares the canonical files byte for byte (the client pair
 * is existence-only) and validates the manifest without writing.
 *
 * --host-only selects the Host-only mode: three tsconfig files (no
 * tsconfig.client.json), no vendored client bundler, no starter client test
 * pair, and package.json fields without exports["./client"], dsh.client,
 * @types/react or esbuild. --check without the flag detects Host-only when
 * the package declares no client and src/client/entry.ts is absent, as long
 * as a root tsconfig exists.
 *
 * --no-committed-dist selects the prepare-built mode: package.json gains a
 * prepare script, .gitignore gains a dist ignore when missing, and the
 * workflow omits the committed dist check. --check without the flag detects
 * prepare mode when scripts.prepare or a dist ignore is present.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ENTRY, DEFAULT_OUT } from './scaffold/templates.mjs';
import { UsageError, checkScaffold, scaffoldWarningLine, writeScaffold } from './scaffold/write.mjs';

export { CLIENT_HARNESS_PATH, CLIENT_TEST_PATH, DEFAULT_PRIMITIVE_NAMES, detectClientPrimitives } from './scaffold/client-test.mjs';
export {
  UsageError,
  checkScaffold,
  resolveCheckMode,
  scaffoldFiles,
  scaffoldWarningLine,
  writeScaffold,
} from './scaffold/write.mjs';

const SELF = fileURLToPath(import.meta.url);

/** Whether this script is the process entry point, following symlinks. */
function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF);
  } catch {
    return false;
  }
}

const USAGE = `Usage: node init-ts-plugin.mjs <plugin-dir> --write|--check [options]

Write or check the canonical TypeScript DSH plugin scaffold. Client mode (the
default) owns four tsconfig files, a vendored scripts/build-client.mjs with
embedded defaults, the test workflow, the canonical package.json fields and a
starter client bundle test (test/client-harness.ts plus test/client.test.ts,
emitted only when absent). The client pair is emitted on every --write; when
no entry exists at scaffold time the starter falls back to the harness default
primitive names.

Host-only mode (--host-only) owns tsconfig.base.json, tsconfig.build.json,
tsconfig.test.json and the test workflow, with no client bundler, no client
test pair, no ./client export, no dsh.client and no @types/react or esbuild
pins.

Options:
  --write                 Create or update the canonical files and package.json
  --check                 Compare files byte for byte and validate package.json;
                          in client mode the two starter client test files are
                          existence-only. Without --host-only, --check detects
                          Host-only from a root tsconfig and the absence of
                          client signals
  --host-only             Use the Host-only scaffold for --write and --check
  --no-committed-dist     Prepare-built dist for --write and --check: add
                          scripts.prepare "npm run build", ignore dist in
                          .gitignore and write the workflow without the
                          committed dist check; combines with --host-only
  --package <id>          Package id when package.json has no name
  --entry <path>          Client entry embedded in the build script (default ${DEFAULT_ENTRY})
  --out <path>            Client bundle path embedded in the build script (default ${DEFAULT_OUT})
  --json                  Print results as JSON: {ok, problems} for --check,
                          {ok, packageId, written, pruned, warnings} for --write
  --help                  Show this message

Problem lines use: file: rule message
Exit codes: 0 clean, 1 --check found problems, 2 usage or environment error.`;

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
 * @returns {{pluginDir: string, write: boolean, check: boolean, hostOnly: boolean, noCommittedDist: boolean, packageId: string, entry: string, out: string, json: boolean, help: boolean}}
 */
export function parseArgs(argv) {
  const options = {
    pluginDir: '',
    write: false,
    check: false,
    hostOnly: false,
    noCommittedDist: false,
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
    if (argument === '--host-only') {
      options.hostOnly = true;
      continue;
    }
    if (argument === '--no-committed-dist') {
      options.noCommittedDist = true;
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
        const modeLabel = options.hostOnly ? ' (host-only)' : '';
        process.stdout.write(`scaffold: wrote ${result.written.length} files for ${result.packageId}${modeLabel}\n`);
        for (const entry of result.pruned) {
          process.stdout.write(`scaffold: pruned package.json ${entry.field} entry "${entry.entry}": ${entry.reason}\n`);
        }
        for (const entry of result.warnings) {
          process.stdout.write(`${scaffoldWarningLine(entry)}\n`);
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

if (isMain()) {
  process.exitCode = main();
}
