import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import {
  DEFAULT_EXTERNALS,
  parseArgs,
  verifyBundle,
  wrapClient,
} from '../skills/dsh-plugin-standards/scripts/build-client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/build-client.mjs');
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'build-client-'));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) write(root, relative, content);
  return root;
}

function run(cwd, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
}

const ENTRY = [
  "import { useState } from 'react';",
  "import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';",
  '',
  'export function run() {',
  '  const [count] = useState(0);',
  '  return Button({ label: String(count) });',
  '}',
  '',
].join('\n');

test('bundles a TypeScript client and keeps default externals external', () => {
  const root = fixture({ 'src/client/entry.ts': ENTRY });
  const result = run(root, ['--entry', 'src/client/entry.ts', '--out', 'dist/client.js', '--id', '@test/plugin']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /client bundle: dist\/client\.js \(\d+ bytes\)/u);
  const output = readFileSync(path.join(root, 'dist/client.js'), 'utf8');
  assert.match(output, /^window\.__ModuleLoader__\.load\(\{\n  id: "@test\/plugin",\n  factory\(require\) \{/u);
  assert.match(output, /var module = \{ exports: \{\} \};/u);
  assert.match(output, /\(function \(module, exports, require\) \{/u);
  assert.match(output, /return \{ \.\.\.module\.exports \};/u);
  assert.match(output, /require\("react"\)/u);
  assert.match(output, /require\("@deepseek-ai\/dsh-client-ui-primitives\/client"\)/u);
  assert.ok(output.endsWith('});\n'));
  assert.equal(DEFAULT_EXTERNALS[0], 'react');

  let registration;
  const windowStub = {
    __ModuleLoader__: {
      load(definition) {
        registration = definition;
      },
    },
  };
  new Function('window', output)(windowStub);
  assert.equal(registration.id, '@test/plugin');
  const module = registration.factory(() => new Proxy({}, { get: () => () => null }));
  assert.equal(typeof module.run, 'function');
});

test('adds custom --external specifiers to the default list', () => {
  const root = fixture({
    'entry.ts': [
      "import { x } from '@test/extra';",
      "import { useState } from 'react';",
      'export const value = [x, useState];',
      '',
    ].join('\n'),
  });
  const result = run(root, [
    '--entry', 'entry.ts', '--out', 'out/client.js', '--id', '@test/custom', '--external', '@test/extra',
  ]);
  assert.equal(result.status, 0, result.stderr);
  const output = readFileSync(path.join(root, 'out/client.js'), 'utf8');
  assert.match(output, /require\("@test\/extra"\)/u);
  assert.match(output, /require\("react"\)/u);
  assert.match(output, /id: "@test\/custom"/u);
});

test('--check compares bytes, never writes, and exits 1 when stale or missing', () => {
  const root = fixture({ 'entry.ts': ENTRY });
  const build = ['--entry', 'entry.ts', '--out', 'dist/client.js', '--id', '@test/plugin'];
  assert.equal(run(root, build).status, 0);
  const original = readFileSync(path.join(root, 'dist/client.js'), 'utf8');

  const fresh = run(root, [...build, '--check']);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.match(fresh.stdout, /ok: dist\/client\.js is up to date/u);

  write(root, 'entry.ts', `${ENTRY}\nexport const changed = 1;\n`);
  const stale = run(root, [...build, '--check']);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /out of date: dist\/client\.js differs/u);
  assert.equal(readFileSync(path.join(root, 'dist/client.js'), 'utf8'), original);

  const missing = run(root, ['--entry', 'entry.ts', '--out', 'dist/other.js', '--id', '@test/plugin', '--check']);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /out of date: dist\/other\.js is missing/u);
  assert.equal(existsSync(path.join(root, 'dist/other.js')), false);

  assert.equal(run(root, build).status, 0);
  assert.equal(run(root, [...build, '--check']).status, 0);
});

test('verifyBundle rejects a wrong id, a bundled external and folded react', () => {
  const wrapped = wrapClient('module.exports = {};\n', '@test/plugin');
  const clean = {
    wrapped,
    id: '@test/plugin',
    externals: ['react', '@deepseek-ai/dsh-client-ui-primitives/client'],
    metafile: {
      outputs: {
        'out.js': {
          imports: [
            { path: 'react', external: true },
            { path: '@deepseek-ai/dsh-client-ui-primitives/client', external: true },
          ],
        },
      },
      inputs: { 'src/entry.ts': {} },
    },
  };
  assert.deepEqual(verifyBundle(clean), []);

  const wrongId = verifyBundle({ ...clean, id: '@test/other' });
  assert.match(wrongId.join('\n'), /registered id "@test\/plugin" does not match "@test\/other"/u);

  const folded = verifyBundle({
    ...clean,
    metafile: {
      outputs: { 'out.js': { imports: [{ path: 'react/jsx-runtime', external: false }] } },
      inputs: { 'node_modules/react/index.js': {} },
    },
  });
  assert.match(folded.join('\n'), /configured external "react" was bundled as "react\/jsx-runtime"/u);
  assert.match(folded.join('\n'), /configured external "react" was bundled from node_modules\/react\/index\.js/u);
});

test('parseArgs validates usage and resolves paths', () => {
  assert.throws(() => parseArgs(['--entry', 'a.ts', '--out', 'b.js']), /missing --id/u);
  assert.throws(() => parseArgs([]), /missing --entry/u);
  assert.throws(() => parseArgs(['--nope']), /unknown option/u);
  assert.throws(() => parseArgs(['--entry']), /missing value for --entry/u);
  const options = parseArgs([
    '--entry', 'a.ts', '--out', 'b.js', '--id', '@test/x', '--external', '@test/extra', '--external', 'react',
  ]);
  assert.equal(options.id, '@test/x');
  assert.ok(path.isAbsolute(options.entry));
  assert.deepEqual(options.externals, [...DEFAULT_EXTERNALS, '@test/extra']);
});

test('cli usage errors and help use the documented exit codes', () => {
  const root = fixture({});
  assert.equal(run(root, []).status, 2);
  assert.equal(run(root, ['--entry', 'missing.ts', '--out', 'out.js', '--id', '@test/x']).status, 2);
  const missing = run(root, ['--entry', 'missing.ts', '--out', 'out.js', '--id', '@test/x']);
  assert.match(missing.stderr, /entry file not found: missing\.ts/u);
  const help = run(root, ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node build-client\.mjs/u);
  assert.match(help.stdout, /Exit codes: 0/u);
});
