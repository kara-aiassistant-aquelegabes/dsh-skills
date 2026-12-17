/**
 * Pure checks comparing a plugin's client form metadata with its Host Config
 * schema and its locale dictionaries.
 *
 * Every rule returns `{rule, path, message}` records. The CLI prints them as
 * `path: rule message` and `--json` serializes them unchanged.
 */
import { REQUIRED_LOCALES } from './load.mjs';

/** Whether a value is a plain object. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Whether a value can act as a schemastery node (object or callable schema). */
function isSchemaNode(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

/** Format a scalar for a problem message. */
function formatValue(value) {
  if (value === undefined) return 'undefined';
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return String(value);
  return JSON.stringify(value);
}

/**
 * Flatten a locale dictionary into dotted keys.
 *
 * @param {unknown} dictionary - locale dictionary object.
 * @param {string} [prefix] - dotted prefix while recursing.
 * @param {Map<string, unknown>} [out] - accumulator.
 * @returns {Map<string, unknown>}
 */
export function flattenDictionary(dictionary, prefix = '', out = new Map()) {
  if (!isRecord(dictionary)) return out;
  for (const [key, value] of Object.entries(dictionary)) {
    const full = prefix === '' ? key : `${prefix}.${key}`;
    if (isRecord(value)) flattenDictionary(value, full, out);
    else out.set(full, value);
  }
  return out;
}

/**
 * Check dictionary ids and flattened key parity across en, pt, es and zh.
 *
 * @param {unknown} dictionaries - locale dictionaries keyed by locale id.
 * @returns {Array<{rule: string, path: string, message: string}>}
 */
export function checkDictionaryShape(dictionaries) {
  const problems = [];
  if (!isRecord(dictionaries)) {
    return [{ rule: 'locale-ids', path: 'dictionaries', message: 'locale dictionaries must be an object keyed by en, pt, es, zh' }];
  }
  const ids = Object.keys(dictionaries);
  for (const required of REQUIRED_LOCALES) {
    if (!Object.prototype.hasOwnProperty.call(dictionaries, required)) {
      problems.push({
        rule: 'locale-ids',
        path: `locales.${required}`,
        message: `missing required dictionary "${required}"; register en, pt, es, zh`,
      });
    }
  }
  for (const id of ids) {
    if (REQUIRED_LOCALES.includes(id)) continue;
    const hint = /^pt[-_]/iu.test(id) ? 'pt' : /^zh[-_]/iu.test(id) ? 'zh' : undefined;
    const suffix = hint ? `; use the exact DSH locale id "${hint}"` : '; use the exact DSH locale ids en, pt, es, zh';
    problems.push({ rule: 'locale-ids', path: `locales.${id}`, message: `unsupported locale id "${id}"${suffix}` });
  }
  const flatByLocale = new Map();
  for (const id of ids) {
    const value = dictionaries[id];
    if (!isRecord(value)) {
      problems.push({ rule: 'locale-ids', path: `locales.${id}`, message: `dictionary "${id}" must be an object` });
      continue;
    }
    flatByLocale.set(id, flattenDictionary(value));
  }
  const baselineId = REQUIRED_LOCALES.find((id) => flatByLocale.has(id)) ?? flatByLocale.keys().next().value;
  if (baselineId === undefined) return problems;
  const baseline = flatByLocale.get(baselineId);
  for (const [id, flat] of flatByLocale) {
    if (id === baselineId) continue;
    for (const key of baseline.keys()) {
      if (!flat.has(key)) {
        problems.push({ rule: 'locale-keys', path: key, message: `key "${key}" is missing from locale "${id}"` });
      }
    }
    for (const key of flat.keys()) {
      if (!baseline.has(key)) {
        problems.push({
          rule: 'locale-keys',
          path: key,
          message: `key "${key}" in locale "${id}" is missing from locale "${baselineId}"`,
        });
      }
    }
  }
  return problems;
}

/**
 * Resolve a dotted field path through Config.dict nodes.
 *
 * @param {unknown} config - Host Config schema root.
 * @param {readonly string[]} fieldPath - path segments from the schema root.
 * @returns {object|undefined}
 */
export function resolveSchemaNode(config, fieldPath) {
  let node = config;
  for (const key of fieldPath) {
    if (!isSchemaNode(node) || !isRecord(node.dict) || !Object.prototype.hasOwnProperty.call(node.dict, key)) {
      return undefined;
    }
    node = node.dict[key];
  }
  return isSchemaNode(node) ? node : undefined;
}

/**
 * Collect every leaf path of the schema that is marked volatile.
 *
 * @param {unknown} config - Host Config schema root.
 * @returns {string[]} dotted paths in sorted order.
 */
export function collectVolatileLeaves(config) {
  const leaves = [];
  /** Walk one schema node, descending into object dicts. */
  function walk(node, prefix) {
    if (!isSchemaNode(node)) return;
    if (isRecord(node.dict)) {
      for (const [key, child] of Object.entries(node.dict)) walk(child, [...prefix, key]);
      return;
    }
    if (node.meta && node.meta.volatile === true && prefix.length > 0) leaves.push(prefix.join('.'));
  }
  walk(config, []);
  return leaves.sort();
}

/**
 * Compare client form metadata with the Host Config schema and dictionaries.
 *
 * @param {{config: object, fields: unknown[], tabs?: unknown[], sections?: unknown[], dictionaries: object}} input
 * @returns {{ok: boolean, problems: Array<{rule: string, path: string, message: string}>}}
 */
export function checkFormSchema({ config, fields, tabs, sections, dictionaries }) {
  const problems = [];
  const seen = new Set();
  /** Add one problem once. */
  function add(rule, problemPath, message) {
    const key = `${rule}\u0000${problemPath}\u0000${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ rule, path: problemPath, message });
  }

  if (!Array.isArray(fields)) {
    add('field-shape', 'FIELDS', 'FIELDS must be an array of field descriptors');
    return { ok: false, problems };
  }
  for (const problem of checkDictionaryShape(dictionaries)) {
    add(problem.rule, problem.path, problem.message);
  }

  const flats = new Map();
  for (const locale of REQUIRED_LOCALES) {
    if (isRecord(dictionaries?.[locale])) flats.set(locale, flattenDictionary(dictionaries[locale]));
  }
  /** Require a dictionary key in every present required locale. */
  function requireKey(key, scopePath, description) {
    if (typeof key !== 'string' || key.length === 0) {
      add('label', scopePath, `${description} key must be a non-empty string`);
      return;
    }
    for (const locale of REQUIRED_LOCALES) {
      const flat = flats.get(locale);
      if (flat === undefined) continue;
      if (!flat.has(key)) {
        add('label', scopePath, `${description} key "${key}" is missing from locale "${locale}"`);
      } else {
        const value = flat.get(key);
        if (typeof value !== 'string' || value.trim() === '') {
          add('label', scopePath, `${description} key "${key}" is empty in locale "${locale}"`);
        }
      }
    }
  }

  const fieldPaths = new Set();
  let hasInheritModel = false;
  for (const [index, field] of fields.entries()) {
    if (
      !isRecord(field) ||
      typeof field.key !== 'string' ||
      field.key.length === 0 ||
      !Array.isArray(field.path) ||
      field.path.length === 0 ||
      field.path.some((segment) => typeof segment !== 'string' || segment.length === 0)
    ) {
      add('field-shape', `FIELDS[${index}]`, 'field descriptor needs a string key and a non-empty string array path');
      continue;
    }
    const key = field.key;
    const dotted = field.path.join('.');
    fieldPaths.add(dotted);
    const node = resolveSchemaNode(config, field.path);
    const meta = isRecord(node?.meta) ? node.meta : undefined;
    if (node === undefined) {
      add('field-path', dotted, `field "${key}" has no matching path in Config`);
    } else if (meta?.volatile !== true) {
      add('field-volatile', dotted, `field "${key}" is not marked .volatile() in Config; only volatile settings belong in the form`);
    }
    if (node !== undefined) {
      if (field.kind === 'boolean') {
        if (field.defaultValue !== meta?.default) {
          add(
            'field-default',
            dotted,
            `field "${key}" defaultValue ${formatValue(field.defaultValue)} does not match schema default ${formatValue(meta?.default)}`,
          );
        }
      } else if (field.kind !== 'model') {
        for (const bound of ['min', 'max', 'step']) {
          if (meta?.[bound] === undefined) {
            add('field-bounds', dotted, `field "${key}" declares ${bound} ${formatValue(field[bound])} but Config has no ${bound}`);
          } else if (field[bound] === undefined) {
            add('field-bounds', dotted, `field "${key}" is missing ${bound}; Config declares ${bound} ${formatValue(meta[bound])}`);
          } else if (field[bound] !== meta[bound]) {
            add(
              'field-bounds',
              dotted,
              `field "${key}" ${bound} ${formatValue(field[bound])} does not match schema ${bound} ${formatValue(meta[bound])}`,
            );
          }
        }
      }
    }
    if (field.kind === 'model' && field.inherit === true) hasInheritModel = true;
    requireKey(field.labelKey ?? field.key, dotted, `field "${key}" label`);
    if (field.descriptionKey !== undefined && field.descriptionKey !== null) {
      requireKey(field.descriptionKey, dotted, `field "${key}" description`);
    }
    if (field.unit !== null && field.unit !== undefined) {
      requireKey(field.unit, dotted, `field "${key}" unit`);
    }
  }

  if (tabs !== undefined) {
    if (!Array.isArray(tabs)) {
      add('label', 'TABS', 'TABS must be an array of tab descriptors');
    } else {
      for (const [index, tab] of tabs.entries()) {
        const scope = `tabs.${typeof tab?.value === 'string' ? tab.value : index}`;
        if (!isRecord(tab) || typeof tab.labelKey !== 'string' || tab.labelKey.length === 0) {
          add('label', scope, 'tab descriptor needs a string labelKey');
        } else {
          requireKey(tab.labelKey, scope, 'tab label');
        }
      }
    }
  }
  if (sections !== undefined) {
    if (!Array.isArray(sections)) {
      add('label', 'SECTIONS', 'SECTIONS must be an array of section descriptors');
    } else {
      for (const [index, section] of sections.entries()) {
        const scope = `sections.${typeof section?.key === 'string' ? section.key : index}`;
        if (!isRecord(section) || typeof section.labelKey !== 'string' || section.labelKey.length === 0) {
          add('label', scope, 'section descriptor needs a string labelKey');
        } else {
          requireKey(section.labelKey, scope, 'section label');
        }
      }
    }
  }
  if (hasInheritModel) requireKey('modelSame', 'modelSame', 'inherit model option');

  for (const volatilePath of collectVolatileLeaves(config)) {
    if (!fieldPaths.has(volatilePath)) {
      add('volatile-unexposed', volatilePath, `schema path "${volatilePath}" is volatile but no FIELDS entry edits it`);
    }
  }
  return { ok: problems.length === 0, problems };
}
