import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function scratch() {
  const root = mkdtempSync(path.join(tmpdir(), 'symlink-entrypoint-'));
  roots.push(root);
  return root;
}

function run(script, args, cwd = ROOT) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

function linkedSkills() {
  const root = scratch();
  const link = path.join(root, 'skills');
  symlinkSync(path.join(ROOT, 'skills'), link, 'dir');
  return { root, link };
}

function cleanPlugin(root) {
  const plugin = path.join(root, 'plugin');
  mkdirSync(plugin, { recursive: true });
  writeFileSync(path.join(plugin, 'package.json'), '{"name":"@test/symlink","version":"1.0.0"}\n');
  return plugin;
}

test('audit-plugin runs through a symlinked directory and reports the real result', () => {
  const { root, link } = linkedSkills();
  const script = path.join(link, 'dsh-plugin-standards/scripts/audit-plugin.mjs');
  const help = run(script, ['--help']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /Usage: node audit-plugin\.mjs/u);

  const clean = run(script, ['--json', cleanPlugin(root)], root);
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(JSON.parse(clean.stdout).ok, true);

  const broken = path.join(root, 'broken');
  mkdirSync(broken, { recursive: true });
  const failed = run(script, ['--json', broken], root);
  assert.equal(failed.status, 1, failed.stderr);
  const parsed = JSON.parse(failed.stdout);
  assert.equal(parsed.ok, false);
  assert.ok(parsed.problems.some((problem) => problem.rule === 'package-files'));
});

test('audit-plugin runs through a file symlink and through a symlinked file name', () => {
  const root = scratch();
  const target = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/audit-plugin.mjs');
  const link = path.join(root, 'audit-link.mjs');
  symlinkSync(target, link, 'file');
  const result = run(link, ['--json', cleanPlugin(root)], root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).ok, true);
});

test('every helper CLI answers --help through a symlinked skills tree', () => {
  const { root, link } = linkedSkills();
  const scripts = [
    'dsh-plugin-standards/scripts/audit-plugin.mjs',
    'dsh-plugin-standards/scripts/build-client.mjs',
    'dsh-plugin-standards/scripts/check-form-schema.mjs',
    'dsh-plugin-standards/scripts/check-plugin.mjs',
    'dsh-plugin-standards/scripts/init-ts-plugin.mjs',
    'dsh-plugin-standards/scripts/migrate-layout.mjs',
    'coding-standards/scripts/agents-index.mjs',
    'coding-standards/scripts/audit-python.mjs',
    'coding-standards/scripts/jsdoc-to-ts.mjs',
    'dsh-self-update/scripts/record-run.mjs',
  ];
  for (const relative of scripts) {
    const result = run(path.join(link, relative), ['--help'], root);
    assert.equal(result.status, 0, `${relative}: ${result.stderr}`);
    assert.match(result.stdout, /usage/i, `${relative} printed no usage`);
  }
});

test('check-skills runs through a symlink instead of exiting silently', () => {
  const root = scratch();
  const link = path.join(root, 'check-skills.mjs');
  symlinkSync(path.join(ROOT, 'scripts/check-skills.mjs'), link, 'file');
  const result = run(link, [], ROOT);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /ok: skills repository passes validation/u);
});
