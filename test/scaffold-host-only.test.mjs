import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INIT_TS_PLUGIN = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/init-ts-plugin.mjs');
const CHECK_PLUGIN = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-plugin.mjs');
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
  const root = mkdtempSync(path.join(tmpdir(), `scaffold-host-only-${name}-`));
  roots.push(root);
  return root;
}

function run(script, cwd, args) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

function git(root, args) {
  return spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
}

function hostFixture() {
  const root = newRoot('host');
  write(
    root,
    'package.json',
    `${JSON.stringify(
      {
        name: '@test/host-plugin',
        version: '1.0.0',
        type: 'module',
        description: 'Host-only fixture',
        exports: {
          '.': './lib/index.js',
          './client': './lib/client.js',
          './locale/*.json': './locale/*.json',
        },
        files: ['lib', 'README.md'],
        dsh: {
          client: { platform: 'web', immediately: true },
          bundle: { patch: './cordis.patch.yml' },
        },
        scripts: { lint: 'echo lint', build: 'old-build', test: 'node --test test/*.test.mjs' },
        devDependencies: { 'left-pad': '1.3.0' },
      },
      null,
      2,
    )}\n`,
  );
  return root;
}

test('write --host-only emits Host-only files and package fields without client files', () => {
  const root = hostFixture();
  const result = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--host-only', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
  assert.deepEqual(
    [...payload.written].sort(),
    [
      '.github/workflows/test.yml',
      'package.json',
      'tsconfig.base.json',
      'tsconfig.build.json',
      'tsconfig.test.json',
    ].sort(),
  );

  for (const relative of ['tsconfig.base.json', 'tsconfig.build.json', 'tsconfig.test.json', '.github/workflows/test.yml']) {
    assert.ok(existsSync(path.join(root, relative)), `${relative} must exist`);
  }
  for (const relative of [
    'tsconfig.client.json',
    'scripts/build-client.mjs',
    'test/client-harness.ts',
    'test/client.test.ts',
  ]) {
    assert.equal(existsSync(path.join(root, relative)), false, `${relative} must not exist`);
  }

  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.main, 'dist/index.js');
  assert.equal(pkg.types, 'dist/index.d.ts');
  assert.deepEqual(pkg.exports['.'], { types: './dist/index.d.ts', default: './dist/index.js' });
  assert.equal(Object.hasOwn(pkg.exports, './client'), false);
  assert.equal(pkg.exports['./package.json'], './package.json');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.deepEqual(pkg.files, ['dist', 'README.md']);
  assert.equal(pkg.dsh.client, undefined);
  assert.deepEqual(pkg.dsh, { bundle: { patch: './cordis.patch.yml' } });
  assert.deepEqual(pkg.engines, { node: '>=24', dsh: '>=0.3.0-rc.1' });
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json');
  assert.equal(pkg.scripts.typecheck, 'tsc -p tsconfig.test.json --noEmit');
  assert.equal(pkg.scripts.pretest, 'npm run build');
  assert.equal(pkg.scripts.test, 'npm run typecheck && node --test test/*.test.ts');
  assert.equal(pkg.scripts.lint, 'echo lint');
  assert.equal(pkg.devDependencies['@types/node'], '24.9.2');
  assert.equal(pkg.devDependencies.typescript, '5.9.3');
  assert.equal(pkg.devDependencies['@types/react'], undefined);
  assert.equal(pkg.devDependencies.esbuild, undefined);
  assert.equal(pkg.devDependencies['left-pad'], '1.3.0');

  const text = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--host-only']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /scaffold: wrote 5 files for @test\/host-plugin \(host-only\)/u);
});

test('check --host-only passes and check without the flag auto-detects a Host-only plugin', () => {
  const root = hostFixture();
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--host-only']).status, 0);
  const explicit = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--host-only']);
  assert.equal(explicit.status, 0, explicit.stdout + explicit.stderr);
  assert.match(explicit.stdout, /ok: scaffold is up to date/u);
  const explicitJson = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--host-only', '--json']);
  assert.equal(explicitJson.status, 0, explicitJson.stderr);
  assert.deepEqual(JSON.parse(explicitJson.stdout), { ok: true, problems: [] });

  const auto = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--json']);
  assert.equal(auto.status, 0, auto.stdout + auto.stderr);
  assert.deepEqual(JSON.parse(auto.stdout), { ok: true, problems: [] });
});

test('host-only write keeps existing client files on disk and check reports leftover client declarations', () => {
  const root = hostFixture();
  write(root, 'tsconfig.client.json', '{}\n');
  write(root, 'test/client-harness.ts', '// local harness edit\n');
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--host-only']).status, 0);
  assert.equal(existsSync(path.join(root, 'tsconfig.client.json')), true);
  assert.equal(
    readFileSync(path.join(root, 'test/client-harness.ts'), 'utf8'),
    '// local harness edit\n',
  );

  const packagePath = path.join(root, 'package.json');
  const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  pkg.exports['./client'] = './dist/client.js';
  pkg.dsh = { client: { platform: 'web', immediately: true } };
  writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  const result = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--host-only', '--json']);
  assert.equal(result.status, 1);
  const problems = JSON.parse(result.stdout).problems;
  assert.deepEqual(problems.map((problem) => problem.rule).sort(), ['package-client', 'package-exports']);
  assert.ok(
    problems.some(
      (problem) => problem.rule === 'package-exports'
        && /host-only package must not declare exports\["\.\/client"\]; run init-ts-plugin --host-only --write/u.test(problem.message),
    ),
    JSON.stringify(problems),
  );
  assert.ok(
    problems.some(
      (problem) => problem.rule === 'package-client'
        && /host-only package must not declare dsh\.client; run init-ts-plugin --host-only --write/u.test(problem.message),
    ),
    JSON.stringify(problems),
  );
});

test('client mode still emits client files and passes the client check', () => {
  const root = newRoot('client');
  write(
    root,
    'package.json',
    `${JSON.stringify(
      {
        name: '@test/client-plugin',
        version: '1.0.0',
        type: 'module',
        dsh: { client: { platform: 'web', immediately: true } },
        exports: { '.': './dist/index.js', './client': './dist/client.js' },
      },
      null,
      2,
    )}\n`,
  );
  write(
    root,
    'src/client/entry.ts',
    "import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n"
      + '/** Uses the native atom. */\nexport function atom() {\n  return Switch;\n}\n',
  );
  const written = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--json']);
  assert.equal(written.status, 0, written.stderr);
  const payload = JSON.parse(written.stdout);
  for (const relative of [
    'tsconfig.client.json',
    'scripts/build-client.mjs',
    'test/client-harness.ts',
    'test/client.test.ts',
    'package.json',
  ]) {
    assert.ok(payload.written.includes(relative), `${relative} must be written`);
  }
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.exports['./client'], './dist/client.js');
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json && node scripts/build-client.mjs');
  assert.equal(pkg.scripts.typecheck, 'tsc -p tsconfig.client.json --noEmit && tsc -p tsconfig.test.json --noEmit');
  assert.equal(pkg.devDependencies['@types/react'], '19.3.4');
  assert.equal(pkg.devDependencies.esbuild, '0.28.2');
  const check = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--json']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.deepEqual(JSON.parse(check.stdout), { ok: true, problems: [] });
});

test('a Host-only plugin passes check-plugin with audit and scaffold passed and client checks skipped', () => {
  const root = newRoot('suite');
  write(
    root,
    'package.json',
    `${JSON.stringify(
      { name: '@test/host-only-plugin', version: '1.0.0', type: 'module', description: 'fixture' },
      null,
      2,
    )}\n`,
  );
  const scaffold = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--host-only']);
  assert.equal(scaffold.status, 0, scaffold.stdout + scaffold.stderr);
  write(root, 'src/index.ts', '/** Entry point. */\nexport function apply(): number {\n  return 1;\n}\n');
  write(root, 'dist/index.js', 'export const apply = () => 1;\n');
  write(root, 'dist/index.d.ts', 'export declare function apply(): number;\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);

  const text = run(CHECK_PLUGIN, root, ['.']);
  assert.equal(text.status, 0, text.stdout + text.stderr);
  assert.match(text.stdout, /^audit: ok \(1 source files\); dist freshness verified$/mu);
  assert.match(text.stdout, /^form-schema: skipped \(package declares no browser client and no client bundle exists\)$/mu);
  assert.match(text.stdout, /^client-bundle: skipped \(no client entry or bundle\)$/mu);
  assert.match(text.stdout, /^scaffold: ok$/mu);
  assert.match(text.stdout, /^ok: no problems found \(4 checks: 2 passed, 2 skipped\)$/mu);

  const json = run(CHECK_PLUGIN, root, ['.', '--json']);
  assert.equal(json.status, 0, json.stdout + json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.checks.map((check) => [check.name, check.required, check.status]),
    [
      ['audit', true, 'passed'],
      ['form-schema', false, 'skipped'],
      ['client-bundle', false, 'skipped'],
      ['scaffold', true, 'passed'],
    ],
  );
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.checks[0].distFreshness.status, 'verified');
  assert.deepEqual(parsed.summary, { checks: 4, passed: 2, failed: 0, skipped: 2, problems: 0, warnings: 0 });
});
