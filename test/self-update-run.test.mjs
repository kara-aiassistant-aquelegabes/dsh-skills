import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SCRIPT = resolve(HERE, '..', 'skills', 'dsh-self-update', 'scripts', 'record-run.mjs');
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'self-update-test-'));
  roots.push(root);
  return root;
}

function spawn(args, envExtra = {}) {
  const env = { ...process.env, ...envExtra };
  delete env.DSH_HOME;
  delete env.DSH_SELF_UPDATE_STATE_DIR;
  Object.assign(env, envExtra);
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 10000,
    env,
  });
}

function readEntries(dir) {
  return readFileSync(join(dir, 'runs.ndjson'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

test('first run with --state-dir works without DSH_HOME and stores run 1', () => {
  const dir = scratch();
  const result = spawn(['--runtime', '0.4.0-rc.1', '--state-dir', dir]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /self-update run #1 \(runtime 0\.4\.0-rc\.1\)/u);

  const usage = JSON.parse(readFileSync(join(dir, 'usage.json'), 'utf8'));
  assert.equal(usage.version, 1);
  assert.equal(usage.run, 1);
  assert.equal(usage.lastRuntime, '0.4.0-rc.1');
  assert.equal(usage.lastFromRuntime, null);
  assert.ok(usage.lastRunAt);

  const entries = readEntries(dir);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].run, 1);
  assert.equal(entries[0].runtime, '0.4.0-rc.1');
  assert.equal(entries[0].fromRuntime, null);
  assert.ok(entries[0].at);

  assert.equal(existsSync(join(dir, 'usage.lock')), false);
  assert.equal(readdirSync(dir).some((name) => name.includes('.tmp')), false);
});

test('second run chains from lastRuntime and keeps both NDJSON records', () => {
  const dir = scratch();
  let result = spawn(['--runtime', '0.4.0-rc.1', '--state-dir', dir]);
  assert.equal(result.status, 0, result.stderr);

  result = spawn(['--runtime', '0.5.0-alpha.1', '--state-dir', dir]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /self-update run #2 \(runtime 0\.5\.0-alpha\.1\) \(from 0\.4\.0-rc\.1\)/u);

  const usage = JSON.parse(readFileSync(join(dir, 'usage.json'), 'utf8'));
  assert.equal(usage.run, 2);
  assert.equal(usage.lastFromRuntime, '0.4.0-rc.1');

  const entries = readEntries(dir);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].run, 1);
  assert.equal(entries[1].run, 2);
  assert.equal(entries[1].fromRuntime, '0.4.0-rc.1');
});

test('--from overrides the previous runtime for that record', () => {
  const dir = scratch();
  spawn(['--runtime', '0.4.0-rc.1', '--state-dir', dir]);
  const result = spawn(['--runtime', '0.5.0', '--from', '0.3.0-rc.1', '--state-dir', dir]);
  assert.equal(result.status, 0, result.stderr);
  const entries = readEntries(dir);
  assert.equal(entries[1].fromRuntime, '0.3.0-rc.1');
});

test('--json prints the result envelope', () => {
  const dir = scratch();
  const result = spawn(['--runtime', '0.4.0-rc.1', '--json', '--state-dir', dir]);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.run, 1);
  assert.equal(payload.runtime, '0.4.0-rc.1');
  assert.equal(payload.fromRuntime, null);
  assert.equal(payload.stateDir, dir);
});

test('DSH_SELF_UPDATE_STATE_DIR is used when --state-dir is absent', () => {
  const dir = scratch();
  const result = spawn(['--runtime', '0.4.0-rc.1'], { DSH_SELF_UPDATE_STATE_DIR: dir });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(dir, 'usage.json')), true);
  assert.equal(existsSync(join(dir, 'runs.ndjson')), true);
});

test('DSH_HOME/self-update is the fallback state directory', () => {
  const home = scratch();
  const result = spawn(['--runtime', '0.4.0-rc.1'], { DSH_HOME: home });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(home, 'self-update', 'usage.json')), true);
});

test('--help prints usage and exits zero', () => {
  const result = spawn(['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: node record-run\.mjs/u);
});

test('corrupt ledger fails with exit 3 without overwriting or appending', () => {
  const dir = scratch();
  const corrupt = '{"run": "not-a-number"}';
  writeFileSync(join(dir, 'usage.json'), corrupt, 'utf8');
  const result = spawn(['--runtime', '0.4.0-rc.1', '--state-dir', dir]);
  assert.equal(result.status, 3, `expected exit 3, got ${result.status}: ${result.stderr}`);
  assert.match(result.stderr, /corrupt usage\.json/u);
  assert.equal(readFileSync(join(dir, 'usage.json'), 'utf8'), corrupt);
  assert.equal(existsSync(join(dir, 'runs.ndjson')), false);
  assert.equal(readdirSync(dir).some((name) => name.includes('.tmp')), false);
  assert.equal(existsSync(join(dir, 'usage.lock')), false);
});

test('malformed JSON ledger is refused too', () => {
  const dir = scratch();
  writeFileSync(join(dir, 'usage.json'), '{broken', 'utf8');
  const result = spawn(['--runtime', '0.4.0-rc.1', '--state-dir', dir]);
  assert.equal(result.status, 3);
  assert.match(result.stderr, /corrupt usage\.json/u);
  assert.equal(existsSync(join(dir, 'runs.ndjson')), false);
});

test('unknown arguments and missing values are usage errors', () => {
  const unknown = spawn(['--nope']);
  assert.equal(unknown.status, 2);
  const missing = spawn(['--runtime']);
  assert.equal(missing.status, 2);
});
