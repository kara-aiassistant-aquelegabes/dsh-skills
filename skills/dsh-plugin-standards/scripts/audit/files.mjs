/**
 * File discovery and source-level finders for audit-plugin.
 *
 * Discovery skips generated, vendored, fixture and test-data folders. The
 * finders use the comment-stripping scanners in text.mjs.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { countLines, lineAt, stripCommentsOnly } from './text.mjs';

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
 * Whether source text imports the shared UI primitives package.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function importsPrimitives(text) {
  const code = stripCommentsOnly(text);
  return /(?:from\s*|require\s*\(\s*|import\s*\(\s*)['"]@deepseek-ai\/dsh-client-ui-primitives\/client['"]/u.test(code);
}
