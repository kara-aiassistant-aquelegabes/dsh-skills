#!/usr/bin/env node
/**
 * Bundle a DSH plugin client entry into the lazy-CJS registration file.
 *
 * esbuild compiles the TypeScript entry to a browser CommonJS bundle with
 * `react` and the shared UI primitives left external, and this script wraps
 * the output in the `window.__ModuleLoader__.load` registration the DSH module
 * table expects. With `--check` it builds in memory and compares bytes without
 * writing, so CI can prove the committed client bundle is current.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../..');
const SELF = fileURLToPath(import.meta.url);
/** Defaults baked into a vendored copy; this skill copy keeps null. */
const EMBEDDED_DEFAULTS = null;

/** Externals left to the host module table by default. */
export const DEFAULT_EXTERNALS = ['react', '@deepseek-ai/dsh-client-ui-primitives/client'];
const VALUE_OPTIONS = ['--entry', '--out', '--id', '--external', '--emit-script'];

const USAGE = `Usage:
  node build-client.mjs --entry <file> --out <file> --id <package-id> [options]
  node build-client.mjs --emit-script <file> --id <package-id> [--entry <file>] [--out <file>]

Bundle a DSH plugin client entry and wrap it in the lazy-CJS module loader
registration. An emitted copy embeds its defaults, so running it with no flags
builds, and --check verifies the committed bundle.

Options:
  --entry <file>        Entry module, usually src/client/entry.ts
  --out <file>          Output bundle, usually dist/client.js
  --id <package-id>     Package id registered with window.__ModuleLoader__
  --external <name>     Keep this import external; repeatable
  --emit-script <file>  Write a self-contained copy with embedded defaults; no build
  --check               Build in memory, compare bytes with --out, never write
  --help                Show this message

Default externals: ${DEFAULT_EXTERNALS.join(', ')}. Extra --external flags are
added to that list. Paths resolve against the current directory.

Exit codes: 0 built or up to date, 1 check failed or build/verification
failure, 2 usage or environment error.`;

/** Error carrying the process exit code. */
export class CliError extends Error {
  /** @param {string} message @param {number} exitCode */
  constructor(message, exitCode = 1) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

/**
 * Parse the command line arguments.
 *
 * @param {string[]} argv - arguments after the script name.
 * @returns {{entry: string, out: string, id: string, externals: string[], check: boolean, emitScript: string, help: boolean}}
 */
export function parseArgs(argv) {
  const defaults = EMBEDDED_DEFAULTS ?? {};
  const options = {
    entry: typeof defaults.entry === 'string' ? defaults.entry : '',
    out: typeof defaults.out === 'string' ? defaults.out : '',
    id: typeof defaults.id === 'string' ? defaults.id : '',
    externals: [],
    check: false,
    emitScript: '',
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (argument === '--check') {
      options.check = true;
      continue;
    }
    if (VALUE_OPTIONS.includes(argument)) {
      const value = argv[index + 1];
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new CliError(`missing value for ${argument}`, 2);
      }
      index += 1;
      applyOption(options, argument, value);
      continue;
    }
    const equals = argument.match(/^(--entry|--out|--id|--external|--emit-script)=(.*)$/);
    if (equals) {
      if (equals[2] === '') throw new CliError(`missing value for ${equals[1]}`, 2);
      applyOption(options, equals[1], equals[2]);
      continue;
    }
    throw new CliError(argument.startsWith('-') ? `unknown option ${argument}` : `unexpected argument ${argument}`, 2);
  }
  if (options.help) return options;
  if (options.emitScript !== '') {
    if (options.id === '') throw new CliError('missing --id <package-id>', 2);
    if (options.entry === '') options.entry = 'src/client/entry.ts';
    if (options.out === '') options.out = 'dist/client.js';
    options.emitScript = path.resolve(process.cwd(), options.emitScript);
    return options;
  }
  if (options.entry === '') throw new CliError('missing --entry <file>', 2);
  if (options.out === '') throw new CliError('missing --out <file>', 2);
  if (options.id === '') throw new CliError('missing --id <package-id>', 2);
  options.entry = path.resolve(process.cwd(), options.entry);
  options.out = path.resolve(process.cwd(), options.out);
  options.externals = [...new Set([...DEFAULT_EXTERNALS, ...options.externals])];
  return options;
}

/** Store one parsed option on the options object. */
function applyOption(options, name, value) {
  if (name === '--external') options.externals.push(value);
  else if (name === '--emit-script') options.emitScript = value;
  else options[name.slice(2)] = value;
}

/** Nearest directory containing package.json, starting from a path. */
function packageRoot(start) {
  let current = path.resolve(start);
  if (existsSync(current) && statSync(current).isFile()) current = path.dirname(current);
  for (;;) {
    if (existsSync(path.join(current, 'package.json'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

/**
 * Resolve esbuild from the target project of the entry file, cwd, script
 * directory or a sibling dsh-skills checkout.
 *
 * @param {string} cwd - working directory of the invocation.
 * @param {string} [entryPath] - entry file; its package root is the target project.
 * @returns {Promise<{build: Function}>}
 */
export async function resolveEsbuild(cwd = process.cwd(), entryPath) {
  const candidates = [
    entryPath !== undefined ? packageRoot(entryPath) : undefined,
    packageRoot(cwd),
    cwd,
    packageRoot(HERE) ?? HERE,
    REPO_ROOT,
    path.resolve(cwd, '..', 'dsh-skills'),
    path.resolve(REPO_ROOT, '..', 'dsh-skills'),
    process.env.DSH_SKILLS_ROOT,
  ].filter((candidate) => typeof candidate === 'string' && candidate !== '' && existsSync(candidate));
  const seen = new Set();
  for (const base of candidates) {
    if (seen.has(base)) continue;
    seen.add(base);
    try {
      const esbuild = createRequire(path.join(base, '__dsh_build_client__.js'))('esbuild');
      if (esbuild && typeof esbuild.build === 'function') return esbuild;
    } catch (error) {
      if (error && error.code === 'MODULE_NOT_FOUND') continue;
      throw new CliError(`cannot load esbuild from ${base}: ${error instanceof Error ? error.message : String(error)}`, 2);
    }
  }
  throw new CliError(
    'cannot find esbuild; install it in the plugin (npm install --save-dev esbuild@0.28.2), ' +
      'in the dsh-skills checkout (npm install), or set DSH_SKILLS_ROOT to a checkout that has it',
    2,
  );
}

/**
 * Wrap a CommonJS bundle text in the lazy-CJS module loader registration.
 *
 * @param {string} code - esbuild CommonJS output.
 * @param {string} id - package id registered with the module loader.
 * @returns {string}
 */
export function wrapClient(code, id) {
  return [
    'window.__ModuleLoader__.load({',
    `  id: ${JSON.stringify(id)},`,
    '  factory(require) {',
    '    var module = { exports: {} };',
    '    var exports = module.exports;',
    '    (function (module, exports, require) {',
    code,
    '    })(module, exports, require);',
    '    return { ...module.exports };',
    '  },',
    '});',
    '',
  ].join('\n');
}

/** Render a self-contained copy of this script with embedded defaults. */
export function renderClientScript({ entry, out, id }) {
  if (!entry || !out || !id) throw new CliError('emit-script requires entry, out and id', 2);
  const block = `const EMBEDDED_DEFAULTS = {
  entry: ${JSON.stringify(entry)},
  out: ${JSON.stringify(out)},
  id: ${JSON.stringify(id)},
};`;
  const source = readFileSync(SELF, 'utf8');
  const nullMarker = 'const EMBEDDED_DEFAULTS = null;';
  if (source.includes(nullMarker)) return source.replace(nullMarker, block);
  const embedded = /const EMBEDDED_DEFAULTS = \{\n[\s\S]*?\n\};/;
  if (embedded.test(source)) return source.replace(embedded, block);
  throw new CliError('cannot locate EMBEDDED_DEFAULTS in build-client.mjs', 1);
}

/** Write a self-contained client build script with embedded defaults. */
export function emitClientScript({ path: scriptPath, entry, out, id, cwd = process.cwd() }) {
  const file = path.resolve(cwd, scriptPath);
  const rendered = renderClientScript({ entry, out, id });
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, rendered, 'utf8');
  return { status: 'written', path: file, bytes: Buffer.byteLength(rendered, 'utf8') };
}

/** Package name of an import specifier, keeping the scope. */
function packageNameOf(specifier) {
  const parts = specifier.split('/');
  if (specifier.startsWith('@')) return parts.slice(0, 2).join('/');
  return parts[0];
}

/** Package name extracted from a metafile input path. */
function inputPackage(input) {
  const normalized = input.split(path.sep).join('/');
  const index = normalized.lastIndexOf('node_modules/');
  if (index === -1) return undefined;
  const rest = normalized.slice(index + 'node_modules/'.length);
  if (rest.startsWith('@')) return rest.split('/').slice(0, 2).join('/');
  return rest.split('/')[0];
}

/**
 * Verify the emitted registration and that configured externals stayed external.
 *
 * @param {{wrapped: string, id: string, metafile: {outputs?: Record<string, {imports?: Array<{path: string, external?: boolean}>}>, inputs?: Record<string, unknown>}, externals: string[]}} input
 * @returns {string[]} problems found, empty when the bundle is valid.
 */
export function verifyBundle({ wrapped, id, metafile, externals }) {
  const problems = [];
  if (!wrapped.includes('window.__ModuleLoader__.load({')) {
    problems.push('bundle does not call window.__ModuleLoader__.load');
  }
  if (!wrapped.includes('factory(require) {')) {
    problems.push('bundle is missing the factory(require) registration');
  }
  const idMatch = wrapped.match(/^\s*id:\s*(.+),$/m);
  let emittedId;
  try {
    emittedId = idMatch ? JSON.parse(idMatch[1]) : undefined;
  } catch {
    emittedId = undefined;
  }
  if (emittedId !== id) {
    problems.push(`registered id ${JSON.stringify(emittedId)} does not match ${JSON.stringify(id)}`);
  }

  const outputs = Object.values(metafile?.outputs ?? {});
  const imports = outputs.flatMap((output) => output?.imports ?? []);
  const inputs = [
    ...Object.keys(metafile?.inputs ?? {}),
    ...outputs.flatMap((output) => Object.keys(output?.inputs ?? {})),
  ];
  for (const external of externals) {
    const pkg = packageNameOf(external);
    const matching = imports.filter((entry) => entry.path === external || entry.path.startsWith(`${external}/`));
    for (const entry of matching) {
      if (entry.external !== true) {
        problems.push(`configured external "${external}" was bundled as "${entry.path}"`);
      }
    }
    const bundledInput = inputs.find((input) => {
      const name = inputPackage(input);
      return name !== undefined && (name === pkg || input.split(path.sep).join('/').includes(`node_modules/${external}/`));
    });
    if (bundledInput !== undefined) {
      problems.push(`configured external "${external}" was bundled from ${bundledInput}`);
    }
  }
  return [...new Set(problems)];
}

/**
 * Build the wrapped client bundle in memory and write or compare it.
 *
 * @param {{entry: string, out: string, id: string, externals: string[], check: boolean, cwd?: string}} options
 * @returns {Promise<{status: 'written'|'same'|'stale'|'missing', out: string, bytes: number}>}
 */
export async function buildClient({ entry, out, id, externals, check, cwd = process.cwd() }) {
  if (!existsSync(entry) || !statSync(entry).isFile()) {
    throw new CliError(`entry file not found: ${path.relative(cwd, entry) || entry}`, 2);
  }
  const esbuild = await resolveEsbuild(cwd, entry);
  let result;
  try {
    result = await esbuild.build({
      entryPoints: [entry],
      outfile: out,
      bundle: true,
      format: 'cjs',
      platform: 'browser',
      target: 'es2022',
      minify: false,
      write: false,
      metafile: true,
      logLevel: 'silent',
      external: externals,
    });
  } catch (error) {
    const errors = Array.isArray(error?.errors) ? error.errors : [];
    const detail = errors.length > 0
      ? errors.map((item) => `${item.text}${item.location ? ` at ${item.location.file}:${item.location.line}` : ''}`).join('; ')
      : error instanceof Error ? error.message : String(error);
    throw new CliError(`esbuild failed: ${detail}`, 1);
  }
  const output = result.outputFiles?.[0];
  if (output === undefined) throw new CliError('esbuild produced no output', 1);
  const wrapped = wrapClient(output.text, id);
  const problems = verifyBundle({ wrapped, id, metafile: result.metafile, externals });
  if (problems.length > 0) {
    throw new CliError(`bundle verification failed:\n  - ${problems.join('\n  - ')}`, 1);
  }
  const bytes = Buffer.byteLength(wrapped, 'utf8');
  if (check) {
    if (!existsSync(out)) return { status: 'missing', out, bytes };
    const existing = readFileSync(out);
    const same = existing.equals(Buffer.from(wrapped, 'utf8'));
    return { status: same ? 'same' : 'stale', out, bytes };
  }
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, wrapped, 'utf8');
  return { status: 'written', out, bytes };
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
    if (options.emitScript !== '') {
      const display = path.relative(process.cwd(), options.emitScript) || options.emitScript;
      const result = emitClientScript({
        path: options.emitScript,
        entry: options.entry,
        out: options.out,
        id: options.id,
      });
      process.stdout.write(`client script: ${display} (${result.bytes} bytes)\n`);
      return 0;
    }
    const display = path.relative(process.cwd(), options.out) || options.out;
    const result = await buildClient(options);
    if (result.status === 'written') {
      process.stdout.write(`client bundle: ${display} (${result.bytes} bytes)\n`);
      return 0;
    }
    if (result.status === 'same') {
      process.stdout.write(`ok: ${display} is up to date\n`);
      return 0;
    }
    if (result.status === 'missing') {
      process.stderr.write(`out of date: ${display} is missing; run build-client.mjs to create it\n`);
      return 1;
    }
    process.stderr.write(`out of date: ${display} differs from the current bundle; run build-client.mjs to update it\n`);
    return 1;
  } catch (error) {
    const exitCode = error instanceof CliError ? error.exitCode : 1;
    process.stderr.write(`build-client: ${error instanceof Error ? error.message : String(error)}\n`);
    if (error instanceof CliError && error.exitCode === 2 && !error.message.startsWith('build-client:')) {
      process.stderr.write('Run with --help for usage.\n');
    }
    return exitCode;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === SELF) {
  process.exitCode = await main();
}
