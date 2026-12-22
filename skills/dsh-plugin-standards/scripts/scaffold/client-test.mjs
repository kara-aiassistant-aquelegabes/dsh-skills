/**
 * Starter client test detection and rendering for the TypeScript scaffold.
 *
 * Reads primitive imports, slot registrations and exported inject lists from
 * a client entry and renders the starter test emitted next to the harness.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Harness copy emitted next to the starter client test. */
export const CLIENT_HARNESS_PATH = 'test/client-harness.ts';

/** Starter client bundle test emitted by --write when absent. */
export const CLIENT_TEST_PATH = 'test/client.test.ts';

/** Primitive names stubbed by the harness when detection finds none. */
export const DEFAULT_PRIMITIVE_NAMES = ['SegmentedTabs', 'Menu', 'Switch', 'Checkbox', 'Input', 'Button'];

/** Asset path of the client test harness copied into the plugin. */
export const HARNESS_ASSET = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../assets/client-test-harness.ts',
);

const PRIMITIVES_SPECIFIER = '@deepseek-ai/dsh-client-ui-primitives/client';

/**
 * Detect the native primitive names a client entry imports.
 *
 * Reads named imports (including multiline ones) from
 * '@deepseek-ai/dsh-client-ui-primitives/client'; an `as` alias resolves to
 * the imported name the harness must stub. Falls back to the harness default
 * names when the entry text is missing or imports nothing from that module.
 *
 * @param {string|undefined} entryText - client entry source, when it exists.
 * @returns {string[]}
 */
export function detectClientPrimitives(entryText) {
  if (typeof entryText !== 'string' || entryText === '') return [...DEFAULT_PRIMITIVE_NAMES];
  const names = [];
  const pattern = new RegExp(
    `import\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*(['"])${PRIMITIVES_SPECIFIER.replaceAll('/', '\\/')}\\2`,
    'gu',
  );
  for (const match of entryText.matchAll(pattern)) {
    const inner = match[1].replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/[^\n]*/gu, '');
    for (const part of inner.split(',')) {
      const token = part.trim().replace(/^type\s+/u, '');
      const name = token.match(/^([A-Za-z_$][\w$]*)(?:\s+as\s+[A-Za-z_$][\w$]*)?$/u)?.[1];
      if (name !== undefined && !names.includes(name)) names.push(name);
    }
  }
  return names.length > 0 ? names : [...DEFAULT_PRIMITIVE_NAMES];
}

/** String constants declared in the entry, for resolving option identifiers. */
function entryConstants(entryText) {
  const constants = new Map();
  const pattern = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?:\s*:\s*[^=;\n]+)?=\s*(?:'([^'\n]*)'|"([^"\n]*)")/gu;
  for (const match of entryText.matchAll(pattern)) {
    constants.set(match[1], match[2] ?? match[3]);
  }
  return constants;
}

/** Read one literal string field from a slots.register options object. */
function fieldValue(optionsText, field, constants) {
  const pattern = new RegExp(String.raw`\b${field}\s*:\s*(?:'([^'\n]*)'|"([^"\n]*)"|` + '`([^`\\n]*)`' + String.raw`|([A-Za-z_$][\w$.]*))`, 'u');
  const match = optionsText.match(pattern);
  if (!match) return undefined;
  const literal = match[1] ?? match[2] ?? (match[3]?.includes('${') ? undefined : match[3]);
  if (literal !== undefined) return { kind: 'literal', value: literal };
  const identifier = match[4];
  const resolved = identifier === undefined ? undefined : constants.get(identifier.split('.').pop());
  return resolved === undefined ? { kind: 'dynamic' } : { kind: 'literal', value: resolved };
}

/** Slice the balanced object starting at the opening brace at `start`. */
function objectAt(text, start) {
  let depth = 0;
  let quote = '';
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (quote !== '') {
      if (char === '\\') index += 1;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
    } else if (char === '/' && text[index + 1] === '*') {
      const end = text.indexOf('*/', index + 2);
      index = end === -1 ? text.length : end + 1;
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char;
    } else if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return text.slice(start);
}

/** Detect slots.register options, inject calls and the exported inject list. */
function detectClientRegistrations(entryText) {
  const constants = entryConstants(entryText);
  const slots = [];
  for (const match of entryText.matchAll(/slots\s*\.\s*register\s*\(/gu)) {
    let cursor = match.index + match[0].length;
    while (cursor < entryText.length && /\s/u.test(entryText[cursor])) cursor += 1;
    if (entryText[cursor] !== '{') {
      slots.push({ ambiguous: true, hasFieldToken: false });
      continue;
    }
    const optionsText = objectAt(entryText, cursor);
    const name = fieldValue(optionsText, 'name', constants);
    const id = fieldValue(optionsText, 'id', constants);
    const key = fieldValue(optionsText, 'key', constants);
    const both = id !== undefined && key !== undefined;
    const chosen = both ? (id.kind === 'literal' ? { field: 'id', info: id } : { field: 'key', info: key }) : id !== undefined
      ? { field: 'id', info: id }
      : key !== undefined ? { field: 'key', info: key } : undefined;
    slots.push({
      name: name?.kind === 'literal' ? name.value : undefined,
      field: chosen?.field,
      value: chosen?.info.kind === 'literal' ? chosen.info.value : undefined,
      ambiguous: both || chosen?.info.kind !== 'literal',
      hasFieldToken: id !== undefined || key !== undefined,
    });
  }
  let injectNames = [];
  let injectDynamic = false;
  const injectPattern = /slots\s*\.\s*inject\s*\(\s*(?:'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`|([A-Za-z_$][\w$.]*))/gu;
  for (const match of entryText.matchAll(injectPattern)) {
    const literal = match[1] ?? match[2] ?? (match[3]?.includes('${') ? undefined : match[3]);
    const value = literal ?? constants.get(match[4]?.split('.').pop() ?? '');
    if (value === undefined) {
      injectDynamic = true;
      break;
    }
    injectNames = [...injectNames, value];
  }
  if (injectDynamic) injectNames = undefined;
  let exportedInject;
  const exported = entryText.match(/\bexport\s+const\s+inject(?:\s*:\s*[^=;\n]+)?\s*=\s*\[([^\]]*)\]/u);
  if (exported) {
    const literals = [...exported[1].matchAll(/'([^'\n]*)'|"([^"\n]*)"/gu)].map((m) => m[1] ?? m[2]);
    if (literals.length > 0 || exported[1].trim() === '') exportedInject = literals;
  }
  return { slots, injectNames, exportedInject };
}

/** Render the starter client bundle test for one package id. */
export function renderClientTest({ id, entry, entryText }) {
  const literalList = (values) => `[${values.map((value) => JSON.stringify(value)).join(', ')}]`;
  const detected = typeof entryText === 'string' && entryText !== '';
  const primitiveNames = detectClientPrimitives(entryText);
  const registrations = detected ? detectClientRegistrations(entryText) : { slots: [], injectNames: undefined, exportedInject: undefined };
  const canDetectPrimitives = detected && primitiveNames.some((name) => !DEFAULT_PRIMITIVE_NAMES.includes(name) || entryText.includes(PRIMITIVES_SPECIFIER));
  const lines = [
    '/**',
    ' * Starter client bundle test generated by init-ts-plugin --write.',
    ' *',
    ' * This file is emitted only when absent, so edits here survive a rerun.',
    ' * The canonical test script runs test/*.test.ts; a preserved custom',
    ' * scripts.test may not, so keep its glob pointed at this file.',
    ' */',
    "import assert from 'node:assert/strict';",
    "import { test } from 'node:test';",
    "import { applyClient, loadClient } from './client-harness.ts';",
    '',
  ];
  if (canDetectPrimitives) {
    lines.push(
      `// Primitive names detected from ${entry} imports of '${PRIMITIVES_SPECIFIER}'.`,
      '// Extend this list with any primitive the bundle imports beyond these names.',
    );
  } else if (detected) {
    lines.push(
      `// No '${PRIMITIVES_SPECIFIER}' import was detected in ${entry}; these are the harness default names.`,
      `// Extend primitiveNames with the names ${entry} imports from '${PRIMITIVES_SPECIFIER}'.`,
    );
  } else {
    lines.push(
      `// No entry was found at scaffold time (expected ${entry}); these are the harness default names.`,
      `// Extend primitiveNames with the names ${entry} imports from '${PRIMITIVES_SPECIFIER}'.`,
    );
  }
  lines.push(
    `const primitiveNames = ${literalList(primitiveNames)};`,
    '',
    "test('bundle registration, inject list and slot registrations', () => {",
    '  const client = loadClient({ primitiveNames });',
    `  assert.equal(client.registration.id, ${JSON.stringify(id)});`,
  );
  if (registrations.exportedInject !== undefined) {
    lines.push(`  assert.deepEqual(client.module.inject, ${literalList(registrations.exportedInject)});`);
  }
  lines.push('  const applied = applyClient(client.module);');
  if (registrations.injectNames !== undefined) {
    lines.push(`  assert.deepEqual(applied.slotInjectNames, ${literalList(registrations.injectNames)});`);
  } else if (detected) {
    lines.push('  // Slot inject calls could not be fully detected; check applied.slotInjectNames.');
  }
  if (registrations.slots.length > 0) {
    lines.push(`  assert.equal(applied.registrations.length, ${registrations.slots.length});`);
    registrations.slots.forEach((slot, index) => {
      const variable = `slot${index}`;
      lines.push(`  const ${variable} = applied.registrations[${index}];`);
      lines.push(`  assert.ok(${variable}, 'slot ${index} must register');`);
      if (slot.name !== undefined) {
        lines.push(`  assert.equal(${variable}.options.name, ${JSON.stringify(slot.name)});`);
      } else {
        lines.push(`  assert.equal(typeof ${variable}.options.name, 'string');`);
      }
      if (slot.ambiguous) {
        lines.push('  // Ambiguous in the entry: this slot is keyed by id or key; check the capture.');
      }
      if (slot.field !== undefined && slot.value !== undefined) {
        lines.push(`  assert.equal(${variable}.options.${slot.field}, ${JSON.stringify(slot.value)});`);
      } else if (slot.field !== undefined) {
        lines.push(`  assert.equal(typeof ${variable}.options.${slot.field}, 'string');`);
        lines.push(`  assert.ok(${variable}.options.${slot.field} !== '');`);
      } else if (slot.hasFieldToken) {
        lines.push(`  const field${index} = ${variable}.options.id ?? ${variable}.options.key;`);
        lines.push(`  assert.ok(typeof field${index} === 'string' && field${index} !== '');`);
      }
    });
  } else {
    lines.push(
      '  // No slots.register call was detected at scaffold time; assert the captured',
      '  // registrations (name plus id or key) here as the client grows.',
      '  for (const registration of applied.registrations) {',
      "    assert.equal(typeof registration.options.name, 'string');",
      "    assert.ok(registration.options.name !== '');",
      '    const keyOrId = registration.options.id ?? registration.options.key;',
      "    if (keyOrId !== undefined) assert.ok(keyOrId !== '');",
      '  }',
    );
  }
  lines.push('});', '');
  return `${lines.join('\n')}`;
}
