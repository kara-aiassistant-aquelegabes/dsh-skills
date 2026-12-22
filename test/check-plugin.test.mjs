import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-plugin.mjs');
const BUILD_CLIENT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/build-client.mjs');
const roots = [];
const CONFIG_MODULE = 'export const Config = {"type":"object","meta":{"default":{}},"dict":{}};\n';
const HOST_SOURCE = '/** Entry point. */\nexport function apply() {\n  return 1;\n}\n';
const ENTRY =
  "import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
  '/** Client entry. */\nexport function useSwitch() {\n  return Switch;\n}\n';

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `check-plugin-${name}-`));
  roots.push(root);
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

function clientBundle({ includeFields = true } = {}) {
  const helpers = [];
  if (includeFields) helpers.push('FIELDS: []');
  helpers.push('dictionaries: { en: {}, pt: {}, es: {}, zh: {} }');
  return `window.__ModuleLoader__.load({
  id: "@test/client-plugin",
  factory(require) {
    return { helpers: { ${helpers.join(', ')} } };
  },
});
`;
}

function clientPackage(overrides = {}) {
  return {
    name: '@test/client-plugin',
    version: '1.0.0',
    type: 'module',
    main: 'dist/index.js',
    exports: { '.': './dist/index.js', './client': './dist/client.js' },
    files: ['dist'],
    dsh: { client: { platform: 'web', immediately: true } },
    ...overrides,
  };
}

function jsPluginFixture() {
  const root = newRoot('js');
  write(
    root,
    'package.json',
    JSON.stringify(
      { name: '@test/js-plugin', version: '1.0.0', type: 'module', main: 'src/index.js', files: ['src'] },
      null,
      2,
    ),
  );
  write(root, 'src/index.js', HOST_SOURCE);
  return root;
}

function clientFixture() {
  const root = newRoot('client');
  write(root, 'package.json', JSON.stringify(clientPackage(), null, 2));
  write(root, 'dist/index.js', 'export {};\n');
  write(root, 'dist/config.js', CONFIG_MODULE);
  write(root, 'dist/client.js', clientBundle());
  write(root, 'src/index.js', HOST_SOURCE);
  return root;
}

function checksByName(parsed) {
  return Object.fromEntries(parsed.checks.map((check) => [check.name, check]));
}

test('a JS plugin without a client skips optional checks and exits 0', () => {
  const root = jsPluginFixture();
  const text = run(root, ['.']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^audit: ok \(1 source files\)$/mu);
  assert.match(text.stdout, /^form-schema: skipped \(package declares no browser client/mu);
  assert.match(text.stdout, /^client-bundle: skipped \(no client entry or bundle\)$/mu);
  assert.match(text.stdout, /^scaffold: skipped \(no tsconfig/mu);
  assert.match(text.stdout, /^ok: no problems found \(4 checks: 1 passed, 3 skipped\)$/mu);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.deepEqual(Object.keys(parsed).sort(), ['checks', 'ok', 'problems', 'summary', 'warnings']);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.checks.map((check) => check.name), ['audit', 'form-schema', 'client-bundle', 'scaffold']);
  assert.deepEqual(parsed.checks.map((check) => check.status), ['passed', 'skipped', 'skipped', 'skipped']);
  assert.deepEqual(parsed.checks.map((check) => check.required), [true, false, false, false]);
  assert.deepEqual(parsed.checks[0].distFreshness, { status: 'absent' });
  assert.deepEqual(parsed.checks[0].summary, { problems: 0, files: 1 });
  assert.deepEqual(parsed.summary, { checks: 4, passed: 1, failed: 0, skipped: 3, problems: 0, warnings: 0 });
  assert.deepEqual(parsed.problems, []);
  assert.deepEqual(parsed.warnings, []);
});

test('a client plugin without scaffold passes audit and form-schema and fails the required scaffold check', () => {
  const root = clientFixture();
  const text = run(root, ['.']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /^audit: ok \(1 source files\); dist freshness skipped$/mu);
  assert.match(text.stdout, /^form-schema: ok$/mu);
  assert.match(text.stdout, /^client-bundle: skipped \(pre-built dist\/client\.js/mu);
  assert.match(text.stdout, /^scaffold: failed \(\d+ problem\(s\)\)$/mu);
  assert.match(text.stderr, /1 check\(s\) failed$/mu);
  assert.match(text.stderr, /^warning: audit: dist:1: dist-freshness \(dsh-plugin-standards\)/mu);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, false);
  const checks = checksByName(parsed);
  assert.equal(checks.audit.status, 'passed');
  assert.equal(checks['form-schema'].status, 'passed');
  assert.equal(checks['form-schema'].required, true);
  assert.equal(checks['client-bundle'].status, 'skipped');
  assert.equal(checks.scaffold.required, true);
  assert.equal(checks.scaffold.status, 'failed');
  assert.equal(parsed.warnings.length, 1);
  assert.equal(parsed.warnings[0].check, 'audit');
  assert.equal(parsed.warnings[0].rule, 'dist-freshness');
  const { passed, failed, skipped, warnings } = parsed.summary;
  assert.deepEqual({ passed, failed, skipped, warnings }, { passed: 2, failed: 1, skipped: 1, warnings: 1 });
  assert.equal(parsed.summary.problems, checks.scaffold.problems.length);
});

test('a built client passes audit, form-schema and client-bundle and fails the required scaffold check', () => {
  const root = newRoot('bundle');
  const pkg = { name: '@test/bundle-plugin', version: '1.0.0', type: 'module', main: 'dist/index.js', exports: { '.': './dist/index.js' }, files: ['dist'] };
  write(root, 'package.json', JSON.stringify(pkg, null, 2));
  write(root, 'dist/index.js', 'export {};\n');
  write(root, 'dist/config.js', CONFIG_MODULE);
  write(
    root,
    'src/client/entry.ts',
    "import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Form metadata and dictionaries. */\nexport const FIELDS: unknown[] = [];\n' +
      'export const dictionaries = { en: {}, pt: {}, es: {}, zh: {} };\n\n' +
      '/** Uses the native atom. */\nexport function atom() {\n  return Switch;\n}\n',
  );
  const built = spawnSync(
    process.execPath,
    [BUILD_CLIENT, '--entry', 'src/client/entry.ts', '--out', 'dist/client.js', '--id', '@test/bundle-plugin'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.equal(built.status, 0, built.stderr);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, false);
  const checks = checksByName(parsed);
  assert.equal(checks.audit.status, 'passed');
  assert.equal(checks['form-schema'].status, 'passed');
  assert.equal(checks['client-bundle'].required, true);
  assert.equal(checks['client-bundle'].status, 'passed');
  assert.equal(checks.scaffold.required, true);
  assert.equal(checks.scaffold.status, 'failed');
  assert.ok(checks.scaffold.problems.some((problem) => problem.rule === 'file-missing' && problem.file === 'tsconfig.base.json'), JSON.stringify(checks.scaffold));
  const { passed, failed, skipped, warnings } = parsed.summary;
  assert.deepEqual({ passed, failed, skipped, warnings }, { passed: 3, failed: 1, skipped: 0, warnings: 1 });
  assert.equal(parsed.summary.problems, checks.scaffold.problems.length);
});

test('a client plugin without FIELDS fails the required form-schema check', () => {
  const root = newRoot('nofields');
  write(root, 'package.json', JSON.stringify(clientPackage(), null, 2));
  write(root, 'dist/index.js', 'export {};\n');
  write(root, 'dist/config.js', CONFIG_MODULE);
  write(root, 'dist/client.js', clientBundle({ includeFields: false }));
  write(root, 'src/index.js', HOST_SOURCE);
  const text = run(root, ['.']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /^form-schema: failed \(1 problem\(s\)\)$/mu);
  assert.match(text.stdout, /^form-schema: required-check-skipped form-schema could not run: .*FIELDS/mu);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, false);
  const check = checksByName(parsed)['form-schema'];
  assert.equal(check.status, 'failed');
  assert.equal(check.required, true);
  assert.equal(check.problems.length, 1);
  assert.equal(check.problems[0].check, 'form-schema');
  assert.equal(check.problems[0].rule, 'required-check-skipped');
  assert.match(check.problems[0].message, /FIELDS/u);
  const problem = parsed.problems.find((item) => item.check === 'form-schema');
  assert.ok(problem, JSON.stringify(parsed));
  assert.equal(problem.rule, 'required-check-skipped');
  assert.equal(checksByName(parsed).scaffold.status, 'failed');
  assert.equal(parsed.summary.failed, 2);
});

test('a declared client without an entry or bundle fails client-bundle', () => {
  const root = newRoot('declared');
  write(
    root,
    'package.json',
    JSON.stringify(
      clientPackage({ exports: { '.': './dist/index.js' } }),
      null,
      2,
    ),
  );
  write(root, 'dist/index.js', 'export {};\n');
  write(root, 'dist/config.js', CONFIG_MODULE);
  write(root, 'src/index.js', HOST_SOURCE);
  for (const locale of ['en', 'pt', 'es', 'zh']) write(root, `locale/${locale}.json`, '{}\n');
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  const check = checksByName(parsed)['client-bundle'];
  assert.equal(check.required, true);
  assert.equal(check.status, 'failed');
  assert.equal(check.problems[0].rule, 'required-check-skipped');
  assert.match(check.problems[0].message, /no src\/client\/entry\.ts entry and no dist\/client\.js bundle/u);
  assert.equal(parsed.ok, false);
});

test('a stale client bundle fails the required client-bundle check', () => {
  const root = newRoot('stale');
  write(
    root,
    'package.json',
    JSON.stringify(clientPackage({ dsh: undefined, exports: { '.': './dist/index.js' } }), null, 2),
  );
  write(root, 'dist/index.js', 'export {};\n');
  write(root, 'dist/config.js', CONFIG_MODULE);
  write(root, 'dist/client.js', clientBundle());
  write(root, 'src/index.js', HOST_SOURCE);
  write(root, 'src/client/entry.ts', ENTRY);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  const checks = checksByName(parsed);
  assert.equal(checks.audit.status, 'passed');
  assert.equal(checks['form-schema'].status, 'passed');
  assert.equal(checks['client-bundle'].status, 'failed');
  assert.equal(checks['client-bundle'].problems[0].rule, 'client-bundle-stale');
  assert.equal(checks['client-bundle'].problems[0].file, 'dist/client.js');
  assert.match(checks['client-bundle'].problems[0].message, /out of date/u);
  assert.ok(parsed.problems.some((item) => item.check === 'client-bundle' && item.rule === 'client-bundle-stale'));
  const text = run(root, ['.']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /^client-bundle: failed \(1 problem\(s\)\)$/mu);
  assert.match(
    text.stdout,
    /^client-bundle: dist\/client\.js:1: client-bundle-stale out of date: dist\/client\.js differs/mu,
  );
});

test('untracked dist fails through the audit check', () => {
  const root = newRoot('untracked-dist');
  write(
    root,
    'package.json',
    JSON.stringify(
      {
        name: '@test/untracked-dist',
        version: '1.0.0',
        type: 'module',
        main: 'dist/index.js',
        exports: { '.': './dist/index.js' },
        files: ['dist'],
      },
      null,
      2,
    ),
  );
  write(root, 'src/index.js', HOST_SOURCE);
  write(root, 'dist/index.js', 'export const value = 1;\n');
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', 'package.json', 'src']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  const audit = checksByName(parsed).audit;
  assert.equal(audit.status, 'failed');
  assert.equal(audit.distFreshness.status, 'dirty');
  const problem = parsed.problems.find((item) => item.check === 'audit' && item.rule === 'dist-freshness');
  assert.ok(problem, JSON.stringify(parsed));
  assert.equal(problem.file, 'dist/index.js');
  assert.match(problem.message, /dist file is not tracked by git; commit the build output/u);
  assert.equal(parsed.ok, false);
});

test('a lockfile local link fails through the audit check', () => {
  const root = jsPluginFixture();
  write(
    root,
    'package-lock.json',
    JSON.stringify(
      {
        name: '@test/js-plugin',
        version: '1.0.0',
        lockfileVersion: 3,
        packages: {
          '': { name: '@test/js-plugin', version: '1.0.0' },
          'node_modules/@deepseek-ai/dsh-tools': {
            resolved: '../../../../usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tools',
            link: true,
          },
        },
      },
      null,
      2,
    ),
  );
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  const audit = checksByName(parsed).audit;
  assert.equal(audit.status, 'failed');
  assert.equal(audit.distFreshness.status, 'absent');
  const problem = parsed.problems.find((item) => item.check === 'audit' && item.rule === 'lockfile-links');
  assert.ok(problem, JSON.stringify(parsed));
  assert.equal(problem.file, 'package-lock.json');
  assert.match(problem.message, /regenerate the lockfile from a clean node_modules tree/u);
});

test('form-schema options pass through to the checker', () => {
  const root = newRoot('options');
  write(root, 'package.json', JSON.stringify(clientPackage(), null, 2));
  write(root, 'dist/index.js', 'export {};\n');
  write(root, 'dist/config.js', CONFIG_MODULE);
  write(root, 'dist/client.js', clientBundle({ includeFields: false }));
  write(root, 'src/index.js', HOST_SOURCE);
  write(
    root,
    'test/metadata.mjs',
    'export const FIELDS = [];\nexport const dictionaries = { en: {}, pt: {}, es: {}, zh: {} };\n',
  );
  const json = run(root, [
    '.',
    '--json',
    '--config',
    'dist/config.js',
    '--fields',
    'test/metadata.mjs',
    '--locales',
    'test/metadata.mjs',
  ]);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, false);
  const checks = checksByName(parsed);
  assert.equal(checks['form-schema'].status, 'passed');
  assert.equal(checks.scaffold.status, 'failed');
});

test('usage errors exit 2 and help exits 0', () => {
  const root = jsPluginFixture();
  assert.equal(run(root, []).status, 2);
  assert.equal(run(root, ['missing-dir']).status, 2);
  assert.equal(run(root, ['.', '--nope']).status, 2);
  assert.equal(run(root, ['.', '--config']).status, 2);
  assert.equal(run(root, ['.', '--config=']).status, 2);
  const help = run(root, ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node check-plugin\.mjs <plugin-dir> \[options\]/u);
  assert.match(help.stdout, /--agents-index <path>/u);
  assert.match(help.stdout, /--fields <module>/u);
  assert.match(help.stdout, /Exit codes: 0 clean, 1 problems or a required check skipped, 2 usage or environment error/u);
});
