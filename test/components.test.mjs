import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterOptions as filterSingle } from '../skills/dsh-plugin-standards/assets/searchable-select.js';
import { filterOptions as filterMulti } from '../skills/dsh-plugin-standards/assets/searchable-multi-select.js';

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
