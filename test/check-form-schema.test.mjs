import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { checkFormSchema } from '../skills/dsh-plugin-standards/scripts/form-schema/check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-form-schema.mjs');
const roots = [];
const LOCALES = ['en', 'pt', 'es', 'zh'];
const BASE_KEYS = [
  'enabled', 'threshold', 'model', 'nestedFlag', 'percent', 'thresholdHint',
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
    { key: 'enabled', path: ['enabled'], kind: 'boolean', unit: null, defaultValue: true, category: 'general', section: 'main' },
    {
      key: 'threshold',
      path: ['threshold'],
      kind: 'percent',
      unit: 'percent',
      min: 0,
      max: 1,
      step: 0.01,
      category: 'general',
      hintKey: 'thresholdHint',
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

function makeDictionariesFor(keys, mutate) {
  const dictionaries = {};
  for (const locale of LOCALES) {
    dictionaries[locale] = Object.fromEntries(keys.map((key) => [key, `${locale}:${key}`]));
  }
  if (mutate) mutate(dictionaries);
  return dictionaries;
}

function makeDictionaries(mutate) {
  return makeDictionariesFor(BASE_KEYS, mutate);
}

function dictionariesFor(fields, extraKeys = []) {
  const keys = new Set(extraKeys);
  for (const field of fields) {
    keys.add(field.labelKey ?? field.key);
    for (const name of ['descriptionKey', 'hintKey', 'unit']) {
      if (typeof field[name] === 'string' && field[name].length > 0) keys.add(field[name]);
    }
  }
  return makeDictionariesFor([...keys]);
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
  const tabs = 'tabs' in overrides ? overrides.tabs : BASE_TABS;
  const sections = 'sections' in overrides ? overrides.sections : BASE_SECTIONS;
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

test('accepts matching built config, client bundle, hintKey and section metadata', () => {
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
  assert.match(
    missing.stdout,
    /^threshold: field-bounds field "threshold" declares step 0\.01 but Config has no step; declare min, max and step on the schema number only \(on a string they limit length, on a union they are inert\)/mu,
  );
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
  assert.match(
    result.stdout,
    /^orphan: volatile-unexposed schema path "orphan" is volatile but no FIELDS entry edits it; add a FIELDS entry \(hidden: true when a custom block renders it\) or remove \.volatile\(\) from a legacy or internal field that can apply on the next mount/mu,
  );
});

test('checks numeric bounds only for numeric fields', () => {
  const config = {
    type: 'object',
    meta: { default: {} },
    dict: {
      title: { type: 'string', meta: { min: 0, max: 4096, step: 1, default: '', volatile: true } },
      notes: { type: 'string', meta: { default: '', volatile: true } },
      mode: { type: 'union', meta: { min: 0, max: 2, step: 1, default: 'a', volatile: true } },
      score: { type: 'number', meta: { min: 0, max: 10, step: 0.5, default: 5, volatile: true } },
      count: { type: 'number', meta: { min: 0, max: 100, step: 1, default: 10, volatile: true } },
      flag: { type: 'boolean', meta: { default: true, volatile: true } },
      untypedNumeric: { meta: { min: 0, max: 1, step: 0.1, default: 0.5, volatile: true } },
      untypedCount: { meta: { min: 0, max: 5, step: 1, default: 1, volatile: true } },
      untypedText: { meta: { default: '', volatile: true } },
      untypedPolicy: { meta: { default: 'a', volatile: true } },
      plainText: { type: 'string', meta: { default: '', volatile: true } },
      plainArea: { type: 'string', meta: { default: '', volatile: true } },
      plainSelect: { type: 'union', meta: { default: 'a', volatile: true } },
    },
  };
  const fields = [
    { key: 'title', path: ['title'], kind: 'text', unit: null },
    { key: 'notes', path: ['notes'], kind: 'area', unit: null, min: 0, max: 50000, step: 1 },
    { key: 'mode', path: ['mode'], kind: 'select', unit: null, min: 0, max: 3, step: 1 },
    { key: 'score', path: ['score'], kind: 'score', unit: null, min: 0, max: 10, step: 0.5 },
    { key: 'count', path: ['count'], kind: 'number', unit: null, min: 0, max: 100, step: 1 },
    { key: 'flag', path: ['flag'], kind: 'boolean', unit: null, defaultValue: true },
    { key: 'untypedNumeric', path: ['untypedNumeric'], kind: 'range', unit: null, numeric: true, min: 0, max: 1, step: 0.1 },
    { key: 'untypedCount', path: ['untypedCount'], kind: 'count', unit: null, min: 0, max: 5, step: 1 },
    { key: 'untypedText', path: ['untypedText'], kind: 'text', unit: null, min: 0, max: 1, step: 1 },
    { key: 'untypedPolicy', path: ['untypedPolicy'], kind: 'policy', unit: null },
    { key: 'plainText', path: ['plainText'], kind: 'text', unit: null },
    { key: 'plainArea', path: ['plainArea'], kind: 'area', unit: null },
    { key: 'plainSelect', path: ['plainSelect'], kind: 'select', unit: null },
  ];
  const root = fixture({ config, fields, tabs: [], sections: [], dictionaries: dictionariesFor(fields) });
  const result = run(root, ['.']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^ok: 13 field\(s\)/mu);

  const broken = JSON.parse(JSON.stringify(fields));
  broken[3].max = 11;
  broken[6].step = 0.2;
  broken[7].min = 1;
  const mismatchRoot = fixture({ config, fields: broken, tabs: [], sections: [], dictionaries: dictionariesFor(broken) });
  const mismatch = run(mismatchRoot, ['.']);
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stdout, /^score: field-bounds field "score" max 11 does not match schema max 10/mu);
  assert.match(mismatch.stdout, /^untypedNumeric: field-bounds field "untypedNumeric" step 0\.2 does not match schema step 0\.1/mu);
  assert.match(mismatch.stdout, /^untypedCount: field-bounds field "untypedCount" min 1 does not match schema min 0/mu);
});

test('validates hintKey values in every locale', () => {
  const missing = fixture({ dictionaries: makeDictionaries((dicts) => { delete dicts.pt.thresholdHint; }) });
  const missingResult = run(missing, ['.']);
  assert.equal(missingResult.status, 1);
  assert.match(missingResult.stdout, /^threshold: label field "threshold" hint key "thresholdHint" is missing from locale "pt"/mu);

  const fields = baseFields();
  fields[1].hintKey = '';
  const empty = fixture({ fields });
  const emptyResult = run(empty, ['.']);
  assert.equal(emptyResult.status, 1);
  assert.match(emptyResult.stdout, /^threshold: label field "threshold" hint key must be a non-empty string/mu);
});

test('reports unknown, undeclared and unused field sections', () => {
  const fields = baseFields();
  fields[0].section = 'missing';
  const unknown = fixture({ fields });
  const unknownResult = run(unknown, ['.']);
  assert.equal(unknownResult.status, 1);
  assert.match(unknownResult.stdout, /^enabled: field-section field "enabled" section "missing" is not declared in SECTIONS/mu);

  const noSections = fixture({ sections: undefined });
  const noSectionsResult = run(noSections, ['.']);
  assert.equal(noSectionsResult.status, 1);
  assert.match(
    noSectionsResult.stdout,
    /^enabled: field-section field "enabled" section "main" has no SECTIONS export; declare SECTIONS with key "main"/mu,
  );

  const dictionaries = makeDictionaries((dicts) => {
    for (const locale of LOCALES) dicts[locale].sectionExtra = `${locale}:sectionExtra`;
  });
  const sections = [...BASE_SECTIONS, { key: 'extra', labelKey: 'sectionExtra' }];
  const unused = fixture({ sections, dictionaries });
  const unusedResult = run(unused, ['.']);
  assert.equal(unusedResult.status, 1);
  assert.match(unusedResult.stdout, /^sections\.extra: section-unused section "extra" is declared in SECTIONS but no field uses it/mu);

  const badShape = fixture({ sections: [{ key: '', labelKey: 'sectionMain' }, { key: 'main', labelKey: '' }] });
  const badShapeResult = run(badShape, ['.']);
  assert.equal(badShapeResult.status, 1);
  assert.match(badShapeResult.stdout, /^sections\.0: label section descriptor needs a non-empty string key/mu);
  assert.match(badShapeResult.stdout, /^sections\.main: label section descriptor needs a string labelKey/mu);
});

test('reports a malformed SECTIONS value without cascading field-section problems', () => {
  const result = checkFormSchema({
    config: baseConfig(),
    fields: baseFields(),
    tabs: BASE_TABS,
    sections: 'main',
    dictionaries: makeDictionaries(),
  });
  assert.equal(result.ok, false);
  assert.equal(result.problems.filter((problem) => problem.rule === 'field-section').length, 0);
  assert.ok(result.problems.some((problem) => problem.rule === 'label' && problem.path === 'SECTIONS'));
});

test('accepts an options tab with sectioned switches and hint text', () => {
  const config = {
    type: 'object',
    meta: { default: {} },
    dict: {
      enabled: { type: 'boolean', meta: { default: false, volatile: true } },
      mediaInGroups: { type: 'boolean', meta: { default: true, volatile: true } },
      routesText: { type: 'string', meta: { default: '', volatile: true } },
    },
  };
  const fields = [
    {
      key: 'enabled',
      path: ['enabled'],
      kind: 'boolean',
      labelKey: 'enabled',
      defaultValue: false,
      tab: 'options',
      section: 'channel',
    },
    {
      key: 'mediaInGroups',
      path: ['mediaInGroups'],
      kind: 'boolean',
      labelKey: 'media',
      hintKey: 'mediaHint',
      defaultValue: true,
      tab: 'options',
      section: 'groups',
    },
    { key: 'routesText', path: ['routesText'], kind: 'area', labelKey: 'routes', hintKey: 'routesHint', tab: 'channel' },
  ];
  const tabs = [
    { value: 'channel', labelKey: 'tabChannel' },
    { value: 'options', labelKey: 'tabOptions' },
  ];
  const sections = [
    { key: 'channel', labelKey: 'sectionChannel' },
    { key: 'groups', labelKey: 'sectionGroups' },
  ];
  const dictionaries = dictionariesFor(fields, ['tabChannel', 'tabOptions', 'sectionChannel', 'sectionGroups']);
  const root = fixture({ config, fields, tabs, sections, dictionaries });
  const result = run(root, ['.']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^ok: 3 field\(s\)/mu);
});

test('accepts a non-volatile legacy field and a hidden volatile FIELDS entry', () => {
  const config = baseConfig();
  config.dict.legacy = { type: 'string', meta: { default: '' } };
  config.dict.defaultModel = { type: 'string', meta: { default: '', volatile: true } };
  const fields = baseFields();
  fields.push({ key: 'defaultModel', path: ['defaultModel'], kind: 'text', unit: null, hidden: true, category: 'general' });
  const dictionaries = makeDictionaries((dicts) => {
    for (const locale of LOCALES) dicts[locale].defaultModel = `${locale}:defaultModel`;
  });
  const root = fixture({ config, fields, dictionaries });
  const result = run(root, ['.']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /^ok: 5 field\(s\)/mu);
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
