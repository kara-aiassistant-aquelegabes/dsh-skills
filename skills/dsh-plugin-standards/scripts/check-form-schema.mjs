#!/usr/bin/env node
/**
 * Check a plugin settings form against the Host Config schema and locales.
 *
 * Loads the built Host Config module, the client form metadata (built bundle
 * or imported module) and the en/pt/es/zh dictionaries, then verifies volatile
 * paths, numeric bounds and step, boolean defaults, locale keys and every
 * volatile schema field surfaced in the form.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFormSchema } from './form-schema/check.mjs';
import { loadPluginForm } from './form-schema/load.mjs';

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

const USAGE = `Usage: node check-form-schema.mjs <plugin-dir> [options]

Check that client form metadata matches the Host Config schema and locale
dictionaries.

Options:
  --config <path>    Config module relative to the plugin (default dist/config.js)
  --client <path>    Built client bundle (default dist/client.js or client.js)
  --fields <module>  Module exporting FIELDS, TABS and SECTIONS metadata
  --locales <module> Module exporting {en, pt, es, zh} or dictionaries
  --json             Print {ok, problems} as JSON
  --help             Show this message

Relative paths resolve against <plugin-dir>. Exit codes: 0 clean, 1 problems,
2 usage or load error.`;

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
 * @returns {{pluginDir: string, config?: string, client?: string, fields?: string, locales?: string, json: boolean, help: boolean}}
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
    const named = argument.match(/^--(config|client|fields|locales)(?:=(.*))?$/u);
    if (named) {
      let value = named[2];
      if (value === undefined) {
        value = argv[index + 1];
        if (value === undefined || value === '' || value.startsWith('--')) {
          throw new UsageError(`missing value for --${named[1]}`);
        }
        index += 1;
      }
      if (value === '') throw new UsageError(`missing value for --${named[1]}`);
      options[named[1]] = value;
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
    const form = await loadPluginForm(options.pluginDir, {
      config: options.config,
      client: options.client,
      fields: options.fields,
      locales: options.locales,
    });
    const result = checkFormSchema(form);
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ ok: result.ok, problems: result.problems }, null, 2)}\n`);
    } else if (result.ok) {
      process.stdout.write(`ok: ${form.fields.length} field(s) match the Config schema and locale dictionaries\n`);
    } else {
      for (const problem of result.problems) {
        process.stdout.write(`${problem.path}: ${problem.rule} ${problem.message}\n`);
      }
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`check-form-schema: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (isMain()) {
  process.exitCode = await main();
}
