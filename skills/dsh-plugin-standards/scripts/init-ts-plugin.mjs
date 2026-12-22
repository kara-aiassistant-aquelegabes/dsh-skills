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
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderClientScript } from './build-client.mjs';
import {
  CANONICAL_FILES,
  CANONICAL_FILES_HOST_ONLY,
  DEFAULT_ENTRY,
  DEFAULT_OUT,
  SCRIPT_PATH,
  WORKFLOW_TEST_NO_DIST,
  isDistIgnored,
  isRecord,
  mergePackage,
  packageDeclaresClient,
  packageUsesPrepare,
  resolvePackageId,
  validatePackage,
} from './scaffold/templates.mjs';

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

/** Harness copy emitted next to the starter client test. */
export const CLIENT_HARNESS_PATH = 'test/client-harness.ts';

/** Starter client bundle test emitted by --write when absent. */
export const CLIENT_TEST_PATH = 'test/client.test.ts';

/** Primitive names stubbed by the harness when detection finds none. */
export const DEFAULT_PRIMITIVE_NAMES = ['SegmentedTabs', 'Menu', 'Switch', 'Checkbox', 'Input', 'Button'];

const PRIMITIVES_SPECIFIER = '@deepseek-ai/dsh-client-ui-primitives/client';
const HARNESS_ASSET = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/client-test-harness.ts');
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
 * Detect the native primitive names a client entry imports.
 *
 * Reads named imports (including multiline ones) from
 * '@deepseek-ai/dsh-client-ui-primitives/client'; an `as` alias resolves to
 * the imported name the harness must stub. Falls back to the harness default
 * names when the entry text is missing or imports nothing from that module.
 *
 * @param {string|undefined} entryText - client entry source, when it exists.
 * @returns {string[]}
 */
export function detectClientPrimitives(entryText) {
  if (typeof entryText !== 'string' || entryText === '') return [...DEFAULT_PRIMITIVE_NAMES];
  const names = [];
  const pattern = new RegExp(
    `import\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*(['"])${PRIMITIVES_SPECIFIER.replaceAll('/', '\\/')}\\2`,
    'gu',
  );
  for (const match of entryText.matchAll(pattern)) {
    const inner = match[1].replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/[^\n]*/gu, '');
    for (const part of inner.split(',')) {
      const token = part.trim().replace(/^type\s+/u, '');
      const name = token.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+[A-Za-z_$][\w$]*)?$/u)?.[1];
      if (name !== undefined && !names.includes(name)) names.push(name);
    }
  }
  return names.length > 0 ? names : [...DEFAULT_PRIMITIVE_NAMES];
}

/** String constants declared in the entry, for resolving option identifiers. */
function entryConstants(entryText) {
  const constants = new Map();
  const pattern = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?:\s*:\s*[^=;\n]+)?=\s*(?:'([^'\n]*)'|"([^"\n]*)")/gu;
  for (const match of entryText.matchAll(pattern)) {
    constants.set(match[1], match[2] ?? match[3]);
  }
  return constants;
}

/** Read one literal string field from a slots.register options object. */
function fieldValue(optionsText, field, constants) {
  const pattern = new RegExp(String.raw`\b${field}\s*:\s*(?:'([^'\n]*)'|"([^"\n]*)"|` + '`([^`\\n]*)`' + String.raw`|([A-Za-z_$][\w$.]*))`, 'u');
  const match = optionsText.match(pattern);
  if (!match) return undefined;
  const literal = match[1] ?? match[2] ?? (match[3]?.includes('${') ? undefined : match[3]);
  if (literal !== undefined) return { kind: 'literal', value: literal };
  const identifier = match[4];
  const resolved = identifier === undefined ? undefined : constants.get(identifier.split('.').pop());
  return resolved === undefined ? { kind: 'dynamic' } : { kind: 'literal', value: resolved };
}

/** Slice the balanced object starting at the opening brace at `start`. */
function objectAt(text, start) {
  let depth = 0;
  let quote = '';
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (quote !== '') {
      if (char === '\\') index += 1;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
    } else if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2);
      index = end === -1 ? text.length : end + 1;
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return text.slice(start);
}

/** Detect slots.register options, inject calls and the exported inject list. */
function detectClientRegistrations(entryText) {
  const constants = entryConstants(entryText);
  const slots = [];
  for (const match of entryText.matchAll(/slots\s*\.\s*register\s*\(/gu)) {
    let cursor = match.index + match[0].length;
    while (cursor < entryText.length && /\s/u.test(entryText[cursor])) cursor += 1;
    if (entryText[cursor] !== '{') {
      slots.push({ ambiguous: true, hasFieldToken: false });
      continue;
    }
    const optionsText = objectAt(entryText, cursor);
    const name = fieldValue(optionsText, 'name', constants);
    const id = fieldValue(optionsText, 'id', constants);
    const key = fieldValue(optionsText, 'key', constants);
    const both = id !== undefined && key !== undefined;
    const chosen = both ? (id.kind === 'literal' ? { field: 'id', info: id } : { field: 'key', info: key }) : id !== undefined
      ? { field: 'id', info: id }
      : key !== undefined ? { field: 'key', info: key } : undefined;
    slots.push({
      name: name?.kind === 'literal' ? name.value : undefined,
      field: chosen?.field,
      value: chosen?.info.kind === 'literal' ? chosen.info.value : undefined,
      ambiguous: both || chosen?.info.kind !== 'literal',
      hasFieldToken: id !== undefined || key !== undefined,
    });
  }
  let injectNames = [];
  let injectDynamic = false;
  const injectPattern = /slots\s*\.\s*inject\s*\(\s*(?:'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`|([A-Za-z_$][\w$.]*))/gu;
  for (const match of entryText.matchAll(injectPattern)) {
    const literal = match[1] ?? match[2] ?? (match[3]?.includes('${') ? undefined : match[3]);
    const value = literal ?? constants.get(match[4]?.split('.').pop() ?? '');
    if (value === undefined) {
      injectDynamic = true;
      break;
    }
    injectNames = [...injectNames, value];
  }
  if (injectDynamic) injectNames = undefined;
  let exportedInject;
  const exported = entryText.match(/\bexport\s+const\s+inject(?:\s*:\s*[^=;\n]+)?\s*=\s*\[([^\]]*)\]/u);
  if (exported) {
    const literals = [...exported[1].matchAll(/'([^'\n]*)'|"([^"\n]*)"/gu)].map((m) => m[1] ?? m[2]);
    if (literals.length > 0 || exported[1].trim() === '') exportedInject = literals;
  }
  return { slots, injectNames, exportedInject };
}

/** Render the starter client bundle test for one package id. */
function renderClientTest({ id, entry, entryText }) {
  const literalList = (values) => `[${values.map((value) => JSON.stringify(value)).join(', ')}]`;
  const detected = typeof entryText === 'string' && entryText !== '';
  const primitiveNames = detectClientPrimitives(entryText);
  const registrations = detected ? detectClientRegistrations(entryText) : { slots: [], injectNames: undefined, exportedInject: undefined };
  const canDetectPrimitives = detected && primitiveNames.some((name) => !DEFAULT_PRIMITIVE_NAMES.includes(name) || entryText.includes(PRIMITIVES_SPECIFIER));
  const lines = [
    '/**',
    ' * Starter client bundle test generated by init-ts-plugin --write.',
    ' *',
    ' * This file is emitted only when absent, so edits here survive a rerun.',
    ' * The canonical test script runs test/*.test.ts; a preserved custom',
    ' * scripts.test may not, so keep its glob pointed at this file.',
    ' */',
    "import assert from 'node:assert/strict';",
    "import { test } from 'node:test';",
    "import { applyClient, loadClient } from './client-harness.ts';",
    '',
  ];
  if (canDetectPrimitives) {
    lines.push(
      `// Primitive names detected from ${entry} imports of '${PRIMITIVES_SPECIFIER}'.`,
      '// Extend this list with any primitive the bundle imports beyond these names.',
    );
  } else if (detected) {
    lines.push(
      `// No '${PRIMITIVES_SPECIFIER}' import was detected in ${entry}; these are the harness default names.`,
      `// Extend primitiveNames with the names ${entry} imports from '${PRIMITIVES_SPECIFIER}'.`,
    );
  } else {
    lines.push(
      `// No entry was found at scaffold time (expected ${entry}); these are the harness default names.`,
      `// Extend primitiveNames with the names ${entry} imports from '${PRIMITIVES_SPECIFIER}'.`,
    );
  }
  lines.push(
    `const primitiveNames = ${literalList(primitiveNames)};`,
    '',
    "test('bundle registration, inject list and slot registrations', () => {",
    '  const client = loadClient({ primitiveNames });',
    `  assert.equal(client.registration.id, ${JSON.stringify(id)});`,
  );
  if (registrations.exportedInject !== undefined) {
    lines.push(`  assert.deepEqual(client.module.inject, ${literalList(registrations.exportedInject)});`);
  }
  lines.push('  const applied = applyClient(client.module);');
  if (registrations.injectNames !== undefined) {
    lines.push(`  assert.deepEqual(applied.slotInjectNames, ${literalList(registrations.injectNames)});`);
  } else if (detected) {
    lines.push('  // Slot inject calls could not be fully detected; check applied.slotInjectNames.');
  }
  if (registrations.slots.length > 0) {
    lines.push(`  assert.equal(applied.registrations.length, ${registrations.slots.length});`);
    registrations.slots.forEach((slot, index) => {
      const variable = `slot${index}`;
      lines.push(`  const ${variable} = applied.registrations[${index}];`);
      lines.push(`  assert.ok(${variable}, 'slot ${index} must register');`);
      if (slot.name !== undefined) {
        lines.push(`  assert.equal(${variable}.options.name, ${JSON.stringify(slot.name)});`);
      } else {
        lines.push(`  assert.equal(typeof ${variable}.options.name, 'string');`);
      }
      if (slot.ambiguous) {
        lines.push('  // Ambiguous in the entry: this slot is keyed by id or key; check the capture.');
      }
      if (slot.field !== undefined && slot.value !== undefined) {
        lines.push(`  assert.equal(${variable}.options.${slot.field}, ${JSON.stringify(slot.value)});`);
      } else if (slot.field !== undefined) {
        lines.push(`  assert.equal(typeof ${variable}.options.${slot.field}, 'string');`);
        lines.push(`  assert.ok(${variable}.options.${slot.field} !== '');`);
      } else if (slot.hasFieldToken) {
        lines.push(`  const field${index} = ${variable}.options.id ?? ${variable}.options.key;`);
        lines.push(`  assert.ok(typeof field${index} === 'string' && field${index} !== '');`);
      }
    });
  } else {
    lines.push(
      '  // No slots.register call was detected at scaffold time; assert the captured',
      '  // registrations (name plus id or key) here as the client grows.',
      '  for (const registration of applied.registrations) {',
      "    assert.equal(typeof registration.options.name, 'string');",
      "    assert.ok(registration.options.name !== '');",
      '    const keyOrId = registration.options.id ?? registration.options.key;',
      "    if (keyOrId !== undefined) assert.ok(keyOrId !== '');",
      '  }',
    );
  }
  lines.push('});', '');
  return `${lines.join('\n')}`;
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
