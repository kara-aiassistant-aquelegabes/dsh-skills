import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import {
  extractConstants,
  findDuplicatedConstants,
  suggestKey,
} from '../skills/coding-standards/scripts/config-duplication/scan.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/coding-standards/scripts/config-duplication.mjs');
const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'config-duplication-'));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) write(root, relative, content);
  return root;
}

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
}

function scan(files) {
  return findDuplicatedConstants(
    Object.entries(files).map(([relative, text]) => ({ relative, text })),
  );
}

function findingFor(findings, file, name) {
  return findings.find((finding) => finding.file === file && finding.name === name);
}

test('arithmetic expression matches a literal value across files', () => {
  const findings = scan({
    'src/exec.ts': 'export const MAX_STREAM_BYTES = 512 * 1024;\n',
    'src/config.ts': 'export const config = {\n  maxOutputBytes: 524288,\n};\n',
  });

  assert.equal(findings.length, 2);
  const exec = findingFor(findings, 'src/exec.ts', 'MAX_STREAM_BYTES');
  assert.ok(exec);
  assert.equal(exec.line, 1);
  assert.equal(exec.value, 524288);
  assert.equal(exec.expression, '512 * 1024');
  assert.equal(exec.suggestedKey, 'maxStreamBytes');
  assert.deepEqual(exec.others, [{ file: 'src/config.ts', line: 2, name: 'maxOutputBytes' }]);

  const config = findingFor(findings, 'src/config.ts', 'maxOutputBytes');
  assert.ok(config);
  assert.equal(config.line, 2);
  assert.equal(config.value, 524288);
  assert.equal(config.expression, '524288');
  assert.equal(config.suggestedKey, 'maxOutputBytes');
  assert.deepEqual(config.others, [{ file: 'src/exec.ts', line: 1, name: 'MAX_STREAM_BYTES' }]);
});

test('multiplication chain matches a literal across object and declaration', () => {
  const findings = scan({
    'lib/tools/secret-exec.js': 'const DEFAULT_MAX_FILE_BYTES = 4 * 1024 * 1024;\n',
    'lib/config.js': 'const settings = { maxFileBytes: 4194304 };\n',
  });

  const finding = findingFor(findings, 'lib/tools/secret-exec.js', 'DEFAULT_MAX_FILE_BYTES');
  assert.ok(finding);
  assert.equal(finding.value, 4194304);
  assert.equal(finding.expression, '4 * 1024 * 1024');
  assert.equal(finding.suggestedKey, 'maxFileBytes');
  assert.deepEqual(finding.others, [{ file: 'lib/config.js', line: 1, name: 'maxFileBytes' }]);
});

test('parentheses, unary, shift, exponentiation, hex, binary and separators evaluate', () => {
  const findings = scan({
    'src/a.ts': [
      'const MAX_SHIFT = 1 << 20;',
      'const MAX_HEX = 0x10_000;',
      'const MIN_POOL_SIZE = -(2 ** 10);',
      'const MAX_RATIO = (1 + 3) / 16;',
      'const MAX_SEP = 1_000_000;',
      'const MAX_POWER = 2 ** 12;',
      'const MAX_BIN = 0b101 * 0o10;',
    ].join('\n'),
    'src/b.ts': [
      'const maxCache = 1_048_576;',
      'const maxPort = 65536;',
      'const minPool = -1024;',
      'const maxRatio = 0.25;',
      'const maxBatch = 1000000;',
      'const maxPower = 4096;',
      'const maxBin = 40;',
    ].join('\n'),
  });

  const fromA = findings.filter((finding) => finding.file === 'src/a.ts');
  assert.deepEqual(
    fromA.map((finding) => [finding.name, finding.value, finding.others[0].name]),
    [
      ['MAX_SHIFT', 1048576, 'maxCache'],
      ['MAX_HEX', 65536, 'maxPort'],
      ['MIN_POOL_SIZE', -1024, 'minPool'],
      ['MAX_RATIO', 0.25, 'maxRatio'],
      ['MAX_SEP', 1000000, 'maxBatch'],
      ['MAX_POWER', 4096, 'maxPower'],
      ['MAX_BIN', 40, 'maxBin'],
    ],
  );
});

test('typed, let and var declarations are extracted', () => {
  const candidates = extractConstants([
    'let MAX_CACHE_BYTES = 1024;',
    'var MIN_QUEUE_SIZE: number = 2048;',
    'const MAX_TIMEOUT_MS: number = 30_000;',
    'export const DEFAULT_LIMIT: number = 5_000;',
  ].join('\n'));

  assert.deepEqual(
    candidates.map((candidate) => [candidate.name, candidate.value, candidate.suggestedKey]),
    [
      ['MAX_CACHE_BYTES', 1024, 'maxCacheBytes'],
      ['MIN_QUEUE_SIZE', 2048, 'minQueueSize'],
      ['MAX_TIMEOUT_MS', 30000, 'maxTimeoutMs'],
      ['DEFAULT_LIMIT', 5000, 'limit'],
    ],
  );
});

test('string literals with tunable names are reported across files', () => {
  const findings = scan({
    'src/a.ts': "const DEFAULT_ENV_VAR = 'SECRET_VALUE';\n",
    'src/b.ts': 'export const config = { defaultEnvVar: "SECRET_VALUE" };\n',
  });

  const finding = findingFor(findings, 'src/a.ts', 'DEFAULT_ENV_VAR');
  assert.ok(finding);
  assert.equal(finding.value, 'SECRET_VALUE');
  assert.equal(finding.expression, "'SECRET_VALUE'");
  assert.equal(finding.suggestedKey, 'envVar');
  assert.deepEqual(finding.others, [{ file: 'src/b.ts', line: 1, name: 'defaultEnvVar' }]);
});

test('templates without interpolation are string candidates and interpolated ones are ignored', () => {
  const candidates = extractConstants([
    'const DEFAULT_TOKEN = `shared`;',
    'const DEFAULT_EXPR = `prefix-${value}`;',
  ].join('\n'));

  assert.deepEqual(
    candidates.map((candidate) => [candidate.name, candidate.value]),
    [['DEFAULT_TOKEN', 'shared']],
  );
});

test('domain constants, error messages, trivial values and non-tunable names are ignored', () => {
  const findings = scan({
    'src/a.ts': [
      'const DEGREES_TO_RADIANS = Math.PI / 180;',
      'export const DEG = 180;',
      'const ERROR_MESSAGE = "Request failed";',
      'const DEFAULT_ERROR_MESSAGE = "DEFAULT_TIMEOUT";',
      'const DEFAULT_ERROR_CODE = "E_FAIL";',
      'const DEFAULT_LABEL = "timeout";',
      'const MAX_RETRIES = 3;',
      'const MIN_LEVEL = 1;',
      'const MAX_INFINITY = 1 / 0;',
      'const MAX_NAN = 0 / 0;',
      'const MAX_ZERO = 0;',
    ].join('\n'),
    'src/b.ts': [
      'const DEGREES_TO_RADIANS = Math.PI / 180;',
      'const DEFAULT_ERROR_MESSAGE = "DEFAULT_TIMEOUT";',
      'const MAX_RETRIES = 3;',
      'const MIN_LEVEL = 1;',
      'const OTHER_MAX = 3;',
    ].join('\n'),
  });

  assert.deepEqual(findings, []);
});

test('same-file duplicates are not reported', () => {
  const findings = scan({
    'src/a.ts': 'const MAX_A = 524288;\nconst MAX_B = 512 * 1024;\nconst MAX_C = 524288;\n',
  });

  assert.deepEqual(findings, []);
});

test('test files, fixtures, declarations and generated banners are excluded', () => {
  const findings = scan({
    'src/a.ts': 'const MAX_STREAM_BYTES = 512 * 1024;\n',
    'test/a.test.ts': 'const MAX_STREAM_BYTES = 524288;\n',
    'tests/helper.ts': 'const MAX_HELPER_BYTES = 524288;\n',
    'src/__tests__/x.ts': 'const MAX_X_BYTES = 524288;\n',
    'src/foo.spec.js': 'const MAX_SPEC_BYTES = 524288;\n',
    'fixtures/data.ts': 'const MAX_FIXTURE_BYTES = 524288;\n',
    'src/generated.ts': '// Code generated by tool. DO NOT EDIT.\nconst MAX_GENERATED_BYTES = 524288;\n',
    'src/generated2.ts': '/**\n * @generated\n */\nconst MAX_GEN_BYTES = 524288;\n',
    'src/types.d.ts': 'declare const MAX_DECLARED_BYTES: 524288;\n',
  });

  assert.deepEqual(findings, []);
});

test('comments, strings and regex literals do not create candidates', () => {
  const findings = scan({
    'src/comments.ts': [
      '// const MAX_BYTES_LIMIT = 524288;',
      "const NOTE = 'const MAX_BYTES_LIMIT = 524288';",
      'const PATTERN = /const MAX_BYTES_LIMIT = 524288/;',
      'const MAX_REAL_LIMIT = 524288;',
    ].join('\n'),
    'src/real.ts': 'const MAX_REAL_LIMIT = 524288;\n',
  });

  assert.equal(findings.length, 2);
  assert.ok(findings.every((finding) => finding.name === 'MAX_REAL_LIMIT'));
  assert.equal(findings.find((finding) => finding.file === 'src/comments.ts').line, 4);
});

test('ternary expressions are not mistaken for object properties', () => {
  const candidates = extractConstants([
    'const value = cond ? MAX_BYTES : 524288;',
    'export const config = { maxBytes: 524288, other: cond ? 1 : 524288 };',
  ].join('\n'));

  assert.deepEqual(candidates.map((candidate) => candidate.name), ['maxBytes']);
});

test('suggested keys are lowerCamelCase and strip a leading DEFAULT_', () => {
  assert.equal(suggestKey('MAX_STREAM_BYTES'), 'maxStreamBytes');
  assert.equal(suggestKey('DEFAULT_MAX_FILE_BYTES'), 'maxFileBytes');
  assert.equal(suggestKey('HEAD_CHARS'), 'headChars');
  assert.equal(suggestKey('MAX_ARG_BYTES'), 'maxArgBytes');
  assert.equal(suggestKey('DEFAULT_ENV_VAR'), 'envVar');
  assert.equal(suggestKey('maxOutputBytes'), 'maxOutputBytes');
});

test('CLI prints audit lines for duplicates, skips tests and exits 0', () => {
  const root = fixture({
    'lib/exec.js': 'const MAX_STREAM_BYTES = 512 * 1024;\n',
    'lib/config.js': 'export const config = {\n  maxOutputBytes: 524288,\n};\n',
    'test/ignored.test.js': 'const MAX_STREAM_BYTES = 524288;\n',
  });

  const result = run(root, ['.']);
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.ok(
    lines.some((line) =>
      line.startsWith(
        'lib/exec.js:1: config-duplication (coding-standards) constant MAX_STREAM_BYTES = 524288 duplicates maxOutputBytes at lib/config.js:2;',
      ),
    ),
  );
  assert.ok(
    lines.some((line) =>
      line.startsWith(
        'lib/config.js:2: config-duplication (coding-standards) constant maxOutputBytes = 524288 duplicates MAX_STREAM_BYTES at lib/exec.js:1;',
      ),
    ),
  );
  for (const line of lines) {
    assert.match(
      line,
      /^lib\/(?:exec|config)\.js:\d+: config-duplication \(coding-standards\) constant \w+ = 524288 duplicates \w+ at lib\/(?:exec|config)\.js:\d+; move shared limits or defaults to config\.json \(coding-standards\)$/u,
    );
  }
});

test('CLI --json returns the documented shape and skips test files', () => {
  const root = fixture({
    'src/limits.ts': [
      'export const DEFAULT_MAX_FILE_BYTES = 4 * 1024 * 1024;',
      "export const DEFAULT_ENV_VAR = 'SECRET_VALUE';",
    ].join('\n'),
    'src/config.ts': 'export const config = {\n  maxFileBytes: 4194304,\n};\n',
    'test/limits.test.ts': "const DEFAULT_MAX_FILE_BYTES = 4194304;\nconst DEFAULT_ENV_VAR = 'SECRET_VALUE';\n",
  });

  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.ok, true);
  assert.deepEqual(payload.summary, { files: 2, findings: 2 });
  assert.equal(payload.findings.length, 2);
  assert.deepEqual(
    Object.keys(payload.findings[0]).sort(),
    ['expression', 'file', 'line', 'name', 'others', 'suggestedKey', 'value'],
  );
  const finding = findingFor(payload.findings, 'src/limits.ts', 'DEFAULT_MAX_FILE_BYTES');
  assert.ok(finding);
  assert.equal(finding.value, 4194304);
  assert.equal(finding.suggestedKey, 'maxFileBytes');
  assert.deepEqual(finding.others, [{ file: 'src/config.ts', line: 2, name: 'maxFileBytes' }]);
});

test('CLI reports a clean project and exits 0', () => {
  const root = fixture({
    'src/a.ts': 'const DEGREES_TO_RADIANS = Math.PI / 180;\n',
    'src/b.ts': 'const DEGREES_TO_RADIANS = Math.PI / 180;\n',
  });

  const text = run(root, ['.']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^ok: no duplicated constants \(2 source files\)/mu);

  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), {
    ok: true,
    findings: [],
    summary: { files: 2, findings: 0 },
  });
});

test('CLI --help prints usage and exits 0', () => {
  const result = run(ROOT, ['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Usage: node config-duplication\.mjs <dir> \[options\]/mu);
  assert.match(result.stdout, /--json/u);
  assert.match(result.stdout, /config-duplication \(coding-standards\)/u);
});

test('CLI exits 2 for missing directory, missing argument and unknown option', () => {
  const root = fixture({});

  const missing = run(root, ['does-not-exist']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /directory not found/u);

  const none = run(root, []);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /missing <dir>/u);

  const unknown = run(root, ['.', '--bogus']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown option --bogus/u);
});

test('CLI entry guard follows a symlinked script path', () => {
  const root = fixture({});
  const link = path.join(root, 'config-duplication-link.mjs');
  symlinkSync(SCRIPT, link, 'file');

  const result = spawnSync(process.execPath, [link, '--help'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: node config-duplication\.mjs <dir>/u);
});
