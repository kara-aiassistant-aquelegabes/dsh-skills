/**
 * Loader helpers for the DSH plugin form and locale metadata.
 *
 * The Host config module is imported as a real ES module. A client bundle is
 * evaluated with a fake `window.__ModuleLoader__`, its factory receives a
 * permissive `require` stub, and metadata is read from the module exports.
 * Locale dictionaries come from exports or from an `apply(ctx)` call whose
 * `ctx.locale.register(namespace, dictionaries)` call is captured.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCtxStub, createRequireStub } from './stubs.mjs';

/** Exact DSH locale ids every plugin UI dictionary must provide. */
export const REQUIRED_LOCALES = ['en', 'pt', 'es', 'zh'];

/** Error raised while locating or loading metadata; the CLI maps it to exit 2. */
export class LoadError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'LoadError';
  }
}

/** Read one named export from a module, its helpers object or its default export. */
function pickExport(module, name) {
  if (module === null || (typeof module !== 'object' && typeof module !== 'function')) return undefined;
  for (const holder of [module, module.helpers, module.default, module.default?.helpers]) {
    if (holder !== null && typeof holder === 'object' && holder[name] !== undefined) return holder[name];
  }
  return undefined;
}

/** Whether an object looks like a locale dictionary table. */
function looksLikeDictionaries(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const skipped = new Set(['default', 'helpers', 'dictionaries', 'locales', 'FIELDS', 'TABS', 'SECTIONS']);
  return Object.entries(value).some(
    ([key, entry]) => !skipped.has(key) && /^[A-Za-z]{2}(?:[-_][A-Za-z0-9]+)*$/u.test(key) && entry !== null && typeof entry === 'object',
  );
}

/**
 * Extract locale dictionaries from module exports.
 *
 * @param {unknown} module - imported or evaluated module exports.
 * @returns {object|undefined}
 */
export function dictionariesFromExports(module) {
  const direct = pickExport(module, 'dictionaries');
  if (direct !== null && typeof direct === 'object') return direct;
  if (looksLikeDictionaries(module)) return module;
  if (module && typeof module === 'object' && looksLikeDictionaries(module.default)) return module.default;
  return undefined;
}

/**
 * Extract FIELDS, TABS, SECTIONS and dictionaries from module exports.
 *
 * @param {unknown} module
 * @returns {{fields: unknown, tabs: unknown, sections: unknown, dictionaries: object|undefined}}
 */
export function metadataFromExports(module) {
  let fields = pickExport(module, 'FIELDS');
  if (fields === undefined && module && typeof module === 'object' && Array.isArray(module.default)) {
    fields = module.default;
  }
  const tabs = pickExport(module, 'TABS');
  const sections = pickExport(module, 'SECTIONS');
  return {
    fields,
    tabs: Array.isArray(tabs) ? tabs : undefined,
    sections: Array.isArray(sections) ? sections : undefined,
    dictionaries: dictionariesFromExports(module),
  };
}

/** Import one JS file with an actionable LoadError when it is missing or fails. */
async function importModule(filePath, label) {
  if (!existsSync(filePath)) {
    throw new LoadError(`${label} not found: ${filePath}; check the path or build the plugin first`);
  }
  try {
    return await import(pathToFileURL(filePath).href);
  } catch (error) {
    throw new LoadError(`cannot import ${label} ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Whether a value is a schemastery-style Config object schema. */
function isSchema(value) {
  return (
    value !== null &&
    (typeof value === 'object' || typeof value === 'function') &&
    value.dict !== null &&
    typeof value.dict === 'object'
  );
}

/**
 * Import the Host Config module and return its Config schema.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {string} [configOption] - relative or absolute config module path.
 * @returns {Promise<object>}
 */
export async function loadConfigModule(pluginDir, configOption = 'dist/config.js') {
  const file = path.resolve(pluginDir, configOption);
  const module = await importModule(file, 'Config module');
  const config = [module.Config, module.default?.Config, module.default].find(isSchema);
  if (config === undefined) {
    throw new LoadError(
      `no Config export in ${file}; export const Config = Schema.object({...}) from the plugin config module, or pass --config <path>`,
    );
  }
  return config;
}

/**
 * Evaluate a built client bundle and return its module exports.
 *
 * @param {string} clientPath - absolute path of the built client bundle.
 * @returns {{module: unknown, registration: {id?: string, factory: Function}|undefined, id: string|undefined}}
 */
export function evaluateClientBundle(clientPath) {
  if (!existsSync(clientPath)) {
    throw new LoadError(`client bundle not found: ${clientPath}; build it or pass --client <path>`);
  }
  const text = readFileSync(clientPath, 'utf8');
  if (!text.includes('__ModuleLoader__')) {
    return { module: undefined, registration: undefined, id: undefined };
  }
  const registrations = [];
  const windowStub = {
    __ModuleLoader__: {
      load(definition) {
        registrations.push(definition);
      },
    },
  };
  try {
    new Function('window', text)(windowStub);
  } catch (error) {
    throw new LoadError(
      `cannot evaluate client bundle ${clientPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (registrations.length === 0) return { module: undefined, registration: undefined, id: undefined };
  const registration = registrations[registrations.length - 1];
  if (!registration || typeof registration.factory !== 'function') {
    throw new LoadError(`client bundle ${clientPath} registered a module without factory(require)`);
  }
  let module;
  try {
    module = registration.factory(createRequireStub());
  } catch (error) {
    throw new LoadError(
      `client bundle factory failed for ${clientPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return { module, registration, id: typeof registration.id === 'string' ? registration.id : undefined };
}

/**
 * Load client metadata from a built bundle, or import the file when it does
 * not call the module loader.
 *
 * @param {string} clientPath - absolute path of the client file.
 * @returns {Promise<{module: unknown, id: string|undefined, fields: unknown, tabs: unknown, sections: unknown, dictionaries: object|undefined, applyError: string|undefined}>}
 */
export async function loadClientMetadata(clientPath) {
  const evaluated = evaluateClientBundle(clientPath);
  let module = evaluated.module;
  if (module === undefined) {
    try {
      module = await import(pathToFileURL(clientPath).href);
    } catch (error) {
      throw new LoadError(
        `${clientPath} did not call window.__ModuleLoader__.load and cannot be imported: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const metadata = metadataFromExports(module);
  let dictionaries = metadata.dictionaries;
  let applyError;
  if (dictionaries === undefined && module && typeof module.apply === 'function') {
    const { ctx, state } = createCtxStub();
    try {
      module.apply(ctx);
    } catch (error) {
      applyError = error instanceof Error ? error.message : String(error);
    }
    if (state.errors.length > 0 && applyError === undefined) applyError = state.errors.join('; ');
    if (state.localeRegistrations.length > 0) {
      dictionaries = state.localeRegistrations[state.localeRegistrations.length - 1].dictionaries;
    }
  }
  return { module, id: evaluated.id, ...metadata, dictionaries, applyError };
}

/**
 * Import a metadata module exporting FIELDS, TABS and SECTIONS.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {string} fieldsOption - relative or absolute module path.
 * @returns {Promise<{fields: unknown[], tabs: unknown[]|undefined, sections: unknown[]|undefined, dictionaries: object|undefined}>}
 */
export async function loadFieldsModule(pluginDir, fieldsOption) {
  const file = path.resolve(pluginDir, fieldsOption);
  const module = await importModule(file, 'fields module');
  const metadata = metadataFromExports(module);
  if (metadata.fields === undefined) {
    throw new LoadError(
      `fields module ${file} does not export FIELDS (as FIELDS, helpers.FIELDS or a default array)`,
    );
  }
  if (!Array.isArray(metadata.fields)) {
    throw new LoadError(`fields module ${file} exports FIELDS but it is not an array`);
  }
  return {
    fields: metadata.fields,
    tabs: metadata.tabs,
    sections: metadata.sections,
    dictionaries: metadata.dictionaries,
  };
}

/**
 * Import a locales module exporting {en, pt, es, zh} or a dictionaries object.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {string} localesOption - relative or absolute module path.
 * @returns {Promise<object>}
 */
export async function loadLocalesModule(pluginDir, localesOption) {
  const file = path.resolve(pluginDir, localesOption);
  if (file.endsWith('.json')) {
    if (!existsSync(file)) throw new LoadError(`locales file not found: ${file}`);
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      throw new LoadError(`cannot parse locales file ${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (parsed && typeof parsed === 'object') return parsed.dictionaries ?? parsed;
    throw new LoadError(`locales file ${file} must hold a {en, pt, es, zh} or {dictionaries} object`);
  }
  const module = await importModule(file, 'locales module');
  const dictionaries = dictionariesFromExports(module);
  if (dictionaries === undefined) {
    throw new LoadError(`locales module ${file} does not export dictionaries as {en, pt, es, zh}`);
  }
  return dictionaries;
}

/**
 * Default built client bundle path: dist/client.js, then client.js.
 *
 * @param {string} pluginDir
 * @returns {string|undefined}
 */
export function defaultClientPath(pluginDir) {
  for (const relative of ['dist/client.js', 'client.js']) {
    const candidate = path.join(pluginDir, relative);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Read locale/*.json dictionaries from a plugin directory.
 *
 * @param {string} pluginDir
 * @returns {{found: boolean, dictionaries: Record<string, unknown>, sources: Record<string, string>, problems: Array<{file: string, message: string}>}}
 */
export function loadLocaleFiles(pluginDir) {
  const directory = path.join(pluginDir, 'locale');
  if (!existsSync(directory)) return { found: false, dictionaries: {}, sources: {}, problems: [] };
  const dictionaries = {};
  const sources = {};
  const problems = [];
  const files = readdirSync(directory).filter((name) => name.endsWith('.json')).sort();
  for (const name of files) {
    const id = name.slice(0, -'.json'.length);
    const relative = `locale/${name}`;
    try {
      dictionaries[id] = JSON.parse(readFileSync(path.join(directory, name), 'utf8'));
      sources[id] = relative;
    } catch (error) {
      problems.push({ file: relative, message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}` });
    }
  }
  return { found: files.length > 0, dictionaries, sources, problems };
}

/**
 * Load every input needed by check-form-schema.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {{config?: string, client?: string, fields?: string, locales?: string}} options
 * @returns {Promise<{config: object, fields: unknown[], tabs: unknown[]|undefined, sections: unknown[]|undefined, dictionaries: object, clientPath?: string}>}
 */
export async function loadPluginForm(pluginDir, options = {}) {
  const config = await loadConfigModule(pluginDir, options.config ?? 'dist/config.js');
  const clientPath = options.client !== undefined
    ? path.resolve(pluginDir, options.client)
    : defaultClientPath(pluginDir);
  let clientMetadata;
  if (options.fields === undefined && clientPath === undefined) {
    throw new LoadError(
      'no client metadata found: expected dist/client.js or client.js; build the client, pass --client <path> or pass --fields <module>',
    );
  }
  if (clientPath !== undefined && existsSync(clientPath)) {
    try {
      clientMetadata = await loadClientMetadata(clientPath);
    } catch (error) {
      if (options.fields === undefined || options.client !== undefined) throw error;
    }
  } else if (options.client !== undefined) {
    throw new LoadError(`client file not found: ${clientPath}; check --client or build the client first`);
  }

  let fields;
  let tabs;
  let sections;
  let dictionaries;
  if (options.fields !== undefined) {
    const moduleMetadata = await loadFieldsModule(pluginDir, options.fields);
    fields = moduleMetadata.fields;
    tabs = moduleMetadata.tabs ?? clientMetadata?.tabs;
    sections = moduleMetadata.sections ?? clientMetadata?.sections;
    dictionaries = moduleMetadata.dictionaries ?? clientMetadata?.dictionaries;
  } else {
    if (clientMetadata?.fields === undefined) {
      throw new LoadError(
        `${clientPath} does not export FIELDS (as FIELDS or helpers.FIELDS); pass --fields <module>`,
      );
    }
    if (!Array.isArray(clientMetadata.fields)) {
      throw new LoadError(`${clientPath} exports FIELDS but it is not an array`);
    }
    fields = clientMetadata.fields;
    tabs = clientMetadata.tabs;
    sections = clientMetadata.sections;
    dictionaries = clientMetadata.dictionaries;
  }
  if (options.locales !== undefined) {
    dictionaries = await loadLocalesModule(pluginDir, options.locales);
  }
  if (dictionaries === undefined) {
    const errorSuffix = clientMetadata?.applyError ? ` (apply(ctx) failed: ${clientMetadata.applyError})` : '';
    throw new LoadError(
      `no locale dictionaries found${clientPath ? ` in ${clientPath}` : ''}${errorSuffix}; ` +
        'export dictionaries as helpers.dictionaries, register en/pt/es/zh through ctx.locale.register(NS, dicts) in apply(ctx), or pass --locales <module>',
    );
  }
  return { config, fields, tabs, sections, dictionaries, clientPath };
}
