/**
 * Content rules of audit-plugin: locale dictionaries, client controls and the
 * config.json/config module split.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { checkDictionaryShape } from '../form-schema/check.mjs';
import { loadLocaleFiles } from '../form-schema/load.mjs';
import {
  exportsConfigNamed,
  findConfigModules,
  findConfigReaders,
  findSettingsSlots,
  hasSchemaShapedConfig,
  importsPrimitives,
  isCanonicalConfigModule,
  isClientSource,
} from './files.mjs';
import { scanRawControls, stripCommentsOnly } from './text.mjs';

/** Relative posix path for diagnostics. */
function display(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join('/');
}

/** Whether package.json declares a browser client. */
function packageHasClient(pkg) {
  if (!pkg || typeof pkg !== 'object') return false;
  if (pkg.dsh && typeof pkg.dsh === 'object' && pkg.dsh.client) return true;
  if (pkg.exports && typeof pkg.exports === 'object' && Object.prototype.hasOwnProperty.call(pkg.exports, './client')) {
    return true;
  }
  return false;
}

/**
 * Check locale dictionary ids and key parity.
 *
 * Dictionaries come from the client bundle metadata, falling back to
 * locale/*.json. A client with no dictionaries anywhere is reported.
 *
 * @param {object} context
 * @returns {void}
 */
export function checkLocaleIds(context) {
  const { pluginDir, sourceFiles, clientBundlePath, clientMetadata, packageJson, addProblem } = context;
  const clientFiles = sourceFiles.filter(isClientSource);
  const hasClient =
    clientBundlePath !== undefined ||
    clientFiles.length > 0 ||
    existsSync(path.join(pluginDir, 'src/client')) ||
    existsSync(path.join(pluginDir, 'client')) ||
    packageHasClient(packageJson);
  let dictionaries = clientMetadata?.dictionaries;
  const dictionaryFile = clientBundlePath !== undefined ? display(pluginDir, clientBundlePath) : undefined;
  const localeFiles = loadLocaleFiles(pluginDir);
  for (const problem of localeFiles.problems) addProblem('locale-ids', problem.file, 1, problem.message);
  if (localeFiles.found) {
    for (const problem of checkDictionaryShape(localeFiles.dictionaries)) {
      let file = 'locale';
      if (problem.path.startsWith('locales.')) {
        const id = problem.path.slice('locales.'.length);
        file = localeFiles.sources[id] ?? file;
      } else {
        const match = problem.message.match(/locale "([^"]+)"/u);
        if (match && localeFiles.sources[match[1]] !== undefined) file = localeFiles.sources[match[1]];
      }
      addProblem('locale-ids', file, 1, problem.message);
    }
  }
  if (dictionaries === undefined) {
    if (localeFiles.found) dictionaries = localeFiles.dictionaries;
  }
  if (dictionaries === undefined) {
    if (hasClient) {
      const where =
        clientBundlePath !== undefined
          ? display(pluginDir, clientBundlePath)
          : clientFiles[0]?.relative ?? 'package.json';
      addProblem(
        'locale-ids',
        where,
        1,
        'client UI exists but no en/pt/es/zh dictionaries were found in the client bundle or locale/*.json',
      );
    }
    return;
  }
  const problems = checkDictionaryShape(dictionaries);
  const localeSources = localeFiles.sources;
  const fallback = dictionaryFile ?? Object.values(localeSources)[0] ?? 'locale';
  for (const problem of problems) {
    let file = fallback;
    if (dictionaryFile === undefined && localeSources !== undefined) {
      if (problem.path.startsWith('locales.')) {
        const id = problem.path.slice('locales.'.length);
        file = localeSources[id] ?? fallback;
      } else {
        const match = problem.message.match(/locale "([^"]+)"/u);
        if (match && localeSources[match[1]] !== undefined) file = localeSources[match[1]];
      }
    }
    addProblem('locale-ids', file, 1, problem.message);
  }
}

/**
 * Scan client source for raw controls and required native atoms.
 *
 * @param {object} context
 * @returns {void}
 */
export function checkClientControls(context) {
  const { sourceFiles, clientMetadata, metadataError, addProblem, addWarning } = context;
  const clientFiles = sourceFiles.filter(isClientSource);
  if (clientFiles.length === 0) return;
  for (const file of clientFiles) {
    for (const hit of scanRawControls(file.text)) {
      addProblem(
        'client-controls',
        file.relative,
        hit.line,
        `raw <${hit.element}> control; use native primitives from @deepseek-ai/dsh-client-ui-primitives/client`,
      );
    }
  }
  if (!clientFiles.some((file) => importsPrimitives(file.text))) {
    addProblem(
      'client-controls',
      clientFiles[0].relative,
      1,
      'client source does not import @deepseek-ai/dsh-client-ui-primitives/client',
    );
  }
  const fields = Array.isArray(clientMetadata?.fields) ? clientMetadata.fields : undefined;
  if (fields === undefined) {
    const reason = metadataError
      ? `client metadata could not be loaded: ${metadataError}`
      : 'form metadata unavailable (no built client bundle exporting FIELDS)';
    addWarning('client-controls', clientFiles[0].relative, 1, `${reason}; native atom checks skipped`);
    return;
  }
  const code = clientFiles.map((file) => stripCommentsOnly(file.text)).join('\n');
  const missing = [];
  if (fields.some((field) => field?.kind === 'boolean') && !/\bSwitch\b/u.test(code)) {
    missing.push('form has boolean fields but client source does not use the native Switch atom');
  }
  const tabs = Array.isArray(clientMetadata?.tabs) ? clientMetadata.tabs : [];
  if (tabs.length >= 2) {
    if (!/\bSegmentedTabs\b/u.test(code)) {
      missing.push(`form declares ${tabs.length} tabs but client source does not use SegmentedTabs`);
    }
    if (!/\brole\s*[:=]\s*\{?\s*['"]tabpanel['"]/u.test(code)) {
      missing.push(
        `form declares ${tabs.length} tabs but client source does not render a panel with role: 'tabpanel'; ` +
          "add role: 'tabpanel' to the active panel",
      );
    }
    if (!/\baria-labelledby['"]?\s*[:=]/u.test(code)) {
      missing.push(
        `form declares ${tabs.length} tabs but client source does not wire aria-labelledby on the tab panel; ` +
          "set 'aria-labelledby' to the active tab id",
      );
    }
  }
  if (fields.some((field) => field?.kind === 'model')) {
    const hasSelect = /\b(?:createSearchableSelect|SearchableSelect)\b/u.test(code);
    const hasMenu = /\bMenu\b/u.test(code);
    if (!hasSelect || !hasMenu) {
      missing.push('form has model fields but client source does not use createSearchableSelect or SearchableSelect with the native Menu');
    }
  }
  if (
    fields.some((field) => field?.kind !== undefined && field.kind !== 'boolean' && field.kind !== 'model') &&
    !/\b(?:Input|SettingsValueField)\b/u.test(code)
  ) {
    missing.push('form has non-boolean fields but client source does not use Input or SettingsValueField');
  }
  for (const message of missing) addProblem('client-controls', clientFiles[0].relative, 1, message);
}

/**
 * Check config.json has one loader and the Host Config schema is exported.
 *
 * A `config.*` module exporting `Config` is fine at any depth. Without that
 * export, only a canonical module (plugin root or `src/config.*`) or a
 * nested module declaring a schemastery-shaped schema under another name is
 * reported; a nested feature store module stays silent. A registered
 * settings slot with no module exporting `Config` anywhere is reported.
 *
 * @param {object} context
 * @returns {void}
 */
export function checkConfigSplit(context) {
  const { pluginDir, sourceFiles, addProblem } = context;
  if (existsSync(path.join(pluginDir, 'config.json'))) {
    const readers = findConfigReaders(sourceFiles);
    if (readers.length === 0) {
      addProblem(
        'config-split',
        'config.json',
        1,
        'config.json exists but no non-test source file reads it; add a single validated loader or remove config.json',
      );
    } else if (readers.length > 1) {
      const names = readers.map((reader) => reader.file).join(', ');
      for (const reader of readers.slice(1)) {
        addProblem(
          'config-split',
          reader.file,
          reader.line,
          `config.json is read by ${readers.length} source files (${names}); keep exactly one validated loader`,
        );
      }
    }
  }
  const modules = findConfigModules(sourceFiles);
  for (const file of modules) {
    if (exportsConfigNamed(file.text)) continue;
    if (isCanonicalConfigModule(file.relative) || hasSchemaShapedConfig(file.text)) {
      addProblem(
        'config-split',
        file.relative,
        1,
        'config module does not export Config; export const Config = Schema.object({...})',
      );
    }
  }
  const slots = findSettingsSlots(sourceFiles);
  const anyConfig = modules.some((file) => exportsConfigNamed(file.text));
  if (slots.length > 0 && !anyConfig) {
    addProblem(
      'config-split',
      slots[0].file,
      slots[0].line,
      `settings slot "${slots[0].slot}" is registered but no config.ts or config.js module exports Config`,
    );
  }
}
