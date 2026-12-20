import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/migrate-layout.mjs');
const INIT_TS_PLUGIN = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/init-ts-plugin.mjs');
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

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, root, ...args], { cwd: ROOT, encoding: 'utf8' });
}

function runInit(root, args) {
  return spawnSync(process.execPath, [INIT_TS_PLUGIN, root, ...args], { cwd: ROOT, encoding: 'utf8' });
}

/** Map every non-.git file to its sha256, for dry-run immutability checks. */
function snapshot(root) {
  const out = new Map();
  const walk = (directory, relative) => {
    for (const entry of readdirSync(directory).sort()) {
      if (relative === '' && entry === '.git') continue;
      const full = path.join(directory, entry);
      const rel = relative === '' ? entry : `${relative}/${entry}`;
      if (statSync(full).isDirectory()) walk(full, rel);
      else out.set(rel, createHash('sha256').update(readFileSync(full)).digest('hex'));
    }
  };
  walk(root, '');
  return out;
}

/** A committed legacy-layout plugin: lib/, client/src/, root bundle, .mjs tests. */
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'migrate-layout-'));
  roots.push(root);
  write(root, 'package.json', `${JSON.stringify({
    name: '@test/legacy-plugin',
    version: '1.0.0',
    type: 'module',
    main: 'lib/index.js',
    files: ['lib', 'client.js', 'README.md'],
    scripts: {
      build: 'echo old-build',
      test: 'node --test test/*.test.mjs',
      check: 'node scripts/check.mjs',
    },
  }, null, 2)}\n`);
  write(root, 'lib/tool.js', "/** Tool name. */\nexport function toolName() {\n  return 'tool';\n}\n");
  write(root, 'lib/index.js', "import { toolName } from './tool.js';\n\n/** Label from the tool module. */\nexport function label() {\n  return toolName();\n}\n");
  write(root, 'client/src/helper.js', "export const clientLabel = 'client';\n");
  write(root, 'client/src/index.js', "import { clientLabel } from './helper.js';\n\nexport const view = clientLabel;\n");
  write(root, 'client.js', '// old generated bundle\n');
  write(
    root,
    'test/tool.test.mjs',
    "import assert from 'node:assert/strict';\n"
      + "import { test } from 'node:test';\n"
      + "import { toolName } from '../lib/tool.js';\n"
      + "import { label } from '../lib/index.js';\n\n"
      + "test('tool', () => {\n  assert.equal(toolName(), 'tool');\n  assert.equal(label(), 'tool');\n});\n",
  );
  write(
    root,
    'test/scan.test.mjs',
    "import assert from 'node:assert/strict';\n"
      + "import { test } from 'node:test';\n\n"
      + "const libDir = new URL('../lib/', import.meta.url);\n"
      + "test('scan target still names the old layout', () => {\n  assert.ok(String(libDir).includes('lib/'));\n});\n",
  );
  const commit = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'init'];
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, commit).status, 0);
  return root;
}

test('dry-run prints moves and checklist and touches nothing', () => {
  const root = fixture();
  const before = snapshot(root);
  const result = run(root, ['--dry-run']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /move: lib\/tool\.js -> src\/tool\.ts/u);
  assert.match(result.stdout, /move: client\/src\/index\.js -> src\/client\/entry\.ts/u);
  assert.match(result.stdout, /move: test\/tool\.test\.mjs -> test\/tool\.test\.ts/u);
  assert.match(result.stdout, /remove: client\.js/u);
  assert.match(result.stdout, /rewrite: test\/tool\.test\.ts: \.\.\/lib\/tool\.js -> \.\.\/dist\/tool\.js/u);
  assert.match(result.stdout, /dry-run: would move 6 file\(s\), remove 1, rewrite 2 specifier\(s\)/u);
  assert.match(result.stdout, /checklist: test\/scan\.test\.mjs:4:.*lib\//u);
  assert.deepEqual(snapshot(root), before);
});

test('write moves the tree, rewrites imports, delegates the scaffold and is idempotent', () => {
  const root = fixture();
  const result = run(root, ['--write']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /migrate-layout: moved 6 file\(s\)/u);
  assert.match(result.stdout, /migrate-layout: rewrote 2 import specifier\(s\)/u);
  assert.match(result.stdout, /migrate-layout: removed client\.js/u);
  assert.match(result.stdout, /scaffold: wrote \d+ files for @test\/legacy-plugin/u);
  assert.match(result.stdout, /scaffold: pruned package\.json files entry "lib"/u);
  assert.match(result.stdout, /scaffold: pruned package\.json files entry "client\.js"/u);
  assert.match(result.stdout, /scaffold: warning package\.json scripts\.check "scripts\/check\.mjs"/u);
  assert.match(result.stdout, /checklist: test\/scan\.test\.ts:4:.*lib\//u);

  for (const relative of ['src/index.ts', 'src/tool.ts', 'src/client/entry.ts', 'src/client/helper.ts', 'test/tool.test.ts', 'test/scan.test.ts']) {
    assert.ok(existsSync(path.join(root, relative)), `${relative} must exist`);
  }
  for (const relative of ['lib', 'client', 'client.js', 'test/tool.test.mjs', 'test/scan.test.mjs', 'lib/index.js', 'client/src/index.js']) {
    assert.equal(existsSync(path.join(root, relative)), false, `${relative} must be gone`);
  }
  const movedTest = readFileSync(path.join(root, 'test/tool.test.ts'), 'utf8');
  assert.match(movedTest, /from '\.\.\/dist\/tool\.js'/u);
  assert.match(movedTest, /from '\.\.\/dist\/index\.js'/u);
  assert.doesNotMatch(movedTest, /\.\.\/lib\//u);
  assert.match(readFileSync(path.join(root, 'src/index.ts'), 'utf8'), /from '\.\/tool\.js'/u);

  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.files, ['dist', 'README.md']);
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json && node scripts/build-client.mjs');
  assert.equal(pkg.scripts.test, 'npm run typecheck && node --test test/*.test.ts');
  // The dead check script is warned about and left for review (scaffold
  // policy); removing it by hand is the follow-up, after which --check passes.
  assert.equal(pkg.scripts.check, 'node scripts/check.mjs');
  const flagged = runInit(root, ['--check', '--json']);
  assert.equal(flagged.status, 1, flagged.stdout + flagged.stderr);
  const problems = JSON.parse(flagged.stdout).problems;
  assert.deepEqual(problems.map((problem) => problem.rule), ['package-scripts']);
  assert.match(problems[0].message, /scripts\.check/u);
  delete pkg.scripts.check;
  writeFileSync(path.join(root, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  const check = runInit(root, ['--check']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /ok: scaffold is up to date/u);

  const second = run(root, ['--write']);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /migrate-layout: moved 0 file\(s\)/u);
  assert.match(second.stdout, /migrate-layout: rewrote 0 import specifier\(s\)/u);
  assert.doesNotMatch(second.stdout, /^move:/mu);
  assert.equal(runInit(root, ['--check']).status, 0);
});

test('write on a dirty git tree exits 2 and moves nothing', () => {
  const root = fixture();
  const tool = path.join(root, 'lib/tool.js');
  writeFileSync(tool, `${readFileSync(tool, 'utf8')}// local edit\n`, 'utf8');
  const result = run(root, ['--write']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /not clean/u);
  assert.ok(existsSync(path.join(root, 'lib/tool.js')));
  assert.equal(existsSync(path.join(root, 'src')), false);
  assert.equal(existsSync(path.join(root, 'tsconfig.base.json')), false);
});

test('usage and environment errors exit 2', () => {
  const root = fixture();
  assert.equal(run(root, []).status, 2);
  assert.equal(run(root, ['--dry-run', '--write']).status, 2);
  assert.equal(run(root, ['--bogus']).status, 2);
  const missing = spawnSync(process.execPath, [SCRIPT, path.join(root, 'no-such-dir'), '--dry-run'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /not found/u);
  const help = run(root, ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node migrate-layout\.mjs/u);

  const empty = mkdtempSync(path.join(tmpdir(), 'migrate-layout-empty-'));
  roots.push(empty);
  write(empty, 'package.json', '{"name":"@test/empty","version":"1.0.0"}\n');
  const noLayout = run(empty, ['--dry-run']);
  assert.equal(noLayout.status, 2);
  assert.match(noLayout.stderr, /no recognizable.*layout/u);
});
