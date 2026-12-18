import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createResizableLog } from '../skills/dsh-plugin-standards/assets/resizable-log.js';
import {
  createSearchableMultiSelect,
  filterOptions as filterMulti,
} from '../skills/dsh-plugin-standards/assets/searchable-multi-select.js';
import {
  createSearchableSelect,
  filterOptions as filterSingle,
} from '../skills/dsh-plugin-standards/assets/searchable-select.js';
import { scanRawControls } from '../skills/dsh-plugin-standards/scripts/audit/text.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(projectRoot, 'skills', 'dsh-plugin-standards', 'assets');

const options = [
  { value: 'apple', label: 'Apple' },
  { value: 'banana', label: 'Banana' },
  { value: 'pêssego', label: 'Pêssego' },
];

for (const [name, filterOptions] of [['single', filterSingle], ['multi', filterMulti]]) {
  test(`${name} select returns every option for an empty query`, () => {
    assert.deepEqual(filterOptions(options, ''), options);
  });

  test(`${name} select matches case-insensitively`, () => {
    assert.deepEqual(
      filterOptions(options, 'BAN').map((option) => option.value),
      ['banana'],
    );
  });

  test(`${name} select ignores diacritics`, () => {
    assert.deepEqual(
      filterOptions(options, 'pessego').map((option) => option.value),
      ['pêssego'],
    );
  });
}

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
  });
}

test('every asset file is free of raw select, button and input controls', () => {
  const files = listFiles(assetsDir).sort();
  assert.ok(files.length >= 4, 'expected the shipped component assets');
  for (const file of files) {
    assert.deepEqual(
      scanRawControls(readFileSync(file, 'utf8')),
      [],
      `raw control found in ${path.relative(projectRoot, file)}`,
    );
  }
});

function ButtonStub() {}
function MenuStub() {}
function InputStub() {}
function CheckboxStub() {}

function createReact(states = []) {
  let stateIndex = 0;
  return {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat() };
    },
    useState(initial) {
      const forced = states[stateIndex];
      const value =
        forced === undefined ? (typeof initial === 'function' ? initial() : initial) : forced;
      stateIndex += 1;
      return [value, () => {}];
    },
    useEffect() {},
    useRef() {
      return { current: null };
    },
  };
}

function collectElements(tree) {
  const found = [];
  const seen = new Set();
  function visit(value) {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (
      Object.hasOwn(value, 'type') &&
      Object.hasOwn(value, 'props') &&
      Object.hasOwn(value, 'children')
    ) {
      found.push(value);
    }
    for (const child of Object.values(value)) visit(child);
  }
  visit(tree);
  return found;
}

function rawControlElements(tree) {
  return collectElements(tree).filter(
    (element) =>
      typeof element.type === 'string' && ['select', 'button', 'input'].includes(element.type),
  );
}

function buttonsOf(tree) {
  return collectElements(tree).filter((element) => element.type === ButtonStub);
}

const singleProps = {
  label: 'Model',
  value: 'apple',
  options,
  onChange: () => {},
  placeholder: 'Choose a model',
  searchLabel: 'Search models',
  emptyMessage: 'No matches',
  clearLabel: 'Clear search',
};

test('single select renders its trigger with the provided Button stub', () => {
  const React = createReact([true, '']);
  const SearchableSelect = createSearchableSelect({ React, Menu: MenuStub, Button: ButtonStub });
  const tree = SearchableSelect(singleProps);
  const buttons = buttonsOf(tree);
  assert.equal(buttons.length, 1);
  const [trigger] = buttons;
  assert.equal(trigger.props.variant, 'outline');
  assert.equal(trigger.props['aria-label'], 'Model');
  assert.equal(trigger.props['aria-haspopup'], 'menu');
  assert.equal(trigger.props['aria-expanded'], true);
  assert.equal(trigger.props.disabled, false);
  assert.equal(typeof trigger.props.onClick, 'function');
  assert.ok(trigger.props.style);
  assert.deepEqual(trigger.children, ['Apple']);
  const menus = collectElements(tree).filter((element) => element.type === MenuStub);
  assert.equal(menus.length, 1);
  assert.equal(menus[0].props.anchor, trigger);
  assert.deepEqual(rawControlElements(tree), []);
});

const multiProps = {
  label: 'Models',
  values: ['apple'],
  options,
  onChange: () => {},
  summary: (selected) => selected.map((option) => option.label).join(', '),
  placeholder: 'Choose models',
  searchLabel: 'Search models',
  emptyMessage: 'No matches',
  clearLabel: 'Clear selection',
};

test('multi select renders its trigger with the provided Button stub', () => {
  const React = createReact([false, '']);
  const SearchableMultiSelect = createSearchableMultiSelect({
    React,
    Input: InputStub,
    Checkbox: CheckboxStub,
    Button: ButtonStub,
  });
  const tree = SearchableMultiSelect(multiProps);
  const buttons = buttonsOf(tree);
  assert.equal(buttons.length, 1);
  const [trigger] = buttons;
  assert.equal(trigger.props.variant, 'outline');
  assert.equal(trigger.props['aria-label'], 'Models');
  assert.equal(trigger.props['aria-haspopup'], 'true');
  assert.equal(trigger.props['aria-expanded'], false);
  assert.equal(trigger.props.disabled, false);
  assert.equal(typeof trigger.props.onClick, 'function');
  assert.ok(trigger.props.style);
  assert.deepEqual(trigger.children, ['Apple']);
  assert.deepEqual(rawControlElements(tree), []);
});

test('multi select renders trigger and clear action with the provided Button stub', () => {
  const changes = [];
  const React = createReact([true, '']);
  const SearchableMultiSelect = createSearchableMultiSelect({
    React,
    Input: InputStub,
    Checkbox: CheckboxStub,
    Button: ButtonStub,
  });
  const tree = SearchableMultiSelect({ ...multiProps, onChange: (next) => changes.push(next) });
  const elements = collectElements(tree);
  const buttons = buttonsOf(tree);
  assert.equal(buttons.length, 2);
  const [trigger, clear] = buttons;
  assert.equal(trigger.props.variant, 'outline');
  assert.equal(clear.props.variant, 'ghost');
  assert.equal(clear.props.disabled, false);
  assert.equal(typeof clear.props.onClick, 'function');
  assert.ok(clear.props.style);
  assert.deepEqual(clear.children, ['Clear selection']);
  assert.equal(elements.filter((element) => element.type === InputStub).length, 1);
  assert.equal(elements.filter((element) => element.type === CheckboxStub).length, options.length);
  clear.props.onClick();
  assert.deepEqual(changes, [[]]);
  assert.deepEqual(rawControlElements(tree), []);

  const EmptySelect = createSearchableMultiSelect({
    React: createReact([true, '']),
    Input: InputStub,
    Checkbox: CheckboxStub,
    Button: ButtonStub,
  });
  const emptyButtons = buttonsOf(EmptySelect({ ...multiProps, values: [] }));
  assert.equal(emptyButtons[0].props.variant, 'outline');
  assert.deepEqual(emptyButtons[0].children, ['Choose models']);
  assert.equal(emptyButtons[1].props.variant, 'ghost');
  assert.equal(emptyButtons[1].props.disabled, true);
});

test('resizable log renders both height actions with the provided Button stub', () => {
  const ResizableLog = createResizableLog({ React: createReact([240]), Button: ButtonStub });
  const tree = ResizableLog({
    text: 'first line',
    label: 'Log',
    growLabel: 'Taller',
    shrinkLabel: 'Shorter',
  });
  const elements = collectElements(tree);
  const buttons = buttonsOf(tree);
  assert.equal(buttons.length, 2);
  const [shrink, grow] = buttons;
  assert.equal(shrink.props.variant, 'ghost');
  assert.equal(shrink.props['aria-label'], 'Shorter');
  assert.equal(shrink.props.title, 'Shorter');
  assert.equal(shrink.props.disabled, false);
  assert.equal(typeof shrink.props.onClick, 'function');
  assert.ok(shrink.props.style);
  assert.deepEqual(shrink.children, ['−']);
  assert.equal(grow.props.variant, 'ghost');
  assert.equal(grow.props['aria-label'], 'Taller');
  assert.equal(grow.props.title, 'Taller');
  assert.equal(grow.props.disabled, false);
  assert.equal(typeof grow.props.onClick, 'function');
  assert.ok(grow.props.style);
  assert.deepEqual(grow.children, ['+']);
  assert.equal(elements.filter((element) => element.type === 'textarea').length, 1);
  assert.deepEqual(rawControlElements(tree), []);

  const AtMin = createResizableLog({ React: createReact([120]), Button: ButtonStub });
  const atMinButtons = buttonsOf(
    AtMin({ text: '', label: 'Log', growLabel: 'Taller', shrinkLabel: 'Shorter' }),
  );
  assert.equal(atMinButtons[0].props.disabled, true);
  assert.equal(atMinButtons[1].props.disabled, false);

  const AtMax = createResizableLog({ React: createReact([600]), Button: ButtonStub });
  const atMaxButtons = buttonsOf(
    AtMax({ text: '', label: 'Log', growLabel: 'Taller', shrinkLabel: 'Shorter' }),
  );
  assert.equal(atMaxButtons[0].props.disabled, false);
  assert.equal(atMaxButtons[1].props.disabled, true);
});
