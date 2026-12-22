import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import {
  compareContexts,
  expectedContexts,
  formatPatchCommands,
  protectionContexts,
  requiredContextsFromFixture,
} from '../skills/dsh-plugin-standards/scripts/check-required-checks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-required-checks.mjs');
const roots = [];

const CANONICAL = `name: test

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - name: Test
        run: npm test
`;

const MATRIX_INLINE = `name: test

on:
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        node-version: [22, 24]
    steps:
      - run: npm test
`;

const MATRIX_BLOCK = `jobs:
  test:
    strategy:
      matrix:
        node:
          - 22
          - '24'
    steps:
      - run: npm test
`;

const MULTI_JOB = `jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - run: npm run lint
  test:
    strategy:
      matrix:
        os: [ubuntu-latest]
        node-version:
          - 20
          - 22
    steps:
      - run: npm test
  package:
    runs-on: ubuntu-latest
`;

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `check-required-checks-${name}-`));
  roots.push(root);
  return root;
}

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

/** Map every file under root to its sha256, for read-only checks. */
function snapshot(root) {
  const out = new Map();
  const walk = (directory, relative) => {
    for (const entry of readdirSync(directory).sort()) {
      const full = path.join(directory, entry);
      const rel = relative === '' ? entry : `${relative}/${entry}`;
      if (statSync(full).isDirectory()) walk(full, rel);
      else out.set(rel, createHash('sha256').update(readFileSync(full)).digest('hex'));
    }
  };
  walk(root, '');
  return out;
}

function cliFixture(workflow, required) {
  const root = newRoot('cli');
  write(root, '.github/workflows/test.yml', workflow);
  if (required !== undefined) {
    write(root, 'required.json', typeof required === 'string' ? required : JSON.stringify(required));
  }
  return root;
}

function run(root, args, options = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: root, ...options.env },
  });
}

test('expectedContexts derives the single canonical context and ignores step node-version', () => {
  assert.deepEqual(expectedContexts(CANONICAL), ['test']);
});

test('expectedContexts expands inline and block node matrix lists', () => {
  assert.deepEqual(expectedContexts(MATRIX_INLINE), ['test (22)', 'test (24)']);
  assert.deepEqual(expectedContexts(MATRIX_BLOCK), ['test (22)', 'test (24)']);
});

test('expectedContexts handles multiple jobs and ignores non-node matrix keys', () => {
  assert.deepEqual(expectedContexts(MULTI_JOB), ['lint', 'test (20)', 'test (22)', 'package']);
});

test('expectedContexts rejects missing jobs and malformed workflow blocks', () => {
  assert.throws(() => expectedContexts('name: test\n'), /no top-level jobs: section found/u);
  assert.throws(() => expectedContexts('jobs:\n'), /no jobs found under jobs:/u);
  assert.throws(() => expectedContexts('jobs:\n  - test\n'), /expected a job mapping under jobs:/u);
  assert.throws(
    () => expectedContexts('jobs:\n  test:\n    strategy:\n      matrix:\n        node-version: [22, 24\n'),
    /unterminated inline list/u,
  );
  assert.throws(
    () => expectedContexts('jobs:\n  test:\n    strategy:\n      matrix: {node-version: [22]}\n'),
    /inline matrix definitions are not supported/u,
  );
  assert.throws(() => expectedContexts('jobs:\n\ttest:\n'), /tabs are not valid indentation/u);
});

test('compareContexts matches as sets and reports missing and stale contexts', () => {
  const match = compareContexts(['test (24)', 'test (22)', 'test (22)'], ['test (22)', 'test (24)']);
  assert.equal(match.match, true);
  assert.deepEqual(match.required, ['test (22)', 'test (24)']);
  assert.deepEqual(match.expected, ['test (22)', 'test (24)']);
  assert.deepEqual(match.missing, []);
  assert.deepEqual(match.stale, []);

  const mismatch = compareContexts(['test (22)', 'test (24)'], ['test']);
  assert.equal(mismatch.match, false);
  assert.deepEqual(mismatch.required, ['test (22)', 'test (24)']);
  assert.deepEqual(mismatch.expected, ['test']);
  assert.deepEqual(mismatch.missing, ['test']);
  assert.deepEqual(mismatch.stale, ['test (22)', 'test (24)']);
});

test('formatPatchCommands renders the exact PATCH body and commands', () => {
  const patch = formatPatchCommands('owner/repo', 'development', ['test']);
  const bodyFile = path.join(tmpdir(), 'dsh-required-status-checks-development.json');
  assert.deepEqual(patch, {
    body: '{"strict":true,"contexts":["test"]}',
    bodyFile,
    writeCommand: `printf '%s\\n' '{"strict":true,"contexts":["test"]}' > ${bodyFile}`,
    patchCommand:
      `gh api -X PATCH repos/owner/repo/branches/development/protection/required_status_checks ` +
      `--input ${bodyFile}`,
  });
  const main = formatPatchCommands('owner/repo', 'main', ['test (24)', 'test (22)']);
  assert.equal(main.body, '{"strict":true,"contexts":["test (22)","test (24)"]}');
  assert.ok(main.patchCommand.includes('branches/main/protection/required_status_checks'));
});

test('requiredContextsFromFixture accepts branch-keyed and shared shapes', () => {
  assert.deepEqual(requiredContextsFromFixture({ development: ['test'], main: ['test (22)'] }, 'development'), ['test']);
  assert.deepEqual(requiredContextsFromFixture({ contexts: ['test'] }, 'any-branch'), ['test']);
  assert.throws(() => requiredContextsFromFixture({ development: 'test' }, 'development'), /must be an array/u);
  assert.throws(
    () => requiredContextsFromFixture({ development: ['test'], contexts: ['test'] }, 'development'),
    /cannot mix "contexts" with branch keys/u,
  );
  assert.throws(() => requiredContextsFromFixture({ main: ['test'] }, 'development'), /no entry for branch development/u);
  assert.throws(() => requiredContextsFromFixture([], 'development'), /must be a JSON object/u);
});

test('protectionContexts reads contexts and checks entries and rejects absent protection', () => {
  assert.deepEqual(protectionContexts({ required_status_checks: { contexts: ['test'] } }, 'development'), ['test']);
  assert.deepEqual(
    protectionContexts({ required_status_checks: { checks: [{ context: 'test' }, { context: 'lint' }] } }, 'main'),
    ['test', 'lint'],
  );
  assert.deepEqual(
    protectionContexts(
      { required_status_checks: { contexts: ['test (22)'], checks: [{ context: 'test (24)' }] } },
      'main',
    ),
    ['test (22)', 'test (24)'],
  );
  assert.deepEqual(protectionContexts({ required_status_checks: { contexts: [] } }, 'main'), []);
  assert.throws(() => protectionContexts({}, 'development'), /no required status checks configured/u);
  assert.throws(() => protectionContexts(null, 'main'), /not a JSON object/u);
});

test('CLI --help prints usage and exits 0', () => {
  const root = newRoot('help');
  const result = run(root, ['--help']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: node check-required-checks\.mjs <owner>\/<repo>/u);
  assert.match(result.stdout, /--branch <name>/u);
  assert.match(result.stdout, /Exit codes: 0 contexts match, 1 mismatch found, 2 usage or environment error\./u);
});

test('CLI exits 0 when required contexts match and leaves files untouched', () => {
  const root = cliFixture(CANONICAL, { development: ['test'], main: ['test'] });
  const before = snapshot(root);
  const result = run(root, ['owner/repo', '--required', 'required.json']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'ok: development requires test\nok: main requires test\n');
  assert.deepEqual([...snapshot(root)], [...before]);
});

test('CLI accepts the shared fixture, a custom branch, a custom workflow and --json', () => {
  const root = cliFixture(CANONICAL, { contexts: ['test'] });
  write(root, 'ci/check.yml', CANONICAL);
  const result = run(root, [
    'owner/repo',
    '--branch', 'staging',
    '--workflow', 'ci/check.yml',
    '--required', 'required.json',
    '--json',
  ]);
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.repository, 'owner/repo');
  assert.equal(parsed.branches.length, 1);
  assert.deepEqual(parsed.branches[0], {
    branch: 'staging',
    required: ['test'],
    expected: ['test'],
    match: true,
  });
  assert.deepEqual(parsed.summary, { branches: 1, matched: 1, mismatched: 0 });
});

test('CLI exits 1 on mismatch, prints handover commands and never writes files', () => {
  const root = cliFixture(CANONICAL, {
    development: ['test (22)', 'test (24)'],
    main: ['test (24)'],
  });
  const before = snapshot(root);
  const result = run(root, ['owner/repo', '--required', 'required.json']);
  assert.equal(result.status, 1, result.stderr);
  for (const branch of ['development', 'main']) {
    const bodyFile = path.join(root, `dsh-required-status-checks-${branch}.json`);
    assert.match(
      result.stdout,
      new RegExp(`^mismatch: ${branch} required \\[.*\\], expected \\[test\\]$`, 'mu'),
    );
    assert.ok(
      result.stdout.includes(`printf '%s\\n' '{"strict":true,"contexts":["test"]}' > ${bodyFile}`),
      result.stdout,
    );
    assert.ok(
      result.stdout.includes(
        `gh api -X PATCH repos/owner/repo/branches/${branch}/protection/required_status_checks --input ${bodyFile}`,
      ),
      result.stdout,
    );
    assert.equal(existsSync(bodyFile), false);
  }
  assert.match(result.stdout, /administrator\/raw API write/u);
  assert.match(result.stdout, /agent hands these commands to the operator/u);
  assert.deepEqual([...snapshot(root)], [...before]);
});

test('CLI --json reports the mismatch shape with stable fields', () => {
  const root = cliFixture(CANONICAL, { contexts: ['test (22)', 'test (24)'] });
  const result = run(root, ['owner/repo', '--required', 'required.json', '--json']);
  assert.equal(result.status, 1, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.branches.length, 2);
  assert.equal(parsed.summary.mismatched, 2);
  const bodyFile = path.join(root, 'dsh-required-status-checks-development.json');
  assert.deepEqual(parsed.branches[0], {
    branch: 'development',
    required: ['test (22)', 'test (24)'],
    expected: ['test'],
    match: false,
    body: '{"strict":true,"contexts":["test"]}',
    bodyFile,
    writeCommand: `printf '%s\\n' '{"strict":true,"contexts":["test"]}' > ${bodyFile}`,
    patchCommand:
      `gh api -X PATCH repos/owner/repo/branches/development/protection/required_status_checks ` +
      `--input ${bodyFile}`,
  });
});

test('CLI exits 2 with clear messages for usage and environment errors', () => {
  const root = cliFixture(CANONICAL, { contexts: ['test'] });
  const cases = [
    [[], /missing <owner>\/<repo>/u],
    [['owner'], /invalid repository/u],
    [['owner/repo', '--bogus'], /unknown option/u],
    [['owner/repo', '--branch'], /missing value for --branch/u],
    [['owner/repo', '--required', 'missing.json'], /required contexts file not found/u],
    [['owner/repo', '--workflow', 'missing.yml', '--required', 'required.json'], /workflow file not found/u],
  ];
  for (const [args, pattern] of cases) {
    const result = run(root, args);
    assert.equal(result.status, 2, `${args.join(' ')}: ${result.stdout}${result.stderr}`);
    assert.match(result.stderr, pattern);
  }
});

test('CLI exits 2 for invalid fixtures, unparseable workflows and missing gh', () => {
  const invalidFixtures = [
    ['{not json', /not valid JSON/u],
    ['[]', /must be a JSON object/u],
    ['{}', /required contexts file is empty/u],
    ['{"contexts":"test"}', /required contexts must be an array/u],
    ['{"development":["test"],"contexts":["test"]}', /cannot mix/u],
    ['{"development":"test"}', /must be an array/u],
    ['{"main":["test"]}', /no entry for branch development/u],
  ];
  for (const [fixture, pattern] of invalidFixtures) {
    const root = cliFixture(CANONICAL, fixture);
    const result = run(root, ['owner/repo', '--required', 'required.json']);
    assert.equal(result.status, 2, `${fixture}: ${result.stdout}${result.stderr}`);
    assert.match(result.stderr, pattern);
  }
  const brokenWorkflow = cliFixture('jobs:\n', { contexts: ['test'] });
  const parseError = run(brokenWorkflow, ['owner/repo', '--required', 'required.json']);
  assert.equal(parseError.status, 2, parseError.stdout + parseError.stderr);
  assert.match(parseError.stderr, /cannot parse workflow .*no jobs found under jobs:/u);

  const noGh = cliFixture(CANONICAL, undefined);
  const missingGh = run(noGh, ['owner/repo'], { env: { PATH: '' } });
  assert.equal(missingGh.status, 2, missingGh.stdout + missingGh.stderr);
  assert.match(missingGh.stderr, /cannot run gh/u);
  assert.match(missingGh.stderr, /--required <json-file>/u);
});

test('CLI runs through a symlinked script path', () => {
  const root = newRoot('symlink');
  const link = path.join(root, 'check-required-checks.mjs');
  symlinkSync(SCRIPT, link, 'file');
  const result = spawnSync(process.execPath, [link, '--help'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: node check-required-checks\.mjs/u);
});
