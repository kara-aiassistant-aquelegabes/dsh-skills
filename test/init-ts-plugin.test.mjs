import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/init-ts-plugin.mjs');
const HARNESS_ASSET = path.join(ROOT, 'skills/dsh-plugin-standards/assets/client-test-harness.ts');
const scaffoldModule = await import(pathToFileURL(SCRIPT).href);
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
  const root = mkdtempSync(path.join(tmpdir(), `init-ts-plugin-${name}-`));
  roots.push(root);
  return root;
}

function basePackage() {
  return {
    name: '@test/plugin',
    version: '1.2.3',
    description: 'Fixture plugin',
    type: 'module',
    main: 'lib/index.js',
    types: 'lib/index.d.ts',
    exports: { '.': './lib/index.js', './locale/*.json': './locale/*.json' },
    files: ['README.md'],
    engines: { node: '>=20', npm: '>=10' },
    scripts: {
      lint: 'echo lint',
      build: 'old-build',
      test: 'npm run typecheck && node --test test/unit.test.mjs',
    },
    peerDependencies: { '@deepseek-ai/dsh-tools': '*' },
    devDependencies: { '@deepseek-ai/dsh-tools': '0.3.0-rc.1', 'left-pad': '1.3.0', typescript: '^5.9.3' },
  };
}

function fixture(pkg = basePackage()) {
  const root = newRoot('case');
  write(root, 'package.json', `${JSON.stringify(pkg, null, 2)}\n`);
  return root;
}

function run(pluginDir, args) {
  return spawnSync(process.execPath, [SCRIPT, pluginDir, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

function editPackage(root, mutate) {
  const file = path.join(root, 'package.json');
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  mutate(pkg);
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

function problemsOf(result) {
  assert.equal(result.status, 1, result.stderr);
  return JSON.parse(result.stdout).problems;
}

test('write creates canonical files and merges package.json fields', () => {
  const root = fixture();
  const result = run(root, ['--write']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /scaffold: wrote 9 files for @test\/plugin/u);

  const base = JSON.parse(readFileSync(path.join(root, 'tsconfig.base.json'), 'utf8'));
  assert.equal(base.compilerOptions.strict, true);
  assert.equal(base.compilerOptions.noUncheckedIndexedAccess, true);
  assert.equal(base.compilerOptions.skipLibCheck, true);
  const build = JSON.parse(readFileSync(path.join(root, 'tsconfig.build.json'), 'utf8'));
  assert.equal(build.compilerOptions.outDir, 'dist');
  assert.deepEqual(build.exclude, ['src/client/**']);
  const client = JSON.parse(readFileSync(path.join(root, 'tsconfig.client.json'), 'utf8'));
  assert.equal(client.compilerOptions.noEmit, true);
  assert.deepEqual(client.include, ['src/client/**/*.ts']);
  const tests = JSON.parse(readFileSync(path.join(root, 'tsconfig.test.json'), 'utf8'));
  assert.deepEqual(tests.include, ['test/**/*.ts']);

  const workflow = readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  assert.match(workflow, /node-version: 24/u);
  assert.match(workflow, /grep -nE '"link": \*true\|/u);
  assert.match(workflow, /run: npm ci/u);
  assert.match(workflow, /run: npm test/u);
  assert.match(workflow, /git diff --exit-code -- dist/u);
  assert.match(workflow, /git status --porcelain -- dist/u);

  const script = readFileSync(path.join(root, 'scripts/build-client.mjs'), 'utf8');
  assert.match(
    script,
    /const EMBEDDED_DEFAULTS = \{\n  entry: "src\/client\/entry\.ts",\n  out: "dist\/client\.js",\n  id: "@test\/plugin",\n\};/u,
  );

  const raw = readFileSync(path.join(root, 'package.json'), 'utf8');
  assert.ok(raw.endsWith('\n'));
  const pkg = JSON.parse(raw);
  assert.equal(pkg.main, 'dist/index.js');
  assert.equal(pkg.types, 'dist/index.d.ts');
  assert.deepEqual(pkg.exports['.'], { types: './dist/index.d.ts', default: './dist/index.js' });
  assert.equal(pkg.exports['./client'], './dist/client.js');
  assert.equal(pkg.exports['./package.json'], './package.json');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.deepEqual(pkg.files, ['dist', 'README.md']);
  assert.deepEqual(pkg.engines, { node: '>=24', npm: '>=10', dsh: '>=0.3.0-rc.1' });
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json && node scripts/build-client.mjs');
  assert.equal(pkg.scripts.typecheck, 'tsc -p tsconfig.client.json --noEmit && tsc -p tsconfig.test.json --noEmit');
  assert.equal(pkg.scripts.pretest, 'npm run build');
  assert.equal(pkg.scripts.test, 'npm run typecheck && node --test test/unit.test.mjs');
  assert.equal(pkg.scripts.lint, 'echo lint');
  assert.equal(pkg.devDependencies['@types/node'], '24.9.2');
  assert.equal(pkg.devDependencies['@types/react'], '19.3.4');
  assert.equal(pkg.devDependencies.esbuild, '0.28.2');
  assert.equal(pkg.devDependencies.typescript, '5.9.3');
  assert.equal(pkg.devDependencies['@deepseek-ai/dsh-tools'], '0.3.0-rc.1');
  assert.equal(pkg.devDependencies['left-pad'], '1.3.0');
  assert.equal(pkg.version, '1.2.3');
  assert.equal(pkg.description, 'Fixture plugin');
  assert.deepEqual(pkg.peerDependencies, { '@deepseek-ai/dsh-tools': '*' });
});

test('write is idempotent and --check passes in text and JSON modes', () => {
  const root = fixture();
  assert.equal(run(root, ['--write']).status, 0);
  const files = [
    'tsconfig.base.json', 'tsconfig.build.json', 'tsconfig.client.json', 'tsconfig.test.json',
    '.github/workflows/test.yml', 'scripts/build-client.mjs',
    'test/client-harness.ts', 'test/client.test.ts', 'package.json',
  ];
  const before = new Map(files.map((file) => [file, readFileSync(path.join(root, file), 'utf8')]));
  const second = run(root, ['--write']);
  assert.equal(second.status, 0, second.stderr);
  for (const file of files) assert.equal(readFileSync(path.join(root, file), 'utf8'), before.get(file), file);

  const check = run(root, ['--check']);
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /ok: scaffold is up to date/u);
  const json = run(root, ['--check', '--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { ok: true, problems: [] });
});

test('check reports wrong main/types, missing pretest and unpinned test scripts', () => {
  const root = fixture();
  assert.equal(run(root, ['--write']).status, 0);
  editPackage(root, (pkg) => {
    pkg.main = 'lib/index.js';
    pkg.types = 'lib/index.d.ts';
    delete pkg.scripts.pretest;
    pkg.scripts.test = 'node test/unit.test.mjs';
  });
  const result = run(root, ['--check', '--json']);
  const problems = problemsOf(result);
  const rules = problems.map((problem) => problem.rule);
  assert.ok(rules.includes('package-main'));
  assert.ok(rules.includes('package-types'));
  assert.equal(rules.filter((rule) => rule === 'package-scripts').length, 2);
  for (const problem of problems) assert.deepEqual(Object.keys(problem), ['rule', 'file', 'message']);
  assert.equal(problems.find((problem) => problem.rule === 'package-main').file, 'package.json');
  assert.match(problems.find((problem) => problem.rule === 'package-main').message, /dist\/index\.js/u);
  const text = run(root, ['--check']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /package\.json: package-main main must be "dist\/index\.js"/u);
});

test('check reports a missing tsconfig file', () => {
  const root = fixture();
  assert.equal(run(root, ['--write']).status, 0);
  rmSync(path.join(root, 'tsconfig.test.json'));
  const problems = problemsOf(run(root, ['--check', '--json']));
  assert.ok(problems.some(
    (problem) => problem.rule === 'file-missing' && problem.file === 'tsconfig.test.json',
  ));
});

test('check reports modified workflow and vendored build script', () => {
  const root = fixture();
  assert.equal(run(root, ['--write']).status, 0);
  const workflow = path.join(root, '.github/workflows/test.yml');
  writeFileSync(workflow, `${readFileSync(workflow, 'utf8')}# local edit\n`, 'utf8');
  const script = path.join(root, 'scripts/build-client.mjs');
  writeFileSync(script, `${readFileSync(script, 'utf8')}// local edit\n`, 'utf8');
  const problems = problemsOf(run(root, ['--check', '--json']));
  const stale = problems.filter((problem) => problem.rule === 'file-stale').map((problem) => problem.file);
  assert.deepEqual(stale.sort(), ['.github/workflows/test.yml', 'scripts/build-client.mjs']);
});

test('check reports unpinned dev dependencies and write does not invent DSH pins', () => {
  const root = fixture();
  assert.equal(run(root, ['--write']).status, 0);
  editPackage(root, (pkg) => {
    pkg.devDependencies.typescript = '^5.9.3';
    pkg.devDependencies['@deepseek-ai/dsh-tools'] = 'latest';
  });
  const problems = problemsOf(run(root, ['--check', '--json']));
  const pins = problems.filter((problem) => problem.rule === 'package-pins');
  assert.ok(pins.some((problem) => problem.message.includes('"typescript"')));
  assert.ok(pins.some((problem) => problem.message.includes('@deepseek-ai/dsh-tools')));
  assert.equal(run(root, ['--write']).status, 0);
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.devDependencies.typescript, '5.9.3');
  assert.equal(pkg.devDependencies['@deepseek-ai/dsh-tools'], 'latest');
  const still = problemsOf(run(root, ['--check', '--json']));
  assert.ok(still.some(
    (problem) => problem.rule === 'package-pins' && problem.message.includes('@deepseek-ai/dsh-tools'),
  ));
});

test('write scaffolds a new directory with --package and embeds custom entry and out paths', () => {
  const parent = newRoot('new-dir');
  const fresh = path.join(parent, 'brand-new');
  const created = run(fresh, ['--write', '--package', '@test/new']);
  assert.equal(created.status, 0, created.stderr);
  const pkg = JSON.parse(readFileSync(path.join(fresh, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@test/new');
  assert.equal(pkg.scripts.test, 'npm run typecheck && node --test test/*.test.ts');
  assert.equal(run(fresh, ['--check']).status, 0);

  const custom = fixture({ ...basePackage(), name: '@test/custom' });
  const written = run(custom, ['--write', '--entry', 'client/main.ts', '--out', 'build/client.js']);
  assert.equal(written.status, 0, written.stderr);
  const script = readFileSync(path.join(custom, 'scripts/build-client.mjs'), 'utf8');
  assert.match(script, /entry: "client\/main\.ts"/u);
  assert.match(script, /out: "build\/client\.js"/u);
  assert.equal(run(custom, ['--check']).status, 1);
  assert.equal(run(custom, ['--check', '--entry', 'client/main.ts', '--out', 'build/client.js']).status, 0);
});

test('usage and environment errors use exit code 2 and --help prints usage', () => {
  const root = fixture();
  assert.equal(run(root, []).status, 2);
  assert.equal(run(root, ['--write', '--check']).status, 2);
  const missing = spawnSync(process.execPath, [SCRIPT, '--write'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /missing <plugin-dir>/u);
  const noId = newRoot('no-id');
  const noPackage = run(noId, ['--write']);
  assert.equal(noPackage.status, 2);
  assert.match(noPackage.stderr, /cannot derive package id/u);
  const notDirectory = run(path.join(root, 'package.json'), ['--check']);
  assert.equal(notDirectory.status, 2);
  const help = run(root, ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node init-ts-plugin\.mjs/u);
  assert.match(help.stdout, /Exit codes: 0 clean/u);
});

test('write prunes stale files entries and names them in text and JSON output', () => {
  const pkg = basePackage();
  pkg.files = ['lib', 'client.js', 'README.md', 'assets'];
  const root = fixture(pkg);
  const result = run(root, ['--write', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.deepEqual(payload.pruned.map((entry) => entry.entry), ['lib', 'client.js']);
  for (const entry of payload.pruned) {
    assert.equal(entry.field, 'files');
    assert.equal(entry.action, 'pruned');
    assert.ok(entry.reason.length > 0);
  }
  // The preserved valid test script (with a .mjs test) stays unmentioned.
  assert.deepEqual(payload.warnings, []);
  assert.deepEqual(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).files, [
    'dist', 'README.md', 'assets',
  ]);

  const textRoot = fixture({ ...basePackage(), files: ['lib', 'client.js', 'README.md', 'assets'] });
  const text = run(textRoot, ['--write']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /pruned package\.json files entry "lib"/u);
  assert.match(text.stdout, /pruned package\.json files entry "client\.js"/u);
  // Unknown entries stay untouched and unmentioned.
  assert.doesNotMatch(text.stdout, /assets|README|scripts\.test/u);
});

test('write warns about missing script targets and .test.mjs globs but preserves those scripts', () => {
  const pkg = basePackage();
  pkg.scripts.check = 'node scripts/check.mjs';
  pkg.scripts['test:coverage'] = 'node --test test/*.test.mjs';
  const root = fixture(pkg);
  const result = run(root, ['--write', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  const warned = payload.warnings.map((entry) => [entry.field, entry.entry, entry.action]);
  assert.deepEqual(warned, [
    ['scripts.check', 'scripts/check.mjs', 'warned'],
    ['scripts.test:coverage', 'test/*.test.mjs', 'warned'],
  ]);
  const written = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(written.scripts.check, 'node scripts/check.mjs');
  assert.equal(written.scripts['test:coverage'], 'node --test test/*.test.mjs');
  // Valid scripts.test contract is preserved and never warned about.
  assert.equal(written.scripts.test, 'npm run typecheck && node --test test/unit.test.mjs');
  assert.ok(!payload.warnings.some((entry) => entry.field === 'scripts.test'));

  const text = run(fixture(pkg), ['--write']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /warning package\.json scripts\.check "scripts\/check\.mjs"/u);
  assert.match(text.stdout, /warning package\.json scripts\.test:coverage "test\/\*\.test\.mjs"/u);

  // When the referenced file exists, the missing-target warning disappears.
  const present = fixture(pkg);
  write(present, 'scripts/check.mjs', '// fixture target\n');
  const presentResult = run(present, ['--write', '--json']);
  assert.equal(presentResult.status, 0, presentResult.stderr);
  const presentPayload = JSON.parse(presentResult.stdout);
  assert.ok(!presentPayload.warnings.some((entry) => entry.entry === 'scripts/check.mjs'));
  assert.ok(presentPayload.warnings.some((entry) => entry.entry === 'test/*.test.mjs'));
});

test('second write prunes nothing and leaves package.json byte-identical', () => {
  const pkg = basePackage();
  pkg.files = ['lib', 'client.js', 'README.md'];
  pkg.scripts.check = 'node scripts/check.mjs';
  const root = fixture(pkg);
  assert.equal(run(root, ['--write']).status, 0);
  const before = readFileSync(path.join(root, 'package.json'), 'utf8');
  const second = run(root, ['--write', '--json']);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout).pruned, []);
  assert.equal(readFileSync(path.join(root, 'package.json'), 'utf8'), before);
});

test('check fails on a hand-dirtied package.json with known stale entries', () => {
  const root = fixture();
  assert.equal(run(root, ['--write']).status, 0);
  editPackage(root, (pkg) => {
    pkg.files.push('lib', 'client.js', 'assets');
    pkg.scripts.check = 'node scripts/check.mjs';
    pkg.scripts['test:coverage'] = 'node --test test/*.test.mjs';
  });
  const problems = problemsOf(run(root, ['--check', '--json']));
  const files = problems.filter((problem) => problem.rule === 'package-files');
  assert.ok(files.some((problem) => problem.message.includes('"lib"')), JSON.stringify(files));
  assert.ok(files.some((problem) => problem.message.includes('"client.js"')), JSON.stringify(files));
  const scripts = problems.filter((problem) => problem.rule === 'package-scripts');
  assert.ok(scripts.some((problem) => problem.message.includes('scripts.check')), JSON.stringify(scripts));
  assert.ok(scripts.some((problem) => problem.message.includes('scripts.test:coverage')), JSON.stringify(scripts));
  // Unknown files entries are not flagged as stale by the scaffold check.
  assert.ok(!problems.some((problem) => problem.message.includes('"assets"')));
});

test('generated build script builds with no flags and checks a tiny entry', () => {
  const root = fixture();
  write(root, 'src/client/entry.ts', [
    "import { useState } from 'react';",
    '',
    'export function apply(ctx: { effect: (callback: () => void) => void }): void {',
    '  ctx.effect(() => {});',
    '}',
    '',
    'export function helpers(): string {',
    '  return typeof useState;',
    '}',
    '',
  ].join('\n'));
  assert.equal(run(root, ['--write']).status, 0);
  const script = path.join(root, 'scripts/build-client.mjs');
  const env = { ...process.env, DSH_SKILLS_ROOT: ROOT };
  const build = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8', env });
  assert.equal(build.status, 0, build.stderr);
  assert.match(build.stdout, /client bundle: dist\/client\.js \(\d+ bytes\)/u);
  const bundle = readFileSync(path.join(root, 'dist/client.js'), 'utf8');
  assert.match(bundle, /id: "@test\/plugin"/u);
  assert.match(bundle, /require\("react"\)/u);
  assert.equal(existsSync(path.join(root, 'dist/client.js')), true);
  const check = spawnSync(process.execPath, [script, '--check'], { cwd: root, encoding: 'utf8', env });
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /ok: dist\/client\.js is up to date/u);
});

test('detectClientPrimitives reads multiline and aliased imports, else falls back to defaults', () => {
  const entry = [
    'import {',
    '  Tooltip,',
    '  IconSettingsOutlineRegular,',
    "} from '@deepseek-ai/dsh-client-ui-primitives/client';",
    "import { Switch as Toggle } from '@deepseek-ai/dsh-client-ui-primitives/client';",
    "import { Menu } from 'somewhere-else';",
    '',
  ].join('\n');
  assert.deepEqual(scaffoldModule.detectClientPrimitives(entry), [
    'Tooltip', 'IconSettingsOutlineRegular', 'Switch',
  ]);
  const defaults = ['SegmentedTabs', 'Menu', 'Switch', 'Checkbox', 'Input', 'Button'];
  assert.deepEqual(scaffoldModule.detectClientPrimitives(undefined), defaults);
  assert.deepEqual(scaffoldModule.detectClientPrimitives("import { useState } from 'react';\n"), defaults);
});

test('write emits the client test pair with detected primitives and slot fields, only when absent', () => {
  const root = fixture();
  write(root, 'src/client/entry.ts', [
    'import {',
    '  Tooltip,',
    '  IconSettingsOutlineRegular,',
    "} from '@deepseek-ai/dsh-client-ui-primitives/client';",
    "export const inject = ['sidebar.panellist', 'main'];",
    "const PANEL_ID = '@test/plugin#panel';",
    'export function apply(ctx: { slots: unknown }): void {',
    "  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(",
    "    { name: 'sidebar.panellist', id: PANEL_ID, locale: 'test' }, () => null));",
    "  ctx.slots.inject('main', () => ctx.slots.register(",
    "    { name: 'main', key: '@test/plugin#panel', locale: 'test' }, () => null));",
    '}',
    '',
  ].join('\n'));
  const result = run(root, ['--write', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const written = JSON.parse(result.stdout).written;
  assert.ok(written.includes('test/client-harness.ts'));
  assert.ok(written.includes('test/client.test.ts'));
  assert.equal(
    readFileSync(path.join(root, 'test/client-harness.ts'), 'utf8'),
    readFileSync(HARNESS_ASSET, 'utf8'),
  );
  const starter = readFileSync(path.join(root, 'test/client.test.ts'), 'utf8');
  assert.match(starter, /const primitiveNames = \["Tooltip", "IconSettingsOutlineRegular"\];/u);
  assert.match(starter, /assert\.equal\(client\.registration\.id, "@test\/plugin"\);/u);
  assert.match(starter, /assert\.deepEqual\(client\.module\.inject, \["sidebar\.panellist", "main"\]\);/u);
  assert.match(starter, /assert\.deepEqual\(applied\.slotInjectNames, \["sidebar\.panellist", "main"\]\);/u);
  assert.match(starter, /assert\.equal\(slot0\.options\.id, "@test\/plugin#panel"\);/u);
  assert.match(starter, /assert\.equal\(slot1\.options\.key, "@test\/plugin#panel"\);/u);
  assert.match(starter, /assert\.equal\(applied\.registrations\.length, 2\);/u);

  writeFileSync(path.join(root, 'test/client.test.ts'), `${starter}// local edit\n`, 'utf8');
  const second = run(root, ['--write', '--json']);
  assert.equal(second.status, 0, second.stderr);
  const secondWritten = JSON.parse(second.stdout).written;
  assert.ok(!secondWritten.includes('test/client.test.ts'));
  assert.ok(!secondWritten.includes('test/client-harness.ts'));
  assert.match(readFileSync(path.join(root, 'test/client.test.ts'), 'utf8'), /local edit/u);
  assert.equal(run(root, ['--check']).status, 0);
});

test('write without an entry emits the pair with harness defaults and an extension comment', () => {
  const root = fixture();
  assert.equal(run(root, ['--write']).status, 0);
  const starter = readFileSync(path.join(root, 'test/client.test.ts'), 'utf8');
  assert.match(
    starter,
    /const primitiveNames = \["SegmentedTabs", "Menu", "Switch", "Checkbox", "Input", "Button"\];/u,
  );
  assert.match(starter, /Extend primitiveNames/u);
  assert.match(starter, /No entry was found at scaffold time/u);
  // --check is existence-only for the pair: edits pass, a missing file fails.
  writeFileSync(path.join(root, 'test/client.test.ts'), `${starter}// local edit\n`, 'utf8');
  assert.equal(run(root, ['--check']).status, 0);
  rmSync(path.join(root, 'test/client.test.ts'));
  const problems = problemsOf(run(root, ['--check', '--json']));
  assert.ok(problems.some(
    (problem) => problem.rule === 'file-missing' && problem.file === 'test/client.test.ts',
  ));
});
