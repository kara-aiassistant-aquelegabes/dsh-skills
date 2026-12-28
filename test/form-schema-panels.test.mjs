import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { checkFormSchema } from '../skills/dsh-plugin-standards/scripts/form-schema/check.mjs';
import {
  BASE_SECTIONS,
  BASE_TABS,
  baseConfig,
  baseFields,
  checkProblems,
  cleanupRoots,
  dictionariesFor,
  makeDictionaries,
} from './form-schema-fixtures.mjs';

after(cleanupRoots);

test('reports multiple field categories without TABS as tabs-missing', () => {
  for (const tabs of [undefined, []]) {
    const problems = checkProblems({ tabs });
    const missing = problems.filter((problem) => problem.rule === 'tabs-missing');
    assert.deepEqual(missing, [
      {
        rule: 'tabs-missing',
        path: 'page',
        message:
          'fields declare categories "general" and "more" but no TABS is exported; ' +
          'export TABS with one tab per category or use one category',
      },
    ]);
    assert.equal(problems.filter((problem) => problem.rule === 'field-category').length, 0);
  }
});

test('accepts one category without TABS and hidden fields that use a tab', () => {
  const singleFields = baseFields().map((field) => ({ ...field, category: 'general' }));
  for (const tabs of [undefined, []]) {
    const result = checkFormSchema({
      config: baseConfig(),
      fields: singleFields,
      tabs,
      sections: BASE_SECTIONS,
      dictionaries: makeDictionaries(),
    });
    assert.equal(result.ok, true, JSON.stringify(result.problems));
  }

  const config = baseConfig();
  config.dict.hiddenModel = { type: 'string', meta: { default: '', volatile: true } };
  const fields = baseFields().map((field) => ({ ...field, category: 'general' }));
  fields.push({
    key: 'hiddenModel',
    path: ['hiddenModel'],
    kind: 'text',
    unit: null,
    hidden: true,
    category: 'more',
  });
  const dictionaries = dictionariesFor(fields, ['tabGeneral', 'tabMore', 'sectionMain', 'modelSame']);
  const hidden = checkFormSchema({
    config,
    fields,
    tabs: BASE_TABS,
    sections: BASE_SECTIONS,
    dictionaries,
  });
  assert.equal(hidden.ok, true, JSON.stringify(hidden.problems));
});

test('reports malformed, single and duplicated TABS descriptors', () => {
  const missingPanelId = BASE_TABS.map((tab, index) =>
    index === 0 ? { value: tab.value, labelKey: tab.labelKey, id: tab.id } : tab,
  );
  const malformed = checkProblems({ tabs: missingPanelId }).filter((problem) => problem.rule === 'tab-shape');
  assert.deepEqual(malformed, [
    {
      rule: 'tab-shape',
      path: 'tabs.general',
      message: 'tab descriptor needs non-empty value, labelKey, id and panelId',
    },
  ]);

  const singleFields = baseFields().map((field) => ({ ...field, category: 'general' }));
  const single = checkProblems({ fields: singleFields, tabs: [BASE_TABS[0]] }).filter(
    (problem) => problem.rule === 'tab-shape',
  );
  assert.deepEqual(single, [
    {
      rule: 'tab-shape',
      path: 'tabs.general',
      message:
        'TABS has one tab; a single-category page omits TABS and a multi-category page needs at least two tabs',
    },
  ]);

  const duplicated = [
    BASE_TABS[0],
    { ...BASE_TABS[0], id: 'tab-general-2', panelId: 'panel-general-2' },
    BASE_TABS[1],
  ];
  const duplicates = checkProblems({ tabs: duplicated }).filter((problem) => problem.rule === 'tab-shape');
  assert.deepEqual(duplicates, [
    {
      rule: 'tab-shape',
      path: 'tabs.general',
      message: 'tab value "general" is duplicated; TABS values must be unique',
    },
  ]);

  const notArray = checkProblems({ tabs: 'general' }).filter((problem) => problem.rule === 'tab-shape');
  assert.deepEqual(notArray, [
    { rule: 'tab-shape', path: 'TABS', message: 'TABS must be an array of tab descriptors' },
  ]);
});

test('reports unknown and missing field panels', () => {
  const unknownCategory = baseFields();
  unknownCategory[0].category = 'ghost';
  const categoryProblems = checkProblems({ fields: unknownCategory }).filter(
    (problem) => problem.rule === 'field-category',
  );
  assert.deepEqual(categoryProblems, [
    {
      rule: 'field-category',
      path: 'enabled',
      message: 'field "enabled" category "ghost" is not declared in TABS',
    },
  ]);

  const unknownTab = baseFields();
  delete unknownTab[0].category;
  unknownTab[0].tab = 'ghost';
  const tabProblems = checkProblems({ fields: unknownTab }).filter((problem) => problem.rule === 'field-category');
  assert.deepEqual(tabProblems, [
    {
      rule: 'field-category',
      path: 'enabled',
      message: 'field "enabled" tab "ghost" is not declared in TABS',
    },
  ]);

  const missingPanel = baseFields();
  delete missingPanel[0].category;
  const missingProblems = checkProblems({ fields: missingPanel }).filter(
    (problem) => problem.rule === 'field-category',
  );
  assert.deepEqual(missingProblems, [
    {
      rule: 'field-category',
      path: 'enabled',
      message:
        'field "enabled" has no tab or category; every FIELDS descriptor must name its panel with tab or category',
    },
  ]);
});

test('requires tab and category to agree and accepts a matching alias', () => {
  const conflicting = baseFields();
  conflicting[0].tab = 'more';
  const problems = checkProblems({ fields: conflicting }).filter((problem) => problem.rule === 'field-category');
  assert.deepEqual(problems, [
    {
      rule: 'field-category',
      path: 'enabled',
      message: 'field "enabled" tab "more" and category "general" disagree; use the same value',
    },
  ]);

  const aliased = baseFields();
  aliased[0].tab = 'general';
  const result = checkFormSchema({
    config: baseConfig(),
    fields: aliased,
    tabs: BASE_TABS,
    sections: BASE_SECTIONS,
    dictionaries: makeDictionaries(),
  });
  assert.equal(result.ok, true, JSON.stringify(result.problems));
});

test('reports a declared tab that no field uses', () => {
  const fields = baseFields().map((field) => ({ ...field, category: 'general' }));
  const problems = checkProblems({ fields });
  assert.deepEqual(problems, [
    {
      rule: 'tab-unused',
      path: 'tabs.more',
      message: 'tab "more" is declared in TABS but no field uses it',
    },
  ]);
});
