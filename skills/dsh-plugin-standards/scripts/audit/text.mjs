/**
 * Pure text scanners for audit-plugin: line counting, comment/string/regex
 * stripping and the `any` and raw-control patterns.
 *
 * The scanners are lexical rather than a full parser, so the audit stays
 * dependency-free and works on TypeScript, JavaScript and JSX.
 */

/** Count physical lines, not counting a trailing newline as an extra line. */
export function countLines(text) {
  if (text.length === 0) return 0;
  const lines = text.split('\n');
  if (text.endsWith('\n')) lines.pop();
  return lines.length;
}

/**
 * Whether the leading comment block of a file carries a generated banner.
 *
 * Only the first 10 lines are inspected, and only up to the first
 * non-blank, non-comment line. The block counts when it contains an
 * `@generated` token, or both a generated marker (`generated` or
 * `auto-generated`) and a do-not-edit instruction. A passing mention of
 * generation, or a banner after code has started, does not count.
 *
 * @param {string} text - source file content.
 * @returns {boolean}
 */
export function hasGeneratedBanner(text) {
  const collected = [];
  let inBlock = false;
  for (const line of text.split('\n').slice(0, 10)) {
    const trimmed = line.trim();
    if (inBlock) {
      collected.push(line);
      const close = line.indexOf('*/');
      if (close !== -1) {
        inBlock = false;
        if (line.slice(close + 2).trim() !== '') break;
      }
      continue;
    }
    if (trimmed === '') continue;
    if (trimmed.startsWith('//')) {
      collected.push(line);
      continue;
    }
    if (trimmed.startsWith('/*')) {
      collected.push(line);
      const close = line.indexOf('*/', line.indexOf('/*') + 2);
      if (close === -1) {
        inBlock = true;
      } else if (line.slice(close + 2).trim() !== '') {
        break;
      }
      continue;
    }
    break;
  }
  const block = collected.join('\n').toLowerCase();
  if (/@generated\b/u.test(block)) return true;
  const generated = /\bgenerated\b/u.test(block);
  const doNotEdit = /do\s+not\s+edit|don't\s+edit|do-not-edit/u.test(block);
  return generated && doNotEdit;
}

/** 1-based line number of a character offset. */
export function lineAt(text, index) {
  let line = 1;
  for (let cursor = 0; cursor < index && cursor < text.length; cursor += 1) {
    if (text[cursor] === '\n') line += 1;
  }
  return line;
}

const REGEX_PREFIX_CHARS = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '<', '>']);
const REGEX_PREFIX_WORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'new', 'throw', 'yield', 'await', 'else', 'do']);

/** Whether a slash at an offset starts a regex literal by its preceding token. */
function isRegexStart(text, index) {
  let cursor = index - 1;
  while (cursor >= 0 && /\s/u.test(text[cursor])) cursor -= 1;
  if (cursor < 0) return true;
  if (REGEX_PREFIX_CHARS.has(text[cursor])) return true;
  const word = text.slice(0, cursor + 1).match(/([A-Za-z_$][\w$]*)$/u);
  return word !== null && REGEX_PREFIX_WORDS.has(word[1]);
}

/** End offset after a regex literal, or -1 when the slash is division. */
function regexEnd(text, start) {
  let index = start + 1;
  let escaped = false;
  let inClass = false;
  while (index < text.length) {
    const character = text[index];
    if (character === '\n' || character === '\r') return -1;
    if (escaped) {
      escaped = false;
      index += 1;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      index += 1;
      continue;
    }
    if (character === '[') {
      inClass = true;
      index += 1;
      continue;
    }
    if (character === ']') {
      inClass = false;
      index += 1;
      continue;
    }
    if (character === '/' && !inClass) return index + 1;
    index += 1;
  }
  return -1;
}

/** Copy strings verbatim while blanking comments and regex literals. */
export function stripCommentsOnly(text) {
  let out = '';
  let index = 0;
  const length = text.length;
  while (index < length) {
    const character = text[index];
    const next = text[index + 1];
    if (character === '/' && next === '/') {
      while (index < length && text[index] !== '\n') {
        out += ' ';
        index += 1;
      }
      continue;
    }
    if (character === '/' && next === '*') {
      out += '  ';
      index += 2;
      while (index < length && !(text[index] === '*' && text[index + 1] === '/')) {
        out += text[index] === '\n' ? '\n' : ' ';
        index += 1;
      }
      if (index < length) {
        out += '  ';
        index += 2;
      }
      continue;
    }
    if (character === '/' && isRegexStart(text, index)) {
      const end = regexEnd(text, index);
      if (end !== -1) {
        out += ' '.repeat(end - index);
        index = end;
        continue;
      }
    }
    if (character === '"' || character === "'") {
      out += character;
      index += 1;
      while (index < length && text[index] !== character) {
        if (text[index] === '\\' && index + 1 < length) {
          out += text[index] + text[index + 1];
          index += 2;
          continue;
        }
        out += text[index];
        if (text[index] === '\n') {
          index += 1;
          break;
        }
        index += 1;
      }
      if (index < length && text[index] === character) {
        out += character;
        index += 1;
      }
      continue;
    }
    if (character === '`') {
      out += character;
      index += 1;
      while (index < length && text[index] !== '`') {
        if (text[index] === '\\' && index + 1 < length) {
          out += text[index] + text[index + 1];
          index += 2;
          continue;
        }
        out += text[index];
        index += 1;
      }
      if (index < length) {
        out += '`';
        index += 1;
      }
      continue;
    }
    out += character;
    index += 1;
  }
  return out;
}

/** Blank comments, strings, template literals and regex literals, preserving offsets and newlines. */
export function stripCodeNoise(text) {
  let out = '';
  let index = 0;
  const length = text.length;
  while (index < length) {
    const character = text[index];
    const next = text[index + 1];
    if (character === '/' && next === '/') {
      while (index < length && text[index] !== '\n') {
        out += ' ';
        index += 1;
      }
      continue;
    }
    if (character === '/' && next === '*') {
      out += '  ';
      index += 2;
      while (index < length && !(text[index] === '*' && text[index + 1] === '/')) {
        out += text[index] === '\n' ? '\n' : ' ';
        index += 1;
      }
      if (index < length) {
        out += '  ';
        index += 2;
      }
      continue;
    }
    if (character === '/' && isRegexStart(text, index)) {
      const end = regexEnd(text, index);
      if (end !== -1) {
        out += ' '.repeat(end - index);
        index = end;
        continue;
      }
    }
    if (character === '"' || character === "'" || character === '`') {
      const quote = character;
      out += ' ';
      index += 1;
      while (index < length && text[index] !== quote) {
        if (text[index] === '\\' && index + 1 < length) {
          out += '  ';
          index += 2;
          continue;
        }
        if (text[index] === '\n') {
          out += '\n';
          index += 1;
          break;
        }
        out += ' ';
        index += 1;
      }
      if (index < length && text[index] === quote) {
        out += ' ';
        index += 1;
      }
      continue;
    }
    out += character;
    index += 1;
  }
  return out;
}

const ANY_PATTERN = /(?::\s*any\b|\bas\s+any\b|\bany\s*\[\s*\]|<\s*any\s*[,>]|,\s*any\b|\|\s*any\b|\bany\s*\|)/gu;

/**
 * Find TypeScript `any` type usages after stripping comments and literals.
 *
 * @param {string} text - source file content.
 * @returns {Array<{line: number, match: string}>}
 */
export function scanAny(text) {
  const code = stripCodeNoise(text);
  const hits = [];
  const seenLines = new Set();
  ANY_PATTERN.lastIndex = 0;
  let match;
  while ((match = ANY_PATTERN.exec(code)) !== null) {
    const line = lineAt(code, match.index);
    if (seenLines.has(line)) continue;
    seenLines.add(line);
    hits.push({ line, match: match[0].trim() });
  }
  return hits;
}

const RAW_ELEMENT = /<\s*(select|button|input)(?=[\s/>])/gu;
const RAW_FACTORY = /\b(?:h|create|createElement)\s*\(\s*(['"])(select|button|input)\1/gu;

/**
 * Find raw select, button and input controls in client source.
 *
 * @param {string} text - source file content.
 * @returns {Array<{line: number, element: string}>}
 */
export function scanRawControls(text) {
  const code = stripCommentsOnly(text);
  const hits = [];
  const seen = new Set();
  for (const [pattern, group] of [[RAW_ELEMENT, 1], [RAW_FACTORY, 2]]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(code)) !== null) {
      const element = match[group];
      const line = lineAt(code, match.index);
      const key = `${line}:${element}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({ line, element });
    }
  }
  return hits.sort((left, right) => left.line - right.line);
}
