import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK_PLUGIN = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-plugin.mjs');
const INIT_TS_PLUGIN = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/init-ts-plugin.mjs');
const BUILD_CLIENT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/build-client.mjs');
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

function run(script, cwd, args) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

test('a fully scaffolded TypeScript client plugin passes all four checks', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'check-plugin-scaffold-'));
  roots.push(root);
  write(
    root,
    'package.json',
    JSON.stringify({ name: '@test/ts-plugin', version: '1.0.0', type: 'module', description: 'fixture' }, null, 2),
  );
  const scaffold = run(INIT_TS_PLUGIN, root, [root, '--write']);
  assert.equal(scaffold.status, 0, scaffold.stdout + scaffold.stderr);
  write(root, 'src/index.ts', '/** Entry point. */\nexport function apply(): number {\n  return 1;\n}\n');
  write(
    root,
    'src/client/entry.ts',
    "import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Field metadata. */\nexport const FIELDS: unknown[] = [];\n' +
      'export const dictionaries = { en: {}, pt: {}, es: {}, zh: {} };\n\n' +
      '/** Minimal client context the bundle test harness applies. */\n' +
      'export function apply(ctx: { effect: (callback: () => void) => void }): void {\n' +
      '  ctx.effect(() => {});\n' +
      '}\n\n' +
      '/** Uses the native atom. */\nexport function atom() {\n  return Switch;\n}\n',
  );
  write(root, 'dist/config.js', 'export const Config = {"type":"object","meta":{"default":{}},"dict":{}};\n');
  write(root, 'dist/index.js', 'export const apply = () => 1;\n');
  write(root, 'dist/index.d.ts', 'export declare function apply(): number;\n');
  const built = spawnSync(
    process.execPath,
    [BUILD_CLIENT, '--entry', 'src/client/entry.ts', '--out', 'dist/client.js', '--id', '@test/ts-plugin'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(built.status, 0, built.stderr);
  // The starter emitted at scaffold time (before the entry existed, so with
  // harness defaults) runs end to end against the built bundle.
  const starterRun = spawnSync(process.execPath, ['--test', 'test/client.test.ts'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(starterRun.status, 0, starterRun.stdout + starterRun.stderr);
  const indexed = run(AGENTS_INDEX, root, ['--write', '--recursive', root]);
  assert.equal(indexed.status, 0, indexed.stdout + indexed.stderr);
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);

  const json = run(CHECK_PLUGIN, root, ['.', '--json']);
  assert.equal(json.status, 0, json.stdout + json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true, JSON.stringify(parsed));
  assert.deepEqual(
    parsed.checks.map((check) => [check.name, check.required, check.status]),
    [
      ['audit', true, 'passed'],
      ['form-schema', true, 'passed'],
      ['client-bundle', true, 'passed'],
      ['scaffold', true, 'passed'],
    ],
  );
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.summary.failed, 0);
  assert.equal(parsed.summary.skipped, 0);

  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  delete pkg.scripts.pretest;
  write(root, 'package.json', `${JSON.stringify(pkg, null, 2)}\n`);
  const broken = run(CHECK_PLUGIN, root, ['.', '--json']);
  assert.equal(broken.status, 1);
  const parsedBroken = JSON.parse(broken.stdout);
  const scaffoldCheck = parsedBroken.checks.find((check) => check.name === 'scaffold');
  assert.equal(scaffoldCheck.status, 'failed');
  assert.ok(
    scaffoldCheck.problems.some((problem) => problem.rule === 'package-scripts' && /pretest/u.test(problem.message)),
    JSON.stringify(scaffoldCheck),
  );
});
