#!/usr/bin/env node
/**
 * One-pass static compliance audit for a DSH plugin.
 *
 * Reports hand-written file length, `any` usage, AGENTS.md indexes, locale
 * dictionary ids and parity, raw client controls, config.json/config module
 * split, package.json files/exports coverage, lockfile links and committed
 * dist freshness.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPlugin } from './audit/check.mjs';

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

const USAGE = `Usage: node audit-plugin.mjs <plugin-dir> [options]

Run static compliance checks on a DSH plugin against coding-standards and
dsh-plugin-standards rules.

Options:
  --json                  Print {ok, problems, warnings, distFreshness, summary} as JSON
  --agents-index <path>   Override the agents-index.mjs script path
  --help                  Show this message

Problem lines use: file:line: rule (source-skill) message
Warnings go to stderr as: warning: file:line: rule (source-skill) message

Exit codes: 0 clean (warnings allowed), 1 problems found, 2 usage error.`;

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
 * @returns {{pluginDir: string, json: boolean, agentsIndex?: string, help: boolean}}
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
    const named = argument.match(/^--agents-index(?:=(.*))?$/u);
    if (named) {
      let value = named[1];
      if (value === undefined) {
        value = argv[index + 1];
        if (value === undefined || value === '' || value.startsWith('--')) {
          throw new UsageError('missing value for --agents-index');
        }
        index += 1;
      }
      if (value === '') throw new UsageError('missing value for --agents-index');
      options.agentsIndex = value;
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
    const result = await auditPlugin(options.pluginDir, { agentsIndex: options.agentsIndex });
    if (options.json) {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      for (const problem of result.problems) {
        process.stdout.write(`${problem.file}:${problem.line}: ${problem.rule} (${problem.skill}) ${problem.message}\n`);
      }
      for (const warning of result.warnings) {
        process.stderr.write(
          `warning: ${warning.file}:${warning.line}: ${warning.rule} (${warning.skill}) ${warning.message}\n`,
        );
      }
      if (result.problems.length === 0) {
        const freshness =
          result.distFreshness.status === 'verified'
            ? '; dist freshness verified'
            : result.distFreshness.status === 'skipped'
              ? '; dist freshness skipped'
              : '';
        process.stdout.write(`ok: no problems found (${result.summary.files} source files)${freshness}\n`);
      } else {
        process.stderr.write(`${result.problems.length} problem(s) found\n`);
      }
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`audit-plugin: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (isMain()) {
  process.exitCode = await main();
}
