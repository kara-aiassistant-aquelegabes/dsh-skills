import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFormSchema } from '../skills/dsh-plugin-standards/scripts/form-schema/check.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCRIPT = path.join(ROOT, 'skills/dsh-plugin-standards/scripts/check-form-schema.mjs');
export const LOCALES = ['en', 'pt', 'es', 'zh'];
export const BASE_KEYS = [
  'enabled', 'threshold', 'model', 'nestedFlag', 'percent', 'thresholdHint',
  'thresholdDescription', 'tabGeneral', 'tabMore', 'sectionMain', 'modelSame',
];

const roots = [];

export function cleanupRoots() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

export function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

export function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `form-schema-${name}-`));
  roots.push(root);
  return root;
}

export function baseConfig() {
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

export function baseFields() {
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
    { key: 'nestedFlag', path: ['nested', 'flag'], kind: 'boolean', unit: null, defaultValue: false, category: 'more' },
  ];
}

export const BASE_TABS = [
  { value: 'general', labelKey: 'tabGeneral', id: 'tab-general', panelId: 'panel-general' },
  { value: 'more', labelKey: 'tabMore', id: 'tab-more', panelId: 'panel-more' },
];
export const BASE_SECTIONS = [{ key: 'main', labelKey: 'sectionMain' }];

export function makeDictionariesFor(keys, mutate) {
  const dictionaries = {};
  for (const locale of LOCALES) {
    dictionaries[locale] = Object.fromEntries(keys.map((key) => [key, `${locale}:${key}`]));
  }
  if (mutate) mutate(dictionaries);
  return dictionaries;
}

export function makeDictionaries(mutate) {
  return makeDictionariesFor(BASE_KEYS, mutate);
}

export function dictionariesFor(fields, extraKeys = []) {
  const keys = new Set(extraKeys);
  for (const field of fields) {
    keys.add(field.labelKey ?? field.key);
    for (const name of ['descriptionKey', 'hintKey', 'unit']) {
      if (typeof field[name] === 'string' && field[name].length > 0) keys.add(field[name]);
    }
  }
  return makeDictionariesFor([...keys]);
}

export function checkProblems(overrides = {}) {
  const result = checkFormSchema({
    config: baseConfig(),
    fields: baseFields(),
    tabs: BASE_TABS,
    sections: BASE_SECTIONS,
    dictionaries: makeDictionaries(),
    ...overrides,
  });
  return result.problems;
}

export function clientBundle({ fields, tabs, sections, dictionaries }) {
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

export function fixture(overrides = {}) {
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

export function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' });
}
