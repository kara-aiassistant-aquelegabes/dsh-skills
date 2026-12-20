/**
 * File discovery and source-level finders for audit-plugin.
 *
 * Discovery skips generated, vendored, fixture and test-data folders. The
 * finders use the comment-stripping scanners in text.mjs.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { countLines, lineAt, stripCodeNoise, stripCommentsOnly } from './text.mjs';

/** Directories never treated as hand-written source. */
export const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'vendor']);
const FIXTURE_DIRS = new Set(['fixtures', '__fixtures__', 'snapshots', '__snapshots__', 'testdata']);
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

/** Whether a file name is a hand-written source extension, excluding declarations and minified files. */
export function isSourceFile(name) {
  const lower = name.toLowerCase();
  if (/\.d\.[cm]?ts$/u.test(lower)) return false;
  if (/\.min\.(?:js|mjs|cjs)$/u.test(lower)) return false;
  return SOURCE_EXTENSIONS.has(path.extname(lower));
}

/**
 * List every file under a plugin root, skipping .git and node_modules.
 *
 * @param {string} root - absolute plugin directory.
 * @returns {string[]} plugin-relative posix paths.
 */
export function walkProjectFiles(root) {
  const files = [];
  /** Walk one directory collecting relative file paths. */
  function walk(directory, prefix) {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isSymbolicLink()) continue;
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        walk(path.join(directory, entry.name), relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }
  walk(root, '');
  return files;
}

/**
 * Discover hand-written source and test files, with text and line counts.
 *
 * @param {string} root - absolute plugin directory.
 * @returns {Array<{relative: string, absolute: string, text: string, lines: number}>}
 */
export function discoverSourceFiles(root) {
  const files = [];
  /** Walk one directory collecting source files. */
  function walk(directory, prefix) {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isSymbolicLink()) continue;
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || FIXTURE_DIRS.has(entry.name)) continue;
        walk(path.join(directory, entry.name), relative);
      } else if (entry.isFile() && isSourceFile(entry.name)) {
        const absolute = path.join(directory, entry.name);
        const text = readFileSync(absolute, 'utf8');
        files.push({ relative, absolute, text, lines: countLines(text) });
      }
    }
  }
  walk(root, '');
  return files.sort((left, right) => left.relative.localeCompare(right.relative));
}

/** Whether a relative path sits in a test folder or is a *.test.* / *.spec.* file. */
export function isTestPath(relative) {
  const parts = relative.split('/');
  if (parts.slice(0, -1).some((part) => part === 'test' || part === 'tests' || part === '__tests__')) return true;
  return /\.(?:test|spec)\.[^.]+$/u.test(path.basename(relative));
}

/** Whether a source file is client/browser code. */
export function isClientSource(file) {
  const parts = file.relative.split('/');
  if (parts.slice(0, -1).some((part) => part.toLowerCase() === 'client')) return true;
  if (/^client(?:[._-]|$)/iu.test(path.basename(file.relative))) return true;
  if (/\.(?:tsx|jsx)$/iu.test(file.relative)) return true;
  return (
    /@deepseek-ai\/dsh-client-ui-primitives\/client|window\.__ModuleLoader__/u.test(file.text) ||
    /(?:from\s*|require\s*\(\s*|import\s*\(\s*)['"]react['"]/u.test(file.text)
  );
}

const READER_PATTERNS = [
  /\b(?:import|export)\b[^;\n]*?['"][^'"]*config\.json['"]/gu,
  /\brequire\s*\(\s*['"][^'"]*config\.json['"]\s*\)/gu,
  /\bnew\s+URL\s*\(\s*['"][^'"]*config\.json['"]/gu,
  /\b(?:readFileSync|readFile)\s*\([\s\S]{0,200}?config\.json/gu,
];

/**
 * Find non-test source files that read config.json.
 *
 * @param {Array<{relative: string, text: string}>} files - discovered source files.
 * @returns {Array<{file: string, line: number}>}
 */
export function findConfigReaders(files) {
  const found = new Map();
  for (const file of files) {
    if (isTestPath(file.relative)) continue;
    const code = stripCommentsOnly(file.text);
    for (const pattern of READER_PATTERNS) {
      pattern.lastIndex = 0;
      const match = pattern.exec(code);
      if (match !== null && !found.has(file.relative)) {
        found.set(file.relative, { file: file.relative, line: lineAt(code, match.index) });
      }
    }
  }
  return [...found.values()].sort((left, right) => left.file.localeCompare(right.file));
}

const SLOT_PATTERN = /(['"])(plugins\.bundle\.config|plugins\.row\.config|settings\.section)\1/gu;

/**
 * Find settings slot registrations in non-test source files.
 *
 * @param {Array<{relative: string, text: string}>} files
 * @returns {Array<{file: string, line: number, slot: string}>}
 */
export function findSettingsSlots(files) {
  const found = [];
  const seen = new Set();
  for (const file of files) {
    if (isTestPath(file.relative)) continue;
    const code = stripCommentsOnly(file.text);
    SLOT_PATTERN.lastIndex = 0;
    let match;
    while ((match = SLOT_PATTERN.exec(code)) !== null) {
      const key = `${file.relative}:${match[2]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ file: file.relative, line: lineAt(code, match.index), slot: match[2] });
    }
  }
  return found.sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line);
}

/**
 * Find config.ts and config.js modules outside test folders.
 *
 * @param {Array<{relative: string}>} files
 * @returns {Array<{relative: string, text: string}>}
 */
export function findConfigModules(files) {
  return files.filter(
    (file) =>
      !isTestPath(file.relative) &&
      (path.basename(file.relative) === 'config.ts' || path.basename(file.relative) === 'config.js'),
  );
}

/**
 * Whether source text has a named export of Config.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function exportsConfigNamed(text) {
  const code = stripCommentsOnly(text);
  return (
    /\bexport\s+(?:const|let|var|function|class)\s+Config\b/u.test(code) ||
    /\bexport\s*\{[^}]*\bConfig\b[^}]*\}/u.test(code)
  );
}

/**
 * Whether a config module path is the canonical Host schema location: the
 * plugin root or `src/`. A nested feature module named `config.*` is not.
 *
 * @param {string} relative - plugin-relative posix path.
 * @returns {boolean}
 */
export function isCanonicalConfigModule(relative) {
  return (
    relative === 'config.ts' ||
    relative === 'config.js' ||
    relative === 'src/config.ts' ||
    relative === 'src/config.js'
  );
}

/**
 * Whether source text declares a schemastery-shaped schema under a name
 * other than `Config`: it imports schemastery, assigns through `Schema.*`,
 * or exports an object literal with a schema `dict` and an object `type`.
 * A nested store module that only reads and writes its own settings file
 * matches none of these and stays silent.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function hasSchemaShapedConfig(text) {
  const code = stripCommentsOnly(text);
  if (/(?:from\s*|require\s*\(\s*|import\s*\(\s*)['"][^'"]*schemastery[^'"]*['"]/u.test(code)) return true;
  if (/\bSchema\s*\./u.test(stripCodeNoise(text))) return true;
  const assign = /\bexport\s+(?:const|let|var)\s+[_$A-Za-z][\w$]*\s*=\s*\{/u.exec(code);
  if (assign !== null) {
    const body = code.slice(assign.index, assign.index + 2000);
    if (/\bdict\s*:/u.test(body) && /\btype\s*:\s*['"]object['"]/u.test(body)) return true;
  }
  return false;
}

/**
 * Read the literal `out` value of `EMBEDDED_DEFAULTS` from a vendored
 * `build-client.mjs` copy, returned as a normalized plugin-relative posix
 * path. Only an exact quoted literal inside the object counts; an
 * expression or a `null` marker yields `undefined`.
 *
 * @param {string} text - text of `scripts/build-client.mjs`.
 * @returns {string|undefined}
 */
export function embeddedBuildOutput(text) {
  const block = /\bconst\s+EMBEDDED_DEFAULTS\s*=\s*\{([\s\S]*?)\};/u.exec(text);
  if (block === null) return undefined;
  const out = /^\s*out\s*:\s*(['"])([^'"]+)\1\s*,?\s*$/mu.exec(block[1]);
  if (out === null) return undefined;
  const value = out[2].replaceAll('\\', '/').replace(/^\.\//u, '');
  return value === '' ? undefined : value;
}

/**
 * Whether source text imports the shared UI primitives package.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function importsPrimitives(text) {
  const code = stripCommentsOnly(text);
  return /(?:from\s*|require\s*\(\s*|import\s*\(\s*)['"]@deepseek-ai\/dsh-client-ui-primitives\/client['"]/u.test(code);
}
