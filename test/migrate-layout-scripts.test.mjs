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
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  return spawnSync('git', args, { cwd: root, encoding: 'utf8', env });
}

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, root, ...args], { cwd: ROOT, encoding: 'utf8' });
}

function runInit(root, args) {
  return spawnSync(process.execPath, [INIT_TS_PLUGIN, root, ...args], { cwd: ROOT, encoding: 'utf8' });
}

/** Commit every file in a fresh fixture repository. */
function commit(root) {
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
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

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `migrate-layout-scripts-${name}-`));
  roots.push(root);
  return root;
}

function writePackage(root, pkg) {
  write(root, 'package.json', `${JSON.stringify(pkg, null, 2)}\n`);
}

/** Legacy lib/ and test/ tree shared by the Host-only and client fixtures. */
function writeLegacyTree(root) {
  write(root, 'lib/tool.js', "/** Tool name. */\nexport function toolName() {\n  return 'tool';\n}\n");
  write(root, 'lib/index.js', "import { toolName } from './tool.js';\n\n/** Label. */\nexport function label() {\n  return toolName();\n}\n");
  write(
    root,
    'test/tool.test.mjs',
    "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\n"
      + "import { toolName } from '../lib/tool.js';\n\ntest('tool', () => {\n  assert.equal(toolName(), 'tool');\n});\n",
  );
}

/** Legacy client plugin with tracked scripts/spike.mjs and scripts/helper.mjs. */
function scriptFixture({ buildClient = false } = {}) {
  const root = newRoot('client');
  writePackage(root, {
    name: '@test/scripts-plugin', version: '1.0.0', type: 'module', main: 'lib/index.js',
    files: ['lib', 'scripts', 'README.md'],
    scripts: {
      build: 'echo old-build', test: 'node --test test/*.test.mjs',
      spike: 'node scripts/spike.mjs', 'spike:flags': 'node ./scripts/spike.mjs --flag value',
    },
  });
  writeLegacyTree(root);
  write(
    root,
    'scripts/spike.mjs',
    [
      "import { toolName } from '../lib/tool.js';",
      "import { helper } from './helper.mjs';",
      '',
      "const note = 'run scripts/spike.mjs to probe';",
      'export const spike = () => `${toolName()}:${helper()}:${note}`;',
      '',
    ].join('\n'),
  );
  write(root, 'scripts/helper.mjs', "export function helper() {\n  return 'helper';\n}\n");
  if (buildClient) write(root, 'scripts/build-client.mjs', '// vendored client bundler stub\n');
  commit(root);
  return root;
}

/** Host-only legacy plugin: lib/ and test/ only, no client tree. */
function hostOnlyFixture() {
  const root = newRoot('host');
  writePackage(root, {
    name: '@test/host-legacy', version: '1.0.0', type: 'module', main: 'lib/index.js',
    files: ['lib', 'README.md'],
    exports: { '.': './lib/index.js', './client': './lib/client.js' },
    dsh: { client: { platform: 'web', immediately: true } },
    scripts: { test: 'node --test test/*.test.mjs' },
  });
  writeLegacyTree(root);
  commit(root);
  return root;
}

/** Legacy client plugin with client/src/ and root client.js, for Host-only rejection. */
function clientLegacyFixture() {
  const root = newRoot('client-tree');
  writePackage(root, {
    name: '@test/client-legacy', version: '1.0.0', type: 'module', main: 'lib/index.js',
    files: ['lib'],
    scripts: { test: 'node --test test/*.test.mjs' },
  });
  write(root, 'lib/index.js', "export const label = 'label';\n");
  write(root, 'client/src/index.js', "export const view = 'view';\n");
  write(root, 'client.js', '// old generated bundle\n');
  commit(root);
  return root;
}

test('dry-run and write ignore untracked scratch outside the migrated tree', () => {
  const root = scriptFixture();
  const scratch = {
    'scripts/_probe.mjs': "// probe\nconst dir = new URL('../lib/', import.meta.url);\nexport default dir;\n",
    'scripts/live-proof.mjs': "// live proof\nconst dir = new URL('../lib/', import.meta.url);\nexport default dir;\n",
    'scripts/spike-boot.mjs': "// spike boot\nconst dir = new URL('../lib/', import.meta.url);\nexport default dir;\n",
    'notes.txt': 'scratch draft that still mentions lib/ by name\n',
  };
  for (const [relative, content] of Object.entries(scratch)) write(root, relative, content);

  const dry = run(root, ['--dry-run']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  const lines = dry.stdout.split('\n');
  for (const relative of Object.keys(scratch)) {
    assert.ok(
      lines.includes(`untracked: ${relative} (ignored; outside the migration)`),
      `missing untracked line for ${relative}:\n${dry.stdout}`,
    );
  }
  const migrationLines = lines.filter((line) => /^(?:move|rewrite|checklist|remove):/u.test(line));
  for (const relative of Object.keys(scratch)) {
    assert.ok(
      !migrationLines.some((line) => line.includes(relative)),
      `untracked ${relative} must not be a migration item:\n${dry.stdout}`,
    );
  }
  assert.ok(
    lines.includes('checklist: scripts/spike.mjs: tracked script outside the migrated tree; port it by hand or pass --include-scripts'),
    dry.stdout,
  );

  const written = run(root, ['--write']);
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.ok(existsSync(path.join(root, 'src/tool.ts')));
  assert.ok(existsSync(path.join(root, 'tsconfig.build.json')));
  for (const [relative, content] of Object.entries(scratch)) {
    assert.equal(readFileSync(path.join(root, relative), 'utf8'), content, `${relative} must be untouched`);
  }
  for (const relative of ['scripts/_probe.ts', 'scripts/live-proof.ts', 'scripts/spike-boot.ts']) {
    assert.equal(existsSync(path.join(root, relative)), false, `${relative} must not be created`);
  }
  assert.doesNotMatch(written.stdout, /_probe|live-proof|spike-boot|notes\.txt/u);
  assert.match(written.stdout, /checklist: scripts\/spike\.mjs: tracked script outside the migrated tree/u);
});

test('tracked scripts stay in place by default and are listed in the checklist', () => {
  const root = scriptFixture();
  const before = snapshot(root);
  const dry = run(root, ['--dry-run']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^move: lib\/tool\.js -> src\/tool\.ts$/mu);
  assert.doesNotMatch(dry.stdout, /^move: scripts\//mu);
  assert.doesNotMatch(dry.stdout, /^rewrite: scripts\//mu);
  assert.match(
    dry.stdout,
    /^checklist: scripts\/spike\.mjs: tracked script outside the migrated tree; port it by hand or pass --include-scripts$/mu,
  );
  assert.match(
    dry.stdout,
    /^checklist: scripts\/helper\.mjs: tracked script outside the migrated tree; port it by hand or pass --include-scripts$/mu,
  );
  assert.match(dry.stdout, /^checklist: scripts\/spike\.mjs:4:.*run scripts\/spike\.mjs/mu);
  assert.doesNotMatch(dry.stdout, /^rewrite: package\.json/mu);
  assert.deepEqual(snapshot(root), before);

  const written = run(root, ['--write']);
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.ok(existsSync(path.join(root, 'scripts/spike.mjs')));
  assert.ok(existsSync(path.join(root, 'scripts/helper.mjs')));
  assert.equal(existsSync(path.join(root, 'scripts/spike.ts')), false);
  assert.ok(existsSync(path.join(root, 'tsconfig.base.json')));
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.spike, 'node scripts/spike.mjs');
  assert.equal(pkg.scripts['spike:flags'], 'node ./scripts/spike.mjs --flag value');
  assert.match(written.stdout, /checklist: scripts\/spike\.mjs: tracked script outside the migrated tree/u);
  assert.match(written.stdout, /scaffold: wrote \d+ files for @test\/scripts-plugin/u);
});

test('--include-scripts converts tracked scripts and rewrites package script commands', () => {
  const root = scriptFixture({ buildClient: true });
  const dry = run(root, ['--dry-run', '--include-scripts']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^move: scripts\/spike\.mjs -> scripts\/spike\.ts$/mu);
  assert.match(dry.stdout, /^move: scripts\/helper\.mjs -> scripts\/helper\.ts$/mu);
  assert.doesNotMatch(dry.stdout, /^move: scripts\/build-client\.mjs/mu);
  assert.match(dry.stdout, /^rewrite: scripts\/spike\.ts: \.\.\/lib\/tool\.js -> \.\.\/dist\/tool\.js$/mu);
  assert.match(dry.stdout, /^rewrite: scripts\/spike\.ts: \.\/helper\.mjs -> \.\/helper\.ts$/mu);
  assert.match(dry.stdout, /^rewrite: package\.json scripts\.spike: node scripts\/spike\.mjs -> node scripts\/spike\.ts$/mu);
  assert.match(
    dry.stdout,
    /^rewrite: package\.json scripts\.spike:flags: node \.\/scripts\/spike\.mjs --flag value -> node \.\/scripts\/spike\.ts --flag value$/mu,
  );
  assert.doesNotMatch(dry.stdout, /^checklist: scripts\/(?:spike|helper)\.mjs: tracked script outside/u);
  assert.match(dry.stdout, /^checklist: scripts\/spike\.mjs:4:.*run scripts\/spike\.mjs/mu);
  assert.ok(!dry.stdout.split('\n').some((line) => line.startsWith('checklist: scripts/build-client.mjs')));

  const written = run(root, ['--write', '--include-scripts']);
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.match(written.stdout, /^migrate-layout: moved 5 file\(s\)$/mu);
  assert.match(written.stdout, /migrate-layout: rewrote 2 package script\(s\)/u);
  assert.ok(existsSync(path.join(root, 'scripts/spike.ts')));
  assert.ok(existsSync(path.join(root, 'scripts/helper.ts')));
  assert.equal(existsSync(path.join(root, 'scripts/spike.mjs')), false);
  assert.equal(existsSync(path.join(root, 'scripts/helper.mjs')), false);
  // The scaffold owns scripts/build-client.mjs and regenerates it in client
  // mode; the migration never moves or converts it to .ts.
  assert.ok(existsSync(path.join(root, 'scripts/build-client.mjs')));
  assert.equal(existsSync(path.join(root, 'scripts/build-client.ts')), false);
  assert.match(
    readFileSync(path.join(root, 'scripts/build-client.mjs'), 'utf8'),
    /const EMBEDDED_DEFAULTS = \{[\s\S]*?id: "@test\/scripts-plugin"/u,
  );
  const spike = readFileSync(path.join(root, 'scripts/spike.ts'), 'utf8');
  assert.match(spike, /from '\.\.\/dist\/tool\.js'/u);
  assert.match(spike, /from '\.\/helper\.ts'/u);
  const helper = readFileSync(path.join(root, 'scripts/helper.ts'), 'utf8');
  assert.match(helper, /export function helper\(\)/u);
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.spike, 'node scripts/spike.ts');
  assert.equal(pkg.scripts['spike:flags'], 'node ./scripts/spike.ts --flag value');
  assert.match(written.stdout, /checklist: scripts\/spike\.ts:4:.*run scripts\/spike\.mjs/u);
  assert.doesNotMatch(written.stdout, /^checklist: scripts\/(?:spike|helper)\.mjs: tracked script outside/mu);
  assert.doesNotMatch(written.stdout, /^move: scripts\/build-client\.mjs/mu);
});

test('--host-only migrates lib/ and test/ and emits the Host-only scaffold', () => {
  const root = hostOnlyFixture();
  const before = snapshot(root);
  const dry = run(root, ['--dry-run', '--host-only']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^move: lib\/tool\.js -> src\/tool\.ts$/mu);
  assert.match(dry.stdout, /^move: lib\/index\.js -> src\/index\.ts$/mu);
  assert.match(dry.stdout, /^move: test\/tool\.test\.mjs -> test\/tool\.test\.ts$/mu);
  assert.doesNotMatch(dry.stdout, /^move: client\//mu);
  assert.doesNotMatch(dry.stdout, /^remove: client\.js/mu);
  assert.match(
    dry.stdout,
    /dry-run: would move 3 file\(s\), remove 0, rewrite 1 specifier\(s\); init-ts-plugin --host-only --write/u,
  );
  assert.deepEqual(snapshot(root), before);

  const written = run(root, ['--write', '--host-only']);
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.match(written.stdout, /migrate-layout: moved 3 file\(s\)/u);
  assert.match(written.stdout, /scaffold: wrote 5 files for @test\/host-legacy \(host-only\)/u);
  for (const relative of [
    'src/tool.ts',
    'src/index.ts',
    'test/tool.test.ts',
    'tsconfig.base.json',
    'tsconfig.build.json',
    'tsconfig.test.json',
    '.github/workflows/test.yml',
  ]) {
    assert.ok(existsSync(path.join(root, relative)), `${relative} must exist`);
  }
  for (const relative of [
    'lib',
    'tsconfig.client.json',
    'scripts/build-client.mjs',
    'test/client-harness.ts',
    'test/client.test.ts',
  ]) {
    assert.equal(existsSync(path.join(root, relative)), false, `${relative} must not exist`);
  }
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(Object.hasOwn(pkg.exports, './client'), false);
  assert.equal(pkg.dsh, undefined);
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json');
  assert.equal(pkg.scripts.typecheck, 'tsc -p tsconfig.test.json --noEmit');
  assert.equal(pkg.devDependencies['@types/react'], undefined);
  assert.equal(pkg.devDependencies.esbuild, undefined);
  assert.equal(pkg.devDependencies['@types/node'], '24.9.2');
  assert.equal(pkg.devDependencies.typescript, '5.9.3');
  assert.deepEqual(pkg.files, ['dist', 'README.md']);
  assert.equal(runInit(root, ['--check', '--host-only']).status, 0);
  assert.equal(runInit(root, ['--check']).status, 0);
});

test('--host-only rejects a tree with client/src/ or root client.js', () => {
  const root = clientLegacyFixture();
  const before = snapshot(root);
  const dry = run(root, ['--dry-run', '--host-only']);
  assert.equal(dry.status, 2);
  assert.match(dry.stderr, /host-only migration does not accept a client tree/u);
  assert.match(dry.stderr, /client\/src/u);
  assert.match(dry.stderr, /client\.js/u);
  assert.match(dry.stderr, /remove it or drop --host-only/u);
  assert.deepEqual(snapshot(root), before);

  const written = run(root, ['--write', '--host-only']);
  assert.equal(written.status, 2);
  assert.match(written.stderr, /host-only migration does not accept a client tree/u);
  assert.ok(existsSync(path.join(root, 'client/src/index.js')));
  assert.ok(existsSync(path.join(root, 'client.js')));
  assert.ok(existsSync(path.join(root, 'lib/index.js')));
  assert.equal(existsSync(path.join(root, 'src')), false);
});

test('untracked files inside moved paths or destinations block write and are named', () => {
  const root = scriptFixture();
  write(root, 'lib/scratch.js', '// untracked scratch inside lib\n');
  const blocked = run(root, ['--write']);
  assert.equal(blocked.status, 2);
  assert.match(
    blocked.stderr,
    /git worktree has uncommitted changes blocking migration: lib\/scratch\.js; commit or stash them \(git stash -u\) before --write/u,
  );
  assert.ok(existsSync(path.join(root, 'lib/tool.js')));
  assert.equal(existsSync(path.join(root, 'src')), false);
  assert.equal(existsSync(path.join(root, 'tsconfig.base.json')), false);

  const destRoot = scriptFixture();
  write(destRoot, 'src/tool.ts', '// untracked destination draft\n');
  const dry = run(destRoot, ['--dry-run']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /^untracked: src\/tool\.ts \(blocks --write\)$/mu);
  assert.match(dry.stdout, /^move: lib\/tool\.js -> src\/tool\.ts$/mu);
  const destBlocked = run(destRoot, ['--write']);
  assert.equal(destBlocked.status, 2);
  assert.match(destBlocked.stderr, /blocking migration: src\/tool\.ts; commit or stash them \(git stash -u\)/u);
  assert.equal(readFileSync(path.join(destRoot, 'src/tool.ts'), 'utf8'), '// untracked destination draft\n');
  assert.ok(existsSync(path.join(destRoot, 'lib/tool.js')));
  assert.equal(existsSync(path.join(destRoot, 'src/index.ts')), false);

  const testRoot = scriptFixture();
  write(testRoot, 'test/scratch.test.mjs', '// untracked test file\n');
  const testBlocked = run(testRoot, ['--write']);
  assert.equal(testBlocked.status, 2);
  assert.match(testBlocked.stderr, /blocking migration: test\/scratch\.test\.mjs/u);

  const scriptsRoot = scriptFixture();
  write(scriptsRoot, 'scripts/_probe.mjs', '// untracked probe script\n');
  const scriptsBlocked = run(scriptsRoot, ['--write', '--include-scripts']);
  assert.equal(scriptsBlocked.status, 2);
  assert.match(scriptsBlocked.stderr, /blocking migration: scripts\/_probe\.mjs/u);
  assert.ok(existsSync(path.join(scriptsRoot, 'scripts/spike.mjs')));
});
