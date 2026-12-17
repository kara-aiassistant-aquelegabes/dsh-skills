import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-form-schema.mjs');
const roots = [];
const BASE_KEYS = [
  'enabled', 'threshold', 'model', 'nestedFlag', 'percent',
  'thresholdDescription', 'tabGeneral', 'tabMore', 'sectionMain', 'modelSame',
];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `form-schema-${name}-`));
  roots.push(root);
  return root;
}

function baseConfig() {
  return {
    type: 'object',
    meta: { default: {} },
    dict: {
      enabled: { type: 'boolean', meta: { default: true, volatile: true, description: 'Enable it.' } },
      threshold: { type: 'number', meta: { min: 0, max: 1, step: 0.01, default: 0.5, volatile: true } },
      model: { type: 'string', meta: { default: '', volatile: true } },
      hidden: { type: 'number', meta: { min: 0, max: 10, step: 1, default: 2 } },
      nested: {
        type: 'object',
        meta: {},
        dict: { flag: { type: 'boolean', meta: { default: false, volatile: true } } },
      },
    },
  };
}

function baseFields() {
  return [
    { key: 'enabled', path: ['enabled'], kind: 'boolean', unit: null, defaultValue: true, category: 'general' },
    {
      key: 'threshold',
      path: ['threshold'],
      kind: 'percent',
      unit: 'percent',
      min: 0,
      max: 1,
      step: 0.01,
      category: 'general',
      descriptionKey: 'thresholdDescription',
    },
    { key: 'model', path: ['model'], kind: 'model', unit: null, inherit: true, category: 'general' },
    { key: 'nestedFlag', path: ['nested', 'flag'], kind: 'boolean', unit: null, defaultValue: false, category: 'general' },
  ];
}

const BASE_TABS = [
  { value: 'general', labelKey: 'tabGeneral' },
  { value: 'more', labelKey: 'tabMore' },
];
const BASE_SECTIONS = [{ key: 'main', labelKey: 'sectionMain' }];

function makeDictionaries(mutate) {
  const dictionaries = {};
  for (const locale of ['en', 'pt', 'es', 'zh']) {
    dictionaries[locale] = Object.fromEntries(BASE_KEYS.map((key) => [key, `${locale}:${key}`]));
  }
  if (mutate) mutate(dictionaries);
  return dictionaries;
}

function clientBundle({ fields, tabs, sections, dictionaries }) {
  return `window.__ModuleLoader__.load({
  id: "@test/form-plugin",
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
      var FIELDS = ${JSON.stringify(fields)};
      var TABS = ${JSON.stringify(tabs)};
      var SECTIONS = ${JSON.stringify(sections)};
      var dictionaries = ${JSON.stringify(dictionaries)};
      function apply(ctx) {
        ctx.effect(function () {
          return ctx.locale.register("form-plugin", dictionaries);
        }, "form-plugin: dictionaries");
      }
      module.exports.apply = apply;
      module.exports.helpers = { FIELDS: FIELDS, TABS: TABS, SECTIONS: SECTIONS };
    })(module, exports, require);
    return { ...module.exports };
  },
});
`;
}

function fixture(overrides = {}) {
  const root = newRoot('case');
  const config = overrides.config ?? baseConfig();
  const fields = overrides.fields ?? baseFields();
  const tabs = overrides.tabs ?? BASE_TABS;
  const sections = overrides.sections ?? BASE_SECTIONS;
  const dictionaries = overrides.dictionaries ?? makeDictionaries();
  write(root, 'package.json', JSON.stringify({ name: '@test/form-plugin', type: 'module' }, null, 2));
  write(root, 'dist/config.js', `export const Config = ${JSON.stringify(config, null, 2)};\n`);
  if (overrides.client !== false) {
    write(root, 'dist/client.js', clientBundle({ fields, tabs, sections, dictionaries }));
  }
  return root;
}

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
}

test('accepts matching built config, client bundle and dictionaries', () => {
  const root = fixture();
  const result = run(root, ['.']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^ok: 4 field\(s\) match the Config schema/u);
  const json = run(root, ['.', '--json']);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { ok: true, problems: [] });
});

test('reports a field that is not volatile in Config', () => {
  const config = baseConfig();
  delete config.dict.threshold.meta.volatile;
  const root = fixture({ config });
  const result = run(root, ['.']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^threshold: field-volatile field "threshold" is not marked \.volatile\(\) in Config/mu);
});

test('reports numeric min, max and step mismatches and a missing schema step', () => {
  const fields = baseFields();
  fields[1].min = 0.1;
  const root = fixture({ fields });
  const mismatch = run(root, ['.']);
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stdout, /^threshold: field-bounds field "threshold" min 0\.1 does not match schema min 0/mu);

  const config = baseConfig();
  delete config.dict.threshold.meta.step;
  const noStep = fixture({ config });
  const missing = run(noStep, ['.']);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /^threshold: field-bounds field "threshold" declares step 0\.01 but Config has no step/mu);
});

test('reports a boolean defaultValue that differs from the schema default', () => {
  const fields = baseFields();
  fields[0].defaultValue = false;
  const root = fixture({ fields });
  const result = run(root, ['.']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^enabled: field-default field "enabled" defaultValue false does not match schema default true/mu);
});

test('reports missing label keys, unequal locale key sets and bad locale ids', () => {
  const missingKey = fixture({ dictionaries: makeDictionaries((dicts) => { delete dicts.pt.tabMore; }) });
  const missing = run(missingKey, ['.']);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /^tabMore: locale-keys key "tabMore" is missing from locale "pt"/mu);
  assert.match(missing.stdout, /^tabs\.more: label tab label key "tabMore" is missing from locale "pt"/mu);

  const extraKey = fixture({ dictionaries: makeDictionaries((dicts) => { dicts.es.extra = 'sobrante'; }) });
  const extra = run(extraKey, ['.']);
  assert.equal(extra.status, 1);
  assert.match(extra.stdout, /^extra: locale-keys key "extra" in locale "es" is missing from locale "en"/mu);

  const badId = fixture({
    dictionaries: makeDictionaries((dicts) => {
      dicts['pt-BR'] = dicts.pt;
      delete dicts.pt;
    }),
  });
  const bad = run(badId, ['.']);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /^locales\.pt-BR: locale-ids unsupported locale id "pt-BR"; use the exact DSH locale id "pt"/mu);
  assert.match(bad.stdout, /^locales\.pt: locale-ids missing required dictionary "pt"/mu);
});

test('reports volatile schema paths that no FIELDS entry edits', () => {
  const config = baseConfig();
  config.dict.orphan = { type: 'number', meta: { min: 0, max: 1, step: 1, default: 0, volatile: true } };
  const root = fixture({ config });
  const result = run(root, ['.']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^orphan: volatile-unexposed schema path "orphan" is volatile but no FIELDS entry edits it/mu);
});

test('reads FIELDS and dictionaries from imported metadata modules', () => {
  const root = fixture({ client: false });
  const fields = baseFields();
  write(
    root,
    'metadata.mjs',
    `export default { FIELDS: ${JSON.stringify(fields)}, TABS: ${JSON.stringify(BASE_TABS)}, ` +
      `SECTIONS: ${JSON.stringify(BASE_SECTIONS)} };\n`,
  );
  write(root, 'locales.mjs', `export default ${JSON.stringify(makeDictionaries())};\n`);
  const result = run(root, ['.', '--fields', 'metadata.mjs', '--locales', 'locales.mjs']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^ok: 4 field\(s\)/mu);
});

test('--json reports problems with rule, path and message', () => {
  const config = baseConfig();
  config.dict.threshold.meta.volatile = false;
  const root = fixture({ config });
  const result = run(root, ['.', '--json']);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.ok, false);
  const problem = parsed.problems.find((item) => item.rule === 'field-volatile');
  assert.ok(problem, JSON.stringify(parsed));
  assert.equal(problem.path, 'threshold');
  assert.match(problem.message, /not marked \.volatile\(\)/u);
});

test('load and usage errors exit 2 with actionable messages', () => {
  const root = fixture();
  assert.equal(run(root, []).status, 2);
  assert.equal(run(root, ['.', '--nope']).status, 2);
  const missingConfig = run(root, ['.', '--config', 'missing.js']);
  assert.equal(missingConfig.status, 2);
  assert.match(missingConfig.stderr, /Config module not found/u);
  const missingClient = run(root, ['.', '--client', 'missing.js']);
  assert.equal(missingClient.status, 2);
  assert.match(missingClient.stderr, /client file not found/u);
  assert.equal(run(root, ['--help']).status, 0);

  const noClient = fixture({ client: false });
  const none = run(noClient, ['.']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no client metadata found/u);

  const noDictionaries = newRoot('nodict');
  write(noDictionaries, 'package.json', JSON.stringify({ name: '@test/nodict', type: 'module' }));
  write(noDictionaries, 'dist/config.js', `export const Config = ${JSON.stringify(baseConfig(), null, 2)};\n`);
  write(
    noDictionaries,
    'dist/client.js',
    'window.__ModuleLoader__.load({ id: "@test/nodict", factory(require) { return { helpers: { FIELDS: [] } }; } });\n',
  );
  const missingDicts = run(noDictionaries, ['.']);
  assert.equal(missingDicts.status, 2);
  assert.match(missingDicts.stderr, /no locale dictionaries found/u);
});
