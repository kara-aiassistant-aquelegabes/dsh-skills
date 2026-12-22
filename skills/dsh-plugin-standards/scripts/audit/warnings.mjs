/**
 * Warning rules of audit-plugin: detached method casts and duplicated
 * configuration constants.
 *
 * Both rules are lexical and warning-only: they never turn `ok` to false.
 */
import { isTestPath } from './files.mjs';
import { hasGeneratedBanner, lineAt, stripCodeNoise } from './text.mjs';

/** Declaration of a method cast to a function type. */
const DETACHED_DECLARATION = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;\n]+)?=\s*([A-Za-z_$][\w$]*(?:\s*\??\.\s*[A-Za-z_$][\w$]*)+)\s+as\s+/gu;

/** Sibling scanner path relative to this module. */
const SCANNER_URL = new URL('../../../coding-standards/scripts/config-duplication/scan.mjs', import.meta.url);

/** Escape a literal string for RegExp construction. */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** Index of the first non-whitespace character at or after an offset. */
function skipWhitespace(text, index) {
  let cursor = index;
  while (cursor < text.length && /\s/u.test(text[cursor])) cursor += 1;
  return cursor;
}

/** End offset after a balanced parenthesized group, or -1 when unclosed within a bound. */
function closingParenEnd(text, open) {
  let depth = 0;
  const limit = Math.min(text.length, open + 2000);
  for (let index = open; index < limit; index += 1) {
    const character = text[index];
    if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

/**
 * Whether the type at an offset is visibly a function type: an arrow
 * signature with a parenthesized parameter list, a parenthesized arrow
 * signature, or `Function`.
 */
function isFunctionType(text, start, depth = 0) {
  if (depth > 4) return false;
  const cursor = skipWhitespace(text, start);
  if (/^Function\b/u.test(text.slice(cursor, cursor + 9))) return true;
  if (text[cursor] !== '(') return false;
  const end = closingParenEnd(text, cursor);
  if (end === -1) return false;
  const after = skipWhitespace(text, end);
  if (text.startsWith('=>', after)) return true;
  return isFunctionType(text.slice(cursor + 1, end - 1), 0, depth + 1);
}

/** Whether the stripped code calls a variable as a bare function, not through `.call` or `.bind`. */
function isInvokedBare(code, variable) {
  const pattern = new RegExp(`(?<![.\\w$])${escapeRegExp(variable)}\\s*(?:\\?\\.\\s*)?\\(`, 'gu');
  let match;
  while ((match = pattern.exec(code)) !== null) {
    const before = code.slice(Math.max(0, match.index - 20), match.index);
    if (/(?:\bfunction\s*|\bclass\s*)$/u.test(before)) continue;
    return true;
  }
  return false;
}

/**
 * Find method casts invoked without their receiver in non-test source files.
 *
 * Each finding names the method chain, the local variable and the 1-based
 * line of the cast declaration.
 *
 * @param {Array<{relative: string, text: string}>} files - discovered source files.
 * @returns {Array<{file: string, line: number, method: string, variable: string}>}
 */
export function findDetachedMethodCasts(files) {
  const findings = [];
  for (const file of files ?? []) {
    if (typeof file?.relative !== 'string' || typeof file.text !== 'string') continue;
    if (isTestPath(file.relative) || hasGeneratedBanner(file.text)) continue;
    const code = stripCodeNoise(file.text);
    const pattern = new RegExp(DETACHED_DECLARATION.source, 'gu');
    let match;
    while ((match = pattern.exec(code)) !== null) {
      const variable = match[1];
      const method = match[2].replace(/\s+/gu, '');
      if (!isFunctionType(code, pattern.lastIndex)) continue;
      if (!isInvokedBare(code, variable)) continue;
      findings.push({
        file: file.relative.replaceAll('\\', '/'),
        line: lineAt(code, match.index),
        method,
        variable,
      });
    }
  }
  return findings.sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.variable.localeCompare(right.variable),
  );
}

/**
 * Add a warning for each detached method cast invoked without its receiver.
 *
 * @param {{sourceFiles: Array<object>, addWarning: Function}} context
 * @returns {void}
 */
export function checkDetachedMethodCasts({ sourceFiles, addWarning }) {
  for (const finding of findDetachedMethodCasts(sourceFiles)) {
    addWarning(
      'detached-method-cast',
      finding.file,
      finding.line,
      `method "${finding.method}" is cast to a function type and invoked as "${finding.variable}(...)" without its receiver; keep ${finding.method}(...) or bind/call explicitly`,
    );
  }
}

/** Show a string finding value quoted and a numeric one bare. */
function formatValue(value) {
  return typeof value === 'string' ? `'${value}'` : String(value);
}

/**
 * Add a warning for each constant duplicated across production source files.
 *
 * The sibling coding-standards scanner filters tests, fixtures and generated
 * files itself. When the sibling skill is not installed, one warning names
 * the unavailable scanner and the audit continues.
 *
 * @param {{sourceFiles: Array<object>, addWarning: Function}} context
 * @returns {Promise<void>}
 */
export async function checkConfigDuplication({ sourceFiles, addWarning }) {
  let scanner;
  try {
    scanner = await import(SCANNER_URL.href);
  } catch {
    addWarning(
      'config-duplication',
      '.',
      1,
      'config-duplication scanner is unavailable (coding-standards/scripts/config-duplication/scan.mjs); skipped',
    );
    return;
  }
  if (typeof scanner?.findDuplicatedConstants !== 'function') {
    addWarning(
      'config-duplication',
      '.',
      1,
      'config-duplication scanner is unavailable (coding-standards/scripts/config-duplication/scan.mjs); skipped',
    );
    return;
  }
  let findings;
  try {
    findings = scanner.findDuplicatedConstants(sourceFiles);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    addWarning('config-duplication', '.', 1, `config-duplication scanner failed (${reason}); skipped`);
    return;
  }
  for (const finding of findings) {
    const others = (finding.others ?? [])
      .map((other) => `${other.name} at ${other.file}:${other.line}`)
      .join(', ');
    if (others === '') continue;
    addWarning(
      'config-duplication',
      finding.file,
      finding.line,
      `constant ${finding.name} = ${formatValue(finding.value)} duplicates ${others}; move shared limits or defaults to config.json`,
    );
  }
}
