import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/audit-plugin.mjs');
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
  const root = mkdtempSync(path.join(tmpdir(), `audit-package-${name}-`));
  roots.push(root);
  return root;
}

function clientBundle() {
  return `window.__ModuleLoader__.load({
  id: "@test/package-plugin",
  factory(require) {
    return { helpers: { FIELDS: [], dictionaries: { en: {}, pt: {}, es: {}, zh: {} } } };
  },
});
`;
}

function packageFixture() {
  const root = newRoot('dist');
  write(
    root,
    'package.json',
    JSON.stringify(
      {
        name: '@test/package-plugin',
        version: '1.0.0',
        type: 'module',
        main: 'dist/index.js',
        exports: { '.': './dist/index.js', './client': './dist/client.js' },
        files: ['dist'],
      },
      null,
      2,
    ),
  );
  write(root, 'src/index.js', '/** Entry point. */\nexport function apply() {\n  return 1;\n}\n');
  write(root, 'dist/index.js', 'export const value = 1;\n');
  write(root, 'dist/client.js', clientBundle());
  return root;
}

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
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

test('untracked dist is a problem when package.json references dist', () => {
  const root = packageFixture();
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', 'package.json', 'src']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.distFreshness.status, 'dirty');
  const problems = parsed.problems.filter((item) => item.rule === 'dist-freshness');
  assert.deepEqual(problems.map((item) => item.file).sort(), ['dist/client.js', 'dist/index.js']);
  assert.ok(problems.every((item) => /dist file is not tracked by git; commit the build output/u.test(item.message)));
});

test('ignored dist files are reported as untracked problems when the package references dist', () => {
  const root = packageFixture();
  write(root, '.gitignore', 'dist/\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.gitignore', 'package.json', 'src']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.distFreshness.status, 'dirty');
  const problems = parsed.problems.filter((item) => item.rule === 'dist-freshness');
  assert.deepEqual(problems.map((item) => item.file).sort(), ['dist/client.js', 'dist/index.js']);
  assert.ok(problems.every((item) => /not tracked by git/u.test(item.message)));
});

test('untracked dist without a package reference stays a warning skip', () => {
  const root = newRoot('untracked-unreferenced');
  write(
    root,
    'package.json',
    JSON.stringify({ name: '@test/unreferenced', version: '1.0.0', type: 'module', main: 'src/index.js' }, null, 2),
  );
  write(root, 'src/index.js', '/** Entry point. */\nexport function apply() {\n  return 1;\n}\n');
  write(root, 'dist/extra.js', 'export const extra = 1;\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', 'package.json', 'src']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.deepEqual(parsed.problems.filter((item) => item.rule === 'dist-freshness'), []);
  assert.ok(parsed.problems.some((item) => item.rule === 'package-files'));
  assert.equal(parsed.distFreshness.status, 'skipped');
  assert.match(parsed.distFreshness.message, /not tracked by git/u);
  assert.ok(parsed.warnings.some((item) => item.rule === 'dist-freshness' && /not tracked by git/u.test(item.message)));
});

test('staged and deleted dist files are reported as dirty', () => {
  const root = newRoot('staged');
  write(
    root,
    'package.json',
    JSON.stringify(
      {
        name: '@test/staged',
        version: '1.0.0',
        type: 'module',
        main: 'dist/a.js',
        exports: { '.': './dist/a.js' },
        files: ['dist'],
      },
      null,
      2,
    ),
  );
  write(root, 'src/index.js', '/** Entry point. */\nexport function apply() {\n  return 1;\n}\n');
  write(root, 'dist/a.js', 'export const a = 1;\n');
  write(root, 'dist/b.js', 'export const b = 2;\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
  assert.equal(git(root, ['rm', '-q', 'dist/b.js']).status, 0);
  write(root, 'dist/c.js', 'export const c = 3;\n');
  assert.equal(git(root, ['add', 'dist/c.js']).status, 0);
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.distFreshness.status, 'dirty');
  const problems = parsed.problems.filter((item) => item.rule === 'dist-freshness');
  assert.deepEqual(problems.map((item) => item.file).sort(), ['dist/b.js', 'dist/c.js']);
  assert.ok(problems.every((item) => /run the build and commit dist/u.test(item.message)));
});

test('a plugin without dist reports distFreshness absent', () => {
  const root = newRoot('nodist');
  write(
    root,
    'package.json',
    JSON.stringify({ name: '@test/nodist', version: '1.0.0', type: 'module', main: 'src/index.ts', files: ['src'] }, null, 2),
  );
  write(root, 'src/index.ts', '/** Entry point. */\nexport function apply() {\n  return 1;\n}\n');
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).distFreshness, { status: 'absent' });
});

test('clean registry and absent lockfiles pass; invalid JSON and parent-relative paths are reported', () => {
  const root = packageFixture();
  const absent = run(root, ['.', '--json']);
  assert.equal(absent.status, 0, absent.stderr);
  assert.deepEqual(JSON.parse(absent.stdout).problems.filter((item) => item.rule === 'lockfile-links'), []);
  write(
    root,
    'package-lock.json',
    JSON.stringify(
      {
        name: '@test/package-plugin',
        version: '1.0.0',
        lockfileVersion: 3,
        packages: {
          '': { name: '@test/package-plugin', version: '1.0.0' },
          'node_modules/react': {
            version: '19.0.0',
            resolved: 'https://registry.npmjs.org/react/-/react-19.0.0.tgz',
            integrity: 'sha512-test',
          },
        },
      },
      null,
      2,
    ),
  );
  const clean = run(root, ['.', '--json']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.deepEqual(JSON.parse(clean.stdout).problems.filter((item) => item.rule === 'lockfile-links'), []);
  write(root, 'package-lock.json', '{ "name": "broken", ');
  const invalid = run(root, ['.', '--json']);
  assert.equal(invalid.status, 1);
  const invalidProblem = JSON.parse(invalid.stdout).problems.find((item) => item.rule === 'lockfile-links');
  assert.ok(invalidProblem, JSON.stringify(invalid.stdout));
  assert.equal(invalidProblem.file, 'package-lock.json');
  assert.equal(invalidProblem.line, 1);
  assert.match(invalidProblem.message, /invalid JSON/u);
  write(
    root,
    'package-lock.json',
    JSON.stringify(
      {
        name: '@test/package-plugin',
        lockfileVersion: 3,
        packages: { 'node_modules/local': { resolved: '../local-package' } },
      },
      null,
      2,
    ),
  );
  const relative = run(root, ['.', '--json']);
  assert.equal(relative.status, 1);
  const relativeProblem = JSON.parse(relative.stdout).problems.find((item) => item.rule === 'lockfile-links');
  assert.ok(relativeProblem, JSON.stringify(relative.stdout));
  assert.match(relativeProblem.message, /relative to the parent directory/u);
});
