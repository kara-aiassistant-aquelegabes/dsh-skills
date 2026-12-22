import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { auditPlugin } from '../skills/dsh-plugin-standards/scripts/audit/check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/audit-plugin.mjs');
const AGENTS_INDEX = path.join(ROOT, 'skills/coding-standards/scripts/agents-index.mjs');
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `audit-warnings-${name}-`));
  roots.push(root);
  return root;
}

const PACKAGE = JSON.stringify({ name: '@test/audit-warnings', version: '1.0.0', type: 'module' }, null, 2);

function pluginFixture(name, files) {
  const root = newRoot(name);
  write(root, 'package.json', PACKAGE);
  for (const [relative, content] of Object.entries(files)) write(root, relative, content);
  return root;
}

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
}

function warningsFor(parsed, rule) {
  return parsed.warnings.filter((warning) => warning.rule === rule);
}

const DETACHED_SOURCE = [
  'interface ModelInfo { id: string }',
  'interface Llm { listModels: (providerId: string) => Promise<ModelInfo[] | undefined> }',
  '',
  '/** Lists models for a provider. */',
  'export async function listJudgeModels(llm: Llm, provider: { id: string }) {',
  '  const listModels = llm.listModels as (providerId: string) => Promise<ModelInfo[] | undefined>;',
  '  const models = await listModels(provider.id);',
  '  return models;',
  '}',
  '',
].join('\n');

const DETACHED_OPTIONAL_SOURCE = [
  'interface Store {',
  '  listModels?: (id: string) => Promise<void>;',
  '  run: (id: string) => void;',
  '}',
  '',
  '/** Loads through an optional chain. */',
  'export async function load(store: Store, id: string) {',
  '  const fetchModels = store?.listModels as ((providerId: string) => Promise<void>);',
  '  await fetchModels(id);',
  '}',
  '',
  '/** Runs through a Function cast. */',
  'export function start(store: Store, id: string) {',
  '  const run = store.run as Function;',
  '  run(id);',
  '}',
  '',
].join('\n');

const DETACHED_CONTROLS_SOURCE = [
  'interface ModelInfo { id: string }',
  'interface Llm { listModels?: (providerId: string) => Promise<ModelInfo[]> }',
  '',
  '/** Calls the method with its receiver. */',
  'export async function direct(llm: Llm, id: string) {',
  '  return await llm.listModels?.(id);',
  '}',
  '',
  '/** Binds the method explicitly. */',
  'export async function bound(llm: Llm, id: string) {',
  '  const bound = llm.listModels.bind(llm);',
  '  return await bound(id);',
  '}',
  '',
  '/** Wraps the call in an arrow function. */',
  'export async function wrapped(llm: Llm, id: string) {',
  '  const list = (providerId: string) => llm.listModels?.(providerId);',
  '  return await list(id);',
  '}',
  '',
  '/** Calls the cast method through .call. */',
  'export async function called(llm: Llm, id: string) {',
  '  const fetchModels = llm.listModels as (providerId: string) => Promise<ModelInfo[]>;',
  '  return await fetchModels.call(llm, id);',
  '}',
  '',
  '/** Keeps the cast without invoking it. */',
  'export function stored(llm: Llm) {',
  '  const keep = llm.listModels as Function;',
  '  return keep;',
  '}',
  '',
  '/** Keeps the cast in a comment. */',
  '// const commented = llm.listModels as (id: string) => Promise<ModelInfo[]>;',
  '// const models = await commented(id);',
  'export async function commented(llm: Llm, id: string) {',
  '  return await llm.listModels?.(id);',
  '}',
  '',
].join('\n');

test('detached-method-cast warns on a cast method invoked bare', async () => {
  const root = pluginFixture('detached', { 'src/judge/models.ts': DETACHED_SOURCE });
  const text = run(root, ['.']);
  assert.equal(text.status, 0, text.stdout + text.stderr);
  assert.match(text.stdout, /^ok: no problems found \(1 source files\)/mu);
  assert.match(
    text.stderr,
    /^warning: src\/judge\/models\.ts:6: detached-method-cast \(dsh-plugin-standards\) method "llm\.listModels" is cast to a function type and invoked as "listModels\(\.\.\.\)" without its receiver; keep llm\.listModels\(\.\.\.\) or bind\/call explicitly$/mu,
  );

  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.problems, []);
  const warnings = warningsFor(parsed, 'detached-method-cast');
  assert.equal(warnings.length, 1);
  assert.deepEqual(
    { rule: warnings[0].rule, skill: warnings[0].skill, file: warnings[0].file, line: warnings[0].line },
    { rule: 'detached-method-cast', skill: 'dsh-plugin-standards', file: 'src/judge/models.ts', line: 6 },
  );
  assert.match(warnings[0].message, /method "llm\.listModels"/u);
  assert.equal(typeof warnings[0].message, 'string');

  const inProcess = await auditPlugin(root);
  assert.equal(inProcess.ok, true);
  assert.equal(warningsFor(inProcess, 'detached-method-cast').length, 1);
});

test('detached-method-cast handles optional chains, parenthesized casts and Function', async () => {
  const root = pluginFixture('detached-optional', { 'src/store/cache.ts': DETACHED_OPTIONAL_SOURCE });
  const result = await auditPlugin(root);
  assert.equal(result.ok, true);
  const warnings = warningsFor(result, 'detached-method-cast');
  assert.deepEqual(
    warnings.map((warning) => [warning.file, warning.line, warning.message]),
    [
      [
        'src/store/cache.ts',
        8,
        'method "store?.listModels" is cast to a function type and invoked as "fetchModels(...)" without its receiver; keep store?.listModels(...) or bind/call explicitly',
      ],
      [
        'src/store/cache.ts',
        14,
        'method "store.run" is cast to a function type and invoked as "run(...)" without its receiver; keep store.run(...) or bind/call explicitly',
      ],
    ],
  );
});

test('detached-method-cast ignores bound, wrapped, called, uninvoked and commented casts', async () => {
  const root = pluginFixture('detached-controls', { 'src/controls/controls.ts': DETACHED_CONTROLS_SOURCE });
  const result = await auditPlugin(root);
  assert.equal(result.ok, true);
  assert.deepEqual(warningsFor(result, 'detached-method-cast'), []);
});

test('config-duplication warns on duplicated tunable constants across files', async () => {
  const root = pluginFixture('config-dup', {
    'src/exec/limits.ts': 'export const MAX_STREAM_BYTES = 512 * 1024;\n',
    'src/panel/defaults.ts': 'export const DEFAULT_MAX_OUTPUT_BYTES = 524288;\n',
  });
  const text = run(root, ['.']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^ok: no problems found \(2 source files\)/mu);
  assert.match(
    text.stderr,
    /^warning: src\/exec\/limits\.ts:1: config-duplication \(coding-standards\) constant MAX_STREAM_BYTES = 524288 duplicates DEFAULT_MAX_OUTPUT_BYTES at src\/panel\/defaults\.ts:1; move shared limits or defaults to config\.json$/mu,
  );
  assert.match(
    text.stderr,
    /^warning: src\/panel\/defaults\.ts:1: config-duplication \(coding-standards\) constant DEFAULT_MAX_OUTPUT_BYTES = 524288 duplicates MAX_STREAM_BYTES at src\/exec\/limits\.ts:1; move shared limits or defaults to config\.json$/mu,
  );

  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.problems, []);
  const warnings = warningsFor(parsed, 'config-duplication');
  assert.equal(warnings.length, 2);
  assert.deepEqual(
    warnings.map((warning) => [warning.file, warning.line, warning.skill]),
    [
      ['src/exec/limits.ts', 1, 'coding-standards'],
      ['src/panel/defaults.ts', 1, 'coding-standards'],
    ],
  );
  for (const warning of warnings) {
    assert.match(warning.message, /config\.json/u);
    assert.match(warning.message, /at src\/(?:exec\/limits|panel\/defaults)\.ts:1/u);
  }
  const inProcess = await auditPlugin(root);
  assert.equal(inProcess.ok, true);
  assert.equal(warningsFor(inProcess, 'config-duplication').length, 2);
});

test('config-duplication ignores domain constants, messages and trivial values', async () => {
  const root = pluginFixture('config-dup-control', {
    'src/geometry/angles.ts': [
      'export const DEGREES_TO_RADIANS = Math.PI / 180;',
      "export const DEFAULT_ERROR_MESSAGE = 'connection failed';",
      'export const DEFAULT_MAX_RETRIES = 2;',
      '',
    ].join('\n'),
    'src/copy/copies.ts': [
      'export const RADIANS_PER_DEGREE = Math.PI / 180;',
      "export const FALLBACK_ERROR_MESSAGE = 'connection failed';",
      'export const MAX_RETRIES = 2;',
      '',
    ].join('\n'),
  });
  const result = await auditPlugin(root);
  assert.equal(result.ok, true);
  assert.deepEqual(warningsFor(result, 'config-duplication'), []);
});

test('config-duplication scanner unavailable is a warning, not a crash', () => {
  const sandbox = newRoot('missing-scanner');
  const skills = path.join(sandbox, 'skills');
  cpSync(
    path.join(ROOT, 'skills/dsh-plugin-standards/scripts'),
    path.join(skills, 'dsh-plugin-standards/scripts'),
    { recursive: true },
  );
  const plugin = path.join(sandbox, 'plugin');
  write(plugin, 'package.json', PACKAGE);
  write(plugin, 'src/entry.ts', 'export const value = 1;\n');
  const script = path.join(skills, 'dsh-plugin-standards/scripts/audit-plugin.mjs');
  const result = spawnSync(process.execPath, [script, plugin, '--agents-index', AGENTS_INDEX, '--json'], {
    cwd: plugin,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, true);
  const warnings = warningsFor(parsed, 'config-duplication');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].file, '.');
  assert.equal(warnings[0].line, 1);
  assert.match(warnings[0].message, /scanner is unavailable/u);
  assert.match(warnings[0].message, /skipped/u);
});
