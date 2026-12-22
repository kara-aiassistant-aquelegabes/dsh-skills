#!/usr/bin/env node
/**
 * One-command compliance suite for a DSH plugin.
 *
 * Runs the static audit, the form schema parity check, the client bundle
 * check and the TypeScript scaffold check in one pass, marking checks that
 * apply to the plugin as required. A required check that cannot run becomes a
 * `required-check-skipped` problem.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatCheckLine, formatFinding, formatOkSummary, formatProblemSummary } from './check-plugin/format.mjs';
import { runPluginChecks } from './check-plugin/run.mjs';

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

const USAGE = `Usage: node check-plugin.mjs <plugin-dir> [options]

Run the full DSH plugin compliance suite: static audit, form schema parity,
client bundle freshness and TypeScript scaffold check. The scaffold check
validates client mode when the package declares a client or
src/client/entry.ts exists, and Host-only mode otherwise.

Options:
  --json                  Print {ok, checks, problems, warnings, summary} as JSON
  --agents-index <path>   Override the agents-index.mjs script path
  --config <path>         Config module for form-schema (plugin-relative)
  --client <path>         Client bundle for form-schema (plugin-relative)
  --fields <module>       Form metadata module for form-schema (plugin-relative)
  --locales <module>      Locale dictionaries module for form-schema (plugin-relative)
  --entry <file>          Client entry for the bundle check (default src/client/entry.ts)
  --out <file>            Client bundle output to compare (default dist/client.js)
  --id <package-id>       Module loader id (default package.json name)
  --help                  Show this message

Checks run in this order: audit, form-schema, client-bundle, scaffold.
Exit codes: 0 clean, 1 problems or a required check skipped, 2 usage or environment error.`;

const VALUE_OPTIONS = new Map([
  ['--agents-index', 'agentsIndex'],
  ['--config', 'config'],
  ['--client', 'client'],
  ['--fields', 'fields'],
  ['--locales', 'locales'],
  ['--entry', 'entry'],
  ['--out', 'out'],
  ['--id', 'id'],
]);

/** Usage error; the CLI maps it to exit 2. */
export class UsageError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

/**
 * Parse the command line arguments.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {{pluginDir: string, json: boolean, help: boolean, agentsIndex?: string, config?: string, client?: string, fields?: string, locales?: string, entry?: string, out?: string, id?: string}}
 */
export function parseArgs(argv) {
  const options = { pluginDir: '', json: false, help: false };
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
    if (named && VALUE_OPTIONS.has(named[1])) {
      const key = VALUE_OPTIONS.get(named[1]);
      let value = named[2];
      if (value === undefined) {
        value = argv[index + 1];
        if (value === undefined || value === '' || value.startsWith('--')) {
          throw new UsageError(`missing value for ${named[1]}`);
        }
        index += 1;
      }
      if (value === '') throw new UsageError(`missing value for ${named[1]}`);
      options[key] = value;
      continue;
    }
    if (argument.startsWith('-')) throw new UsageError(`unknown option ${argument}`);
    if (options.pluginDir !== '') throw new UsageError(`unexpected argument ${argument}`);
    options.pluginDir = argument;
  }
  if (options.help) return options;
  if (options.pluginDir === '') throw new UsageError('missing <plugin-dir>');
  options.pluginDir = path.resolve(process.cwd(), options.pluginDir);
  return options;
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
    if (!existsSync(options.pluginDir) || !statSync(options.pluginDir).isDirectory()) {
      throw new UsageError(`plugin directory not found: ${options.pluginDir}`);
    }
    const result = await runPluginChecks(options.pluginDir, {
      agentsIndex: options.agentsIndex,
      config: options.config,
      client: options.client,
      fields: options.fields,
      locales: options.locales,
      entry: options.entry,
      out: options.out,
      id: options.id,
    });
    if (options.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (const check of result.checks) process.stdout.write(`${formatCheckLine(check)}\n`);
      for (const problem of result.problems) process.stdout.write(`${formatFinding(problem)}\n`);
      for (const warning of result.warnings) {
        process.stderr.write(`warning: ${formatFinding(warning)}\n`);
      }
      if (result.ok) {
        process.stdout.write(`${formatOkSummary(result.summary)}\n`);
      } else {
        process.stderr.write(`${formatProblemSummary(result.summary)}\n`);
      }
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`check-plugin: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (isMain()) {
  process.exitCode = await main();
}
