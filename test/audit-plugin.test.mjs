import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/audit-plugin.mjs');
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

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `audit-plugin-${name}-`));
  roots.push(root);
  return root;
}

function dictionaries(locales = ['en', 'pt', 'es', 'zh']) {
  const keys = ['enabled', 'tabGeneral', 'tabMore'];
  return Object.fromEntries(locales.map((locale) => [locale, Object.fromEntries(keys.map((key) => [key, `${locale}:${key}`]))]));
}

function clientBundle(localeIds = ['en', 'pt', 'es', 'zh']) {
  const fields = [{ key: 'enabled', path: ['enabled'], kind: 'boolean', unit: null, defaultValue: true, category: 'general' }];
  const tabs = [{ value: 'general', labelKey: 'tabGeneral' }, { value: 'more', labelKey: 'tabMore' }];
  const dicts = dictionaries(localeIds);
  return `window.__ModuleLoader__.load({
  id: "@test/plugin",
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
      module.exports.helpers = {
        FIELDS: ${JSON.stringify(fields)},
        TABS: ${JSON.stringify(tabs)},
        dictionaries: ${JSON.stringify(dicts)},
      };
    })(module, exports, require);
    return { ...module.exports };
  },
});
`;
}

function longFile(header, total = 405) {
  const lines = [...header];
  while (lines.length < total) lines.push('// filler');
  return `${lines.join('\n')}\n`;
}

function configSplitProblems(root) {
  const result = run(root, ['.', '--json']);
  const parsed = JSON.parse(result.stdout);
  return parsed.problems.filter((problem) => problem.rule === 'config-split');
}

function lengthProblems(root) {
  const result = run(root, ['.', '--json']);
  const parsed = JSON.parse(result.stdout);
  return {
    files: parsed.summary.files,
    problems: parsed.problems.filter((problem) => problem.rule === 'source-file-length').map((problem) => problem.file),
  };
}

const CLEAN_PACKAGE = {
  name: '@test/clean-plugin',
  version: '1.0.0',
  type: 'module',
  main: 'dist/index.js',
  exports: { '.': './dist/index.js', './client': './dist/client.js', './package.json': './package.json' },
  files: ['dist', 'README.md'],
};

function cleanFixture() {
  const root = newRoot('clean');
  write(root, 'package.json', JSON.stringify(CLEAN_PACKAGE, null, 2));
  write(root, 'README.md', '# clean\n');
  write(root, 'dist/index.js', 'export const Config = { type: "object", meta: {}, dict: {} };\n');
  write(root, 'dist/client.js', clientBundle());
  write(root, 'src/index.ts', '/** Entry point. */\nexport function apply() {\n  return \'ok\';\n}\n');
  write(
    root,
    'src/client/page.ts',
    "import { SegmentedTabs, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Renders the settings page. */\nexport function Page() {\n  return [SegmentedTabs, Switch];\n}\n',
  );
  return root;
}

function violationFixture() {
  const root = newRoot('violation');
  write(
    root,
    'package.json',
    JSON.stringify(
      {
        name: '@test/violation-plugin',
        version: '1.0.0',
        type: 'module',
        main: 'dist/index.js',
        exports: {
          '.': './dist/index.js',
          './client': './dist/client.js',
          './missing': './dist/missing.js',
        },
        files: ['missing.txt'],
      },
      null,
      2,
    ),
  );
  write(root, 'config.json', '{ "limit": 3 }\n');
  write(
    root,
    'package-lock.json',
    JSON.stringify(
      {
        name: '@test/violation-plugin',
        version: '1.0.0',
        lockfileVersion: 3,
        packages: {
          '': { name: '@test/violation-plugin', version: '1.0.0' },
          'node_modules/@deepseek-ai/dsh-tools': {
            resolved:
              '../../../../usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tools',
            link: true,
          },
        },
      },
      null,
      2,
    ),
  );
  write(root, 'dist/index.js', 'export const Config = { type: "object", meta: {}, dict: {} };\n');
  write(root, 'dist/client.js', clientBundle(['en', 'pt-BR', 'es', 'zh']));
  write(
    root,
    'src/types.ts',
    '/** Bad helper. */\nexport function bad(value: any): any {\n' +
      "  const text = 'string mentions : any and any[]';\n  return value;\n}\n",
  );
  const longLines = ['/** Long file. */', 'export function long() {', '  return 1;', '}'];
  while (longLines.length < 405) longLines.push('// filler');
  write(root, 'src/long.ts', `${longLines.join('\n')}\n`);
  write(root, 'src/config.ts', '/** Settings holder. */\nexport function settings() {\n  return {};\n}\n');
  write(
    root,
    'src/config-loader.ts',
    "import raw from '../config.json' with { type: 'json' };\n\n" +
      '/** Loads config. */\nexport function loadConfig() {\n  return raw;\n}\n',
  );
  write(
    root,
    'src/other.ts',
    "import fs from 'node:fs';\n\n/** Reads config directly. */\nexport function other() {\n" +
      "  return fs.readFileSync(new URL('../config.json', import.meta.url), 'utf8');\n}\n",
  );
  write(
    root,
    'src/client/page.ts',
    "import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client';\n\n" +
      '/** Renders a raw select through the factory. */\nexport function Page() {\n  return h(\'select\', { on: Button });\n}\n\n' +
      '/** Renders raw markup. */\nexport function Raw() {\n  return \'<select>\';\n}\n',
  );
  return root;
}

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
}

function git(root, args) {
  return spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' },
  });
}

test('clean plugin exits 0 and reports no problems', () => {
  const root = cleanFixture();
  const result = run(root, ['.']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^ok: no problems found \(2 source files\)/mu);
  assert.match(result.stdout, /; dist freshness skipped/u);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.problems, []);
  assert.equal(parsed.distFreshness.status, 'skipped');
  assert.match(parsed.distFreshness.message, /not inside a git worktree/u);
  assert.deepEqual(parsed.summary, { problems: 0, files: 2 });
  assert.ok(Array.isArray(parsed.warnings));
  assert.ok(parsed.warnings.every((warning) => warning.rule === 'dist-freshness'));
});

test('violation fixture reports every rule in text and JSON form', () => {
  const root = violationFixture();
  const text = run(root, ['.']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /^src\/long\.ts:401: source-file-length \(coding-standards\) file has 405 lines/mu);
  assert.match(text.stdout, /^src\/types\.ts:2: no-any \(coding-standards\) uses any type/mu);
  assert.match(
    text.stdout,
    /^src\/AGENTS\.md:1: agents-index \(coding-standards\) missing AGENTS\.md; run agents-index\.mjs --write --recursive$/mu,
  );
  assert.match(text.stdout, /^src\/client\/page\.ts:5: client-controls \(dsh-plugin-standards\) raw <select> control/mu);
  assert.match(text.stdout, /^src\/client\/page\.ts:10: client-controls \(dsh-plugin-standards\) raw <select> control/mu);
  assert.match(text.stdout, /Switch atom/mu);
  assert.match(text.stdout, /SegmentedTabs/mu);
  assert.match(text.stdout, /^src\/other\.ts:\d+: config-split \(coding-standards\) config\.json is read by 2 source files/mu);
  assert.match(text.stdout, /^src\/config\.ts:1: config-split \(coding-standards\) config module does not export Config/mu);
  assert.match(text.stdout, /^dist\/client\.js:1: locale-ids \(dsh-plugin-standards\) unsupported locale id "pt-BR"/mu);
  assert.match(text.stdout, /files must include "dist"/u);
  assert.match(text.stdout, /files must include "config\.json"/u);
  assert.match(text.stdout, /files entry "missing\.txt" does not exist/u);
  assert.match(text.stdout, /exports target "\.\/dist\/missing\.js" does not exist/u);
  assert.match(
    text.stdout,
    /^package-lock\.json:\d+: lockfile-links \(dsh-plugin-standards\) local link entry/mu,
  );
  assert.match(text.stdout, /regenerate the lockfile from a clean node_modules tree/u);

  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 1);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.summary.problems, parsed.problems.length);
  assert.equal(parsed.summary.files, 6);
  assert.ok(parsed.problems.every((problem) =>
    typeof problem.file === 'string' &&
    Number.isInteger(problem.line) &&
    typeof problem.rule === 'string' &&
    typeof problem.skill === 'string' &&
    typeof problem.message === 'string'));
  const noAny = parsed.problems.filter((problem) => problem.rule === 'no-any');
  assert.deepEqual(noAny.map((problem) => [problem.file, problem.line]), [['src/types.ts', 2]]);
  const skills = Object.fromEntries(parsed.problems.map((problem) => [problem.rule, problem.skill]));
  assert.equal(skills['source-file-length'], 'coding-standards');
  assert.equal(skills['client-controls'], 'dsh-plugin-standards');
  assert.equal(skills['locale-ids'], 'dsh-plugin-standards');
  assert.equal(skills['lockfile-links'], 'dsh-plugin-standards');
});

test('a stale AGENTS.md is reported as out of date', () => {
  const root = cleanFixture();
  write(root, 'src/helper.ts', '/** Helps. */\nexport function help() {\n  return true;\n}\n');
  const generated = spawnSync(process.execPath, [AGENTS_INDEX, '--write', 'src'], { cwd: root, encoding: 'utf8' });
  assert.equal(generated.status, 0, generated.stderr);
  write(root, 'src/helper.ts', '/** Helps. */\nexport function help() {\n  const value = true;\n  return value;\n}\n');

  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  const problem = parsed.problems.find((item) => item.rule === 'agents-index' && item.file === 'src/AGENTS.md');
  assert.ok(problem, JSON.stringify(parsed));
  assert.equal(problem.message, 'AGENTS.md index is out of date; run agents-index.mjs --write --recursive');
});

test('settings slot without a Config module is reported', () => {
  const root = newRoot('slot');
  write(root, 'package.json', JSON.stringify({ ...CLEAN_PACKAGE, exports: { '.': './dist/index.js' }, files: ['dist'] }, null, 2));
  write(root, 'dist/index.js', 'export {};\n');
  write(
    root,
    'src/page.ts',
    "const SLOT = 'plugins.row.config';\n\n/** Registers the settings slot. */\nexport function register(ctx) {\n" +
      '  return [SLOT, ctx];\n}\n',
  );
  const result = run(root, ['.']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^src\/page\.ts:1: config-split \(coding-standards\) settings slot "plugins\.row\.config" is registered/mu);
});

test('dirty tracked dist is reported and clean committed dist passes', () => {
  const root = cleanFixture();
  assert.equal(git(root, ['init', '-q']).status, 0);
  assert.equal(git(root, ['add', '.']).status, 0);
  assert.equal(git(root, ['commit', '-qm', 'init']).status, 0);
  const cleanText = run(root, ['.']);
  assert.equal(cleanText.status, 0, cleanText.stderr);
  assert.match(cleanText.stdout, /^ok: no problems found \(2 source files\); dist freshness verified/mu);
  const clean = run(root, ['.', '--json']);
  assert.equal(clean.status, 0, clean.stderr);
  const before = JSON.parse(clean.stdout);
  assert.deepEqual(before.problems, []);
  assert.deepEqual(before.distFreshness, { status: 'verified' });
  assert.ok(before.warnings.every((warning) => warning.rule !== 'dist-freshness'));

  write(root, 'dist/index.js', `${readFileSync(path.join(root, 'dist/index.js'), 'utf8')}\n// drift\n`);
  write(root, 'dist/extra.js', 'export const extra = 1;\n');
  const dirty = run(root, ['.', '--json']);
  assert.equal(dirty.status, 1);
  const parsed = JSON.parse(dirty.stdout);
  assert.equal(parsed.distFreshness.status, 'dirty');
  assert.ok(parsed.distFreshness.message);
  const tracked = parsed.problems.find((item) => item.rule === 'dist-freshness' && item.file === 'dist/index.js');
  assert.ok(tracked, JSON.stringify(parsed));
  assert.equal(tracked.skill, 'dsh-plugin-standards');
  assert.match(tracked.message, /run the build and commit dist/u);
  const untracked = parsed.problems.find((item) => item.rule === 'dist-freshness' && item.file === 'dist/extra.js');
  assert.ok(untracked, JSON.stringify(parsed));
  assert.match(untracked.message, /dist file is not tracked by git; commit the build output/u);
});

test('a missing agents-index script becomes a problem, not a crash', () => {
  const root = cleanFixture();
  const result = run(root, ['.', '--agents-index', path.join(root, 'missing-agents-index.mjs')]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^\.:1: agents-index \(coding-standards\) agents-index script not found/mu);
  assert.equal(existsSync(AGENTS_INDEX), true);
});

test('agents-index environment errors become actionable problems', () => {
  const root = cleanFixture();
  write(
    root,
    'fake-agents-index.mjs',
    "console.error('agents-index: cannot find a compatible typescript compiler API; install typescript@5');\nprocess.exit(2);\n",
  );
  const result = run(root, ['.', '--agents-index', path.join(root, 'fake-agents-index.mjs')]);
  assert.equal(result.status, 1);
  assert.match(
    result.stdout,
    /^\.:1: agents-index \(coding-standards\) agents-index could not run: cannot find a compatible typescript compiler API/mu,
  );
});

test('a client without dictionaries is reported by locale-ids', () => {
  const root = newRoot('nodicts');
  write(
    root,
    'package.json',
    JSON.stringify({ ...CLEAN_PACKAGE, exports: { '.': './dist/index.js', './client': './dist/client.js' }, files: ['dist'] }, null, 2),
  );
  write(root, 'dist/index.js', 'export {};\n');
  write(
    root,
    'dist/client.js',
    'window.__ModuleLoader__.load({ id: "@test/nodict", factory(require) { return { helpers: { FIELDS: [] } }; } });\n',
  );
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  const problem = parsed.problems.find((item) => item.rule === 'locale-ids');
  assert.ok(problem, JSON.stringify(parsed));
  assert.match(problem.message, /no en\/pt\/es\/zh dictionaries/u);
});

test('locale directory with a non-exact locale id is reported', () => {
  const root = cleanFixture();
  for (const id of ['en', 'pt', 'es', 'zh', 'pt-BR']) {
    write(root, `locale/${id}.json`, JSON.stringify({ meta: { title: id } }));
  }
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  const problem = parsed.problems.find((item) => item.rule === 'locale-ids' && item.file === 'locale/pt-BR.json');
  assert.ok(problem, JSON.stringify(parsed));
  assert.match(problem.message, /unsupported locale id "pt-BR"/u);
});

test('usage errors exit 2 and help exits 0', () => {
  const root = cleanFixture();
  assert.equal(run(root, []).status, 2);
  assert.equal(run(root, ['missing-dir']).status, 2);
  assert.equal(run(root, ['.', '--nope']).status, 2);
  assert.equal(run(root, ['.', '--agents-index']).status, 2);
  const help = run(root, ['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: node audit-plugin\.mjs/mu);
  assert.match(help.stdout, /file:line: rule \(source-skill\) message/u);
});

test('nested store config is silent when a module at any depth exports Config', () => {
  const root = newRoot('nested-store');
  write(root, 'package.json', JSON.stringify({ name: '@test/nested-store', version: '1.0.0', type: 'module' }, null, 2));
  write(
    root,
    'lib/config.js',
    "import Schema from '@deepseek-ai/schemastery';\n\nexport const Config = Schema.object({ enabled: Schema.boolean() });\n",
  );
  write(
    root,
    'lib/judge/config.js',
    "export const defaultConfig = { prompt: 'judge', judgeFile: 'judge.json' };\n\n" +
      '/** Reads the judge store. */\nexport function readJudgeConfig() {\n  return defaultConfig;\n}\n',
  );
  assert.deepEqual(configSplitProblems(root), []);
});

test('nested schema-shaped config under another name is reported', () => {
  const root = newRoot('misnamed-schema');
  write(root, 'package.json', JSON.stringify({ name: '@test/misnamed-schema', version: '1.0.0', type: 'module' }, null, 2));
  write(
    root,
    'lib/judge/config.js',
    "import Schema from '@deepseek-ai/schemastery';\n\nexport const JudgeSchema = Schema.object({ prompt: Schema.string() });\n",
  );
  write(
    root,
    'lib/provider/config.js',
    "export const ProviderConfig = { type: 'object', meta: {}, dict: {} };\n",
  );
  const problems = configSplitProblems(root);
  assert.deepEqual(
    problems.map((problem) => problem.file),
    ['lib/judge/config.js', 'lib/provider/config.js'],
  );
  assert.ok(problems.every((problem) => /config module does not export Config/u.test(problem.message)));
});

test('settings slot fires when only a nested store config exists', () => {
  const root = newRoot('slot-store');
  write(root, 'package.json', JSON.stringify({ name: '@test/slot-store', version: '1.0.0', type: 'module' }, null, 2));
  write(
    root,
    'lib/judge/config.js',
    "export const defaultConfig = { prompt: 'judge' };\n\n/** Reads the judge store. */\nexport function readJudgeConfig() {\n  return defaultConfig;\n}\n",
  );
  write(
    root,
    'src/page.ts',
    "const SLOT = 'plugins.row.config';\n\n/** Registers the settings slot. */\nexport function register(ctx) {\n  return [SLOT, ctx];\n}\n",
  );
  const problems = configSplitProblems(root);
  assert.deepEqual(
    problems.map((problem) => [problem.file, problem.message]),
    [
      [
        'src/page.ts',
        'settings slot "plugins.row.config" is registered but no config.ts or config.js module exports Config',
      ],
    ],
  );
});

test('generated banners and the declared build output skip source-file-length', () => {
  const root = newRoot('generated');
  write(root, 'package.json', JSON.stringify({ name: '@test/generated', version: '1.0.0', type: 'module' }, null, 2));
  write(root, 'src/generated-banner.ts', longFile(['// Generated by build-client. Do not edit.']));
  write(root, 'src/generated-mention.ts', longFile(['// This file talks about generated output.']));
  write(
    root,
    'src/late-mention.ts',
    longFile(['export const late = true;', '// Generated. Do not edit.']),
  );
  write(root, 'src/at-generated.ts', longFile(['// @generated']));
  write(root, 'src/block-banner.ts', longFile(['/*', ' * Generated by a bundler. Do not edit.', ' */']));
  write(root, 'src/block-at-generated.ts', longFile(['/* @generated */']));
  write(root, 'bundle.js', longFile(['export const bundled = true;']));
  write(
    root,
    'scripts/build-client.mjs',
    'const EMBEDDED_DEFAULTS = {\n  entry: "src/client/entry.ts",\n  out: "bundle.js",\n  id: "@test/generated",\n};\n',
  );
  const { files, problems } = lengthProblems(root);
  assert.deepEqual(problems.sort(), ['src/generated-mention.ts', 'src/late-mention.ts']);
  // Excluded files still count as inspected source files.
  assert.equal(files, 8);
});

test('a non-literal EMBEDDED_DEFAULTS out does not skip source-file-length', () => {
  const root = newRoot('generated-dynamic');
  write(root, 'package.json', JSON.stringify({ name: '@test/generated-dynamic', version: '1.0.0', type: 'module' }, null, 2));
  write(root, 'bundle.js', longFile(['export const bundled = true;']));
  write(
    root,
    'scripts/build-client.mjs',
    'const target = "bundle.js";\nconst EMBEDDED_DEFAULTS = {\n  entry: "src/client/entry.ts",\n  out: target,\n  id: "@test/generated-dynamic",\n};\n',
  );
  const { problems } = lengthProblems(root);
  assert.deepEqual(problems, ['bundle.js']);
});
