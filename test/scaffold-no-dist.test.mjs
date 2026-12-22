import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INIT_TS_PLUGIN = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/init-ts-plugin.mjs');
const MIGRATE_LAYOUT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/migrate-layout.mjs');
const CHECK_PLUGIN = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-plugin.mjs');
const TEMPLATES = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/scaffold/templates.mjs');
const templates = await import(pathToFileURL(TEMPLATES).href);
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
  const root = mkdtempSync(path.join(tmpdir(), `scaffold-no-dist-${name}-`));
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

function writePackage(root, pkg) {
  write(root, 'package.json', `${JSON.stringify(pkg, null, 2)}\n`);
}

function clientFixture() {
  const root = newRoot('client');
  writePackage(root, {
    name: '@test/no-dist-client',
    version: '1.0.0',
    type: 'module',
    scripts: { lint: 'echo lint' },
  });
  write(root, '.gitignore', 'node_modules/\n*.log\n');
  return root;
}

function editPackage(root, mutate) {
  const file = path.join(root, 'package.json');
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  mutate(pkg);
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

test('write --no-committed-dist emits client prepare-built scaffold and check passes without dist', () => {
  const root = clientFixture();
  const result = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--no-committed-dist', '--json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const payload = JSON.parse(result.stdout);
  for (const relative of [
    'tsconfig.client.json',
    'scripts/build-client.mjs',
    'test/client-harness.ts',
    'test/client.test.ts',
    '.gitignore',
    'package.json',
  ]) {
    assert.ok(payload.written.includes(relative), `${relative} must be written`);
  }

  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.prepare, 'npm run build');
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json && node scripts/build-client.mjs');
  assert.equal(pkg.scripts.pretest, 'npm run build');
  assert.equal(pkg.scripts.lint, 'echo lint');
  assert.ok(pkg.files.includes('dist'));
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.1');

  assert.equal(readFileSync(path.join(root, '.gitignore'), 'utf8'), 'node_modules/\n*.log\ndist/\n');
  const workflow = readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  assert.match(workflow, /grep -nE '"link": \*true\|/u);
  assert.match(workflow, /run: npm ci/u);
  assert.match(workflow, /run: npm test/u);
  assert.doesNotMatch(workflow, /git diff --exit-code -- dist/u);
  assert.doesNotMatch(workflow, /git status --porcelain -- dist/u);
  assert.equal(existsSync(path.join(root, 'dist')), false);

  const explicit = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--no-committed-dist', '--json']);
  assert.equal(explicit.status, 0, explicit.stdout + explicit.stderr);
  assert.deepEqual(JSON.parse(explicit.stdout), { ok: true, problems: [] });
  const auto = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--json']);
  assert.equal(auto.status, 0, auto.stdout + auto.stderr);
  assert.deepEqual(JSON.parse(auto.stdout), { ok: true, problems: [] });
});

test('check names the missing prepare or dist ignore in prepare mode', () => {
  const root = clientFixture();
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--no-committed-dist']).status, 0);

  editPackage(root, (pkg) => {
    delete pkg.scripts.prepare;
  });
  const noPrepare = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--json']);
  assert.equal(noPrepare.status, 1, noPrepare.stdout + noPrepare.stderr);
  const noPrepareProblems = JSON.parse(noPrepare.stdout).problems;
  assert.ok(
    noPrepareProblems.some(
      (problem) => problem.rule === 'package-scripts'
        && problem.message === 'scripts.prepare is missing; add "prepare": "npm run build" or remove the dist ignore',
    ),
    JSON.stringify(noPrepareProblems),
  );

  const second = clientFixture();
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [second, '--write', '--no-committed-dist']).status, 0);
  writeFileSync(path.join(second, '.gitignore'), 'node_modules/\n', 'utf8');
  const noIgnore = run(INIT_TS_PLUGIN, ROOT, [second, '--check', '--json']);
  assert.equal(noIgnore.status, 1, noIgnore.stdout + noIgnore.stderr);
  const noIgnoreProblems = JSON.parse(noIgnore.stdout).problems;
  assert.ok(
    noIgnoreProblems.some(
      (problem) => problem.rule === 'gitignore-dist'
        && problem.message === '.gitignore does not ignore dist; add dist/ or remove scripts.prepare',
    ),
    JSON.stringify(noIgnoreProblems),
  );
});

test('committed mode keeps the committed-dist workflow and adds no prepare script', () => {
  const root = newRoot('committed');
  writePackage(root, { name: '@test/committed-client', version: '1.0.0', type: 'module' });
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--write']).status, 0);
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.prepare, undefined);
  assert.equal(existsSync(path.join(root, '.gitignore')), false);
  const workflow = readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  assert.match(workflow, /git diff --exit-code -- dist/u);
  assert.match(workflow, /git status --porcelain -- dist/u);
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--json']).status, 0);
});

test('host-only plus --no-committed-dist emits host files, prepare and no-dist workflow', () => {
  const root = newRoot('host');
  writePackage(root, { name: '@test/no-dist-host', version: '1.0.0', type: 'module' });
  const result = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--host-only', '--no-committed-dist', '--json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const relative of ['tsconfig.client.json', 'scripts/build-client.mjs', 'test/client-harness.ts', 'test/client.test.ts']) {
    assert.equal(existsSync(path.join(root, relative)), false, `${relative} must not exist`);
  }
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.prepare, 'npm run build');
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json');
  assert.equal(pkg.scripts.typecheck, 'tsc -p tsconfig.test.json --noEmit');
  assert.ok(pkg.files.includes('dist'));
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.1');
  assert.equal(Object.hasOwn(pkg.exports, './client'), false);
  assert.equal(readFileSync(path.join(root, '.gitignore'), 'utf8'), 'dist/\n');
  const workflow = readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  assert.match(workflow, /run: npm test/u);
  assert.doesNotMatch(workflow, /git diff --exit-code -- dist/u);
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--host-only', '--no-committed-dist']).status, 0);
  const auto = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--json']);
  assert.equal(auto.status, 0, auto.stdout + auto.stderr);
  assert.deepEqual(JSON.parse(auto.stdout), { ok: true, problems: [] });
});

test('engines.dsh is merged when absent, preserved when present and validated', () => {
  const merged = templates.mergePackage(undefined, { id: '@test/engine' });
  assert.equal(merged.engines.node, '>=24');
  assert.equal(merged.engines.dsh, '>=0.3.0-rc.1');
  const preserved = templates.mergePackage(
    { name: '@test/engine', engines: { dsh: '>=0.4.0', npm: '>=10' } },
    { id: '@test/engine' },
  );
  assert.deepEqual(preserved.engines, { dsh: '>=0.4.0', npm: '>=10', node: '>=24' });
  const odd = templates.mergePackage({ name: '@test/engine', engines: 'bad' }, { id: '@test/engine' });
  assert.deepEqual(odd.engines, { node: '>=24', dsh: '>=0.3.0-rc.1' });

  const root = clientFixture();
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--no-committed-dist']).status, 0);
  editPackage(root, (pkg) => {
    pkg.engines.dsh = '0.3.0-rc.1';
  });
  const problems = templates.validatePackage(
    JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')),
    { prepareMode: true },
  );
  assert.ok(
    problems.some(
      (problem) => problem.rule === 'package-engines'
        && /engines\.dsh must be an ">=" range such as ">=0\.3\.0-rc\.1"/u.test(problem.message),
    ),
    JSON.stringify(problems),
  );
  const check = run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--json']);
  assert.equal(check.status, 1);
  assert.ok(JSON.parse(check.stdout).problems.some((problem) => problem.rule === 'package-engines'));

  editPackage(root, (pkg) => {
    delete pkg.engines.dsh;
  });
  const missing = templates.validatePackage(
    JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')),
    { prepareMode: true },
  );
  assert.ok(
    missing.some(
      (problem) => problem.rule === 'package-engines'
        && /engines\.dsh is missing; set an ">=" range such as ">=0\.3\.0-rc\.1"/u.test(problem.message),
    ),
    JSON.stringify(missing),
  );
});

test('migrate-layout --no-committed-dist plans the prepare scaffold and writes it', () => {
  const root = newRoot('migrate');
  writePackage(root, {
    name: '@test/migrate-no-dist',
    version: '1.0.0',
    type: 'module',
    main: 'lib/index.js',
    files: ['lib', 'README.md'],
    scripts: { build: 'echo old-build', test: 'node --test test/*.test.mjs' },
  });
  write(root, 'lib/index.js', "/** Label. */\nexport function label() {\n  return 'ok';\n}\n");
  write(
    root,
    'test/index.test.mjs',
    "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\n"
      + "import { label } from '../lib/index.js';\n\ntest('label', () => {\n  assert.equal(label(), 'ok');\n});\n",
  );
  write(root, 'dist/index.js', 'export const value = 1;\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);

  const dry = run(MIGRATE_LAYOUT, ROOT, [root, '--dry-run', '--no-committed-dist']);
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.match(dry.stdout, /init-ts-plugin --write --no-committed-dist would then prune package\.json/u);
  assert.match(
    dry.stdout,
    /checklist: dist is tracked by git; run "git rm -r --cached dist" and commit the \.gitignore change/u,
  );

  const written = run(MIGRATE_LAYOUT, ROOT, [root, '--write', '--no-committed-dist']);
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.match(written.stdout, /scaffold: warning dist is tracked by git; run "git rm -r --cached dist"/u);
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.prepare, 'npm run build');
  assert.equal(pkg.scripts.build, 'tsc -p tsconfig.build.json && node scripts/build-client.mjs');
  assert.match(readFileSync(path.join(root, '.gitignore'), 'utf8'), /^dist\/$/mu);
  const workflow = readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8');
  assert.match(workflow, /run: npm test/u);
  assert.doesNotMatch(workflow, /git diff --exit-code -- dist/u);
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--check', '--no-committed-dist', '--json']).status, 0);
});

test('tracked dist in no-dist mode warns in text and JSON without deleting dist', () => {
  const root = newRoot('tracked');
  writePackage(root, { name: '@test/tracked-dist', version: '1.0.0', type: 'module' });
  write(root, 'dist/index.js', 'export const value = 1;\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);

  const json = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--no-committed-dist', '--json']);
  assert.equal(json.status, 0, json.stdout + json.stderr);
  const payload = JSON.parse(json.stdout);
  const warning = payload.warnings.find((entry) => entry.source === 'git');
  assert.ok(warning, JSON.stringify(payload.warnings));
  assert.equal(warning.field, 'git');
  assert.equal(warning.entry, 'dist');
  assert.match(warning.reason, /git rm -r --cached dist/u);
  assert.equal(existsSync(path.join(root, 'dist/index.js')), true);

  const text = run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--no-committed-dist']);
  assert.equal(text.status, 0, text.stdout + text.stderr);
  assert.match(
    text.stdout,
    /scaffold: warning dist is tracked by git; run "git rm -r --cached dist" and commit the \.gitignore change/u,
  );
});

test('check-plugin passes a prepare-built Host-only plugin with dist freshness skipped', () => {
  const root = newRoot('suite');
  writePackage(root, { name: '@test/no-dist-host-suite', version: '1.0.0', type: 'module', description: 'fixture' });
  assert.equal(run(INIT_TS_PLUGIN, ROOT, [root, '--write', '--host-only', '--no-committed-dist']).status, 0);
  write(root, 'src/index.ts', '/** Entry point. */\nexport function apply(): number {\n  return 1;\n}\n');
  write(root, 'dist/index.js', 'export const apply = () => 1;\n');
  write(root, 'dist/index.d.ts', 'export declare function apply(): number;\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
  const text = run(CHECK_PLUGIN, root, ['.']);
  assert.equal(text.status, 0, text.stdout + text.stderr);
  assert.match(text.stdout, /^audit: ok \(1 source files\); dist freshness skipped$/mu);
  assert.match(text.stdout, /^scaffold: ok$/mu);
  const json = run(CHECK_PLUGIN, root, ['.', '--json']);
  assert.equal(json.status, 0, json.stdout + json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.checks[0].distFreshness.status, 'skipped');
  assert.equal(
    parsed.checks[0].distFreshness.message,
    'dist is generated by prepare; skipped committed dist freshness check',
  );
});
