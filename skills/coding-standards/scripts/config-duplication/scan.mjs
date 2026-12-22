/**
 * Pure scanner for numeric and string constants duplicated across source files.
 *
 * The lexer skips comments, strings, template literals and regex literals and
 * extracts constant declarations and object properties whose initializer is a
 * string literal or a pure numeric expression. Numeric expressions are
 * evaluated with a small recursive-descent parser; eval and Function are never
 * used. Values are grouped across distinct hand-written production files.
 */

const TUNABLE_NAME = /MAX|MIN|LIMIT|SIZE|BYTES|TIMEOUT|TTL|INTERVAL|CAP|THRESHOLD|RETRY|DELAY|WINDOW|DEPTH|LENGTH|CHARS|COUNT|RATE|AGE|DAYS|SECONDS|MS|PORT|BUDGET|QUOTA|DEFAULT/iu;
const MESSAGE_NAME = /MSG|MESSAGE|ERROR|LABEL|TITLE|HINT|DESCRIPTION|TEXT|WORD/iu;
const TRIVIAL_NUMBERS = new Set([0, 1, 2, 3, 4, 5, 10]);
const SIMPLE_ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };
const HEX_WIDTH = { x: 2, u: 4 };
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'vendor', 'fixtures', '__fixtures__', 'snapshots', '__snapshots__', 'testdata', 'test-data', 'test_data', 'test', 'tests', '__tests__']);
const OPERATORS = ['>>>=', '===', '!==', '>>>', '<<=', '>>=', '**=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '...', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>', '{', '}', '(', ')', '[', ']', '.', ',', ';', ':', '?', '=', '+', '-', '*', '/', '%', '<', '>', '!', '&', '|', '^', '~'].sort((left, right) => right.length - left.length);
const OPERATOR_RE = new RegExp(OPERATORS.map((op) => op.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|'), 'yu');
const NUMBER_RE = /(?:0[xX][0-9a-fA-F](?:_?[0-9a-fA-F])*|0[bB][01](?:_?[01])*|0[oO][0-7](?:_?[0-7])*|(?:\d(?:_?\d)*\.?(?:\d(?:_?\d)*)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?)/uy;
const IDENT_RE = /[$A-Za-z_][\w$]*/uy;
const REGEX_PREFIX_PUNCTUATION = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '<', '>', '=>', '&&', '||', '??', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=']);
const REGEX_PREFIX_WORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'new', 'throw', 'yield', 'await', 'else', 'do']);
const BINARY_PRECEDENCE = new Map([['<<', 1], ['>>', 1], ['>>>', 1], ['+', 2], ['-', 2], ['*', 3], ['/', 3], ['**', 4]]);
const SAME_LINE_TERMINATORS = new Set([';', ',', '}', ')', ']']);
const CONTINUATION_PUNCTUATION = new Set(['(', '[', '.', '?.', '+', '-', '*', '/', '%', '**', '<<', '>>', '>>>', '<', '<=', '>', '>=', '==', '!=', '===', '!==', '&', '|', '^', '&&', '||', '??', '?', ':', '=>', '=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=']);

function normalizeRelative(relative) {
  return String(relative).replaceAll('\\', '/').replace(/^\.\//u, '');
}

function isSkippedPath(relative) {
  const parts = normalizeRelative(relative).split('/');
  const name = parts.pop() ?? '';
  if (parts.some((part) => SKIP_DIRS.has(part))) return true;
  return /\.(?:test|spec)\.[^.]+$/u.test(name) || /\.d\.[cm]?ts$/u.test(name) || /\.min\.(?:js|mjs|cjs)$/u.test(name);
}

function hasGeneratedBanner(text) {
  const match = /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/))*/.exec(text.slice(0, 2000));
  const header = (match?.[0] ?? '').toLowerCase();
  return /@generated\b/u.test(header) || (/\bgenerated\b/u.test(header) && /do\s+not\s+edit|don't\s+edit|do-not-edit/u.test(header));
}

function isMinifiedText(text) {
  return text.length >= 1000 && text.length / text.split('\n').length > 400;
}

/** Whether a file record is hand-written production source safe to scan. */
export function isScannableFile(file) {
  if (typeof file?.relative !== 'string' || typeof file.text !== 'string') return false;
  const relative = normalizeRelative(file.relative);
  return !isSkippedPath(relative) && !hasGeneratedBanner(file.text) && !isMinifiedText(file.text);
}

function matchSticky(pattern, text, index) {
  pattern.lastIndex = index;
  return pattern.exec(text);
}

function countNewlines(text, start, end) {
  let count = 0;
  for (let index = start; index < end; index += 1) if (text[index] === '\n') count += 1;
  return count;
}

function canStartRegex(previous) {
  if (previous === null) return true;
  if (previous.type === 'punct') return REGEX_PREFIX_PUNCTUATION.has(previous.value);
  if (previous.type === 'ident') return REGEX_PREFIX_WORDS.has(previous.value);
  return false;
}

function readEscape(text, index) {
  const next = text[index + 1];
  if (next === undefined) return { value: '\\', end: index + 1 };
  if (next === '\n') return { value: '', end: index + 2 };
  if (next === '\r') return { value: '', end: text[index + 2] === '\n' ? index + 3 : index + 2 };
  const width = HEX_WIDTH[next];
  if (width !== undefined) {
    const hex = text.slice(index + 2, index + 2 + width);
    if (hex.length === width && /^[0-9a-fA-F]+$/u.test(hex)) {
      return { value: String.fromCharCode(Number.parseInt(hex, 16)), end: index + 2 + width };
    }
    return { value: next, end: index + 2 };
  }
  return { value: Object.hasOwn(SIMPLE_ESCAPES, next) ? SIMPLE_ESCAPES[next] : next, end: index + 2 };
}

function readQuotedString(text, start, quote) {
  let index = start + 1;
  let value = '';
  while (index < text.length) {
    const character = text[index];
    if (character === quote) return { value, end: index + 1, unterminated: false };
    if (character === '\n' || character === '\r') return { value, end: index, unterminated: true };
    if (character !== '\\') { value += character; index += 1; continue; }
    const escape = readEscape(text, index);
    value += escape.value;
    index = escape.end;
  }
  return { value, end: index, unterminated: true };
}

function skipTemplateExpression(text, start) {
  let index = start;
  let depth = 1;
  while (index < text.length && depth > 0) {
    const character = text[index];
    if (character === "'" || character === '"') index = readQuotedString(text, index, character).end;
    else if (character === '`') index = readTemplate(text, index).end;
    else if (character === '/' && text[index + 1] === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
    } else if (character === '/' && text[index + 1] === '*') {
      const close = text.indexOf('*/', index + 2);
      index = close === -1 ? text.length : close + 2;
    } else if (character === '{') { depth += 1; index += 1; }
    else if (character === '}') { depth -= 1; index += 1; }
    else index += 1;
  }
  return index;
}

function readTemplate(text, start) {
  let index = start + 1;
  let value = '';
  let hasExpr = false;
  while (index < text.length) {
    const character = text[index];
    if (character === '`') return { value, end: index + 1, hasExpr, unterminated: false };
    if (character === '\\') {
      const escape = readEscape(text, index);
      value += escape.value;
      index = escape.end;
      continue;
    }
    if (character === '$' && text[index + 1] === '{') { hasExpr = true; index = skipTemplateExpression(text, index + 2); continue; }
    value += character;
    index += 1;
  }
  return { value, end: index, hasExpr, unterminated: true };
}

function regexEnd(text, start) {
  let index = start + 1;
  let escaped = false;
  let inClass = false;
  while (index < text.length) {
    const character = text[index];
    if (character === '\n' || character === '\r') return -1;
    if (escaped) escaped = false;
    else if (character === '\\') escaped = true;
    else if (character === '[') inClass = true;
    else if (character === ']') inClass = false;
    else if (character === '/' && !inClass) return index + 1;
    index += 1;
  }
  return -1;
}

/** Split source text into tokens, skipping whitespace, comments, strings, templates and regex literals. */
export function tokenize(text) {
  const tokens = [];
  let index = 0;
  let line = 1;
  let previous = null;
  const push = (type, value, start, end, extra = {}) => {
    const token = { type, value, start, end, line, ...extra };
    tokens.push(token);
    previous = token;
    index = end;
    line += countNewlines(text, start, end);
  };
  while (index < text.length) {
    const character = text[index];
    const next = text[index + 1];
    if (/\s/u.test(character)) {
      if (character === '\n') line += 1;
      index += 1;
    } else if (character === '/' && next === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
    } else if (character === '/' && next === '*') {
      const close = text.indexOf('*/', index + 2);
      const end = close === -1 ? text.length : close + 2;
      line += countNewlines(text, index, end);
      index = end;
    } else if (character === '"' || character === "'") {
      const result = readQuotedString(text, index, character);
      push(result.unterminated ? 'unknown' : 'string', result.value, index, result.end);
    } else if (character === '`') {
      const result = readTemplate(text, index);
      if (result.hasExpr || result.unterminated) push('template', text.slice(index, result.end), index, result.end);
      else push('string', result.value, index, result.end, { template: true });
    } else if (character === '/' && canStartRegex(previous)) {
      const end = regexEnd(text, index);
      if (end === -1) {
        push('punct', '/', index, index + 1);
      } else {
        let after = end;
        while (after < text.length && /[a-z]/iu.test(text[after])) after += 1;
        push('regex', text.slice(index, after), index, after);
      }
    } else if (/[0-9]/u.test(character) || (character === '.' && /[0-9]/u.test(next ?? ''))) {
      const match = matchSticky(NUMBER_RE, text, index);
      if (match === null) {
        index += 1;
      } else {
        let end = index + match[0].length;
        if (end < text.length && /[A-Za-z0-9_$]/u.test(text[end])) {
          while (end < text.length && /[A-Za-z0-9_$]/u.test(text[end])) end += 1;
          push('unknown', text.slice(index, end), index, end);
        } else {
          push('number', Number(match[0].replaceAll('_', '')), index, end);
        }
      }
    } else if (/[A-Za-z_$]/u.test(character)) {
      const match = matchSticky(IDENT_RE, text, index);
      if (match === null) index += 1;
      else push('ident', match[0], index, index + match[0].length);
    } else {
      const operator = matchSticky(OPERATOR_RE, text, index);
      if (operator === null) index += 1;
      else push('punct', operator[0], index, index + operator[0].length);
    }
  }
  return tokens;
}

function applyBinary(operator, left, right) {
  if (operator === '+') return left + right;
  if (operator === '-') return left - right;
  if (operator === '*') return left * right;
  if (operator === '/') return left / right;
  if (operator === '**') return left ** right;
  if (operator === '<<') return left << right;
  if (operator === '>>') return left >> right;
  return left >>> right;
}

function parseExpression(tokens, start) {
  let position = start;
  let failed = false;
  const fail = () => { failed = true; return { kind: 'number', value: Number.NaN }; };
  const primary = () => {
    const token = tokens[position];
    if (token?.type === 'number' || token?.type === 'string') {
      position += 1;
      return { kind: token.type === 'number' ? 'number' : 'string', value: token.value };
    }
    if (token?.type !== 'punct' || token.value !== '(') return fail();
    position += 1;
    const inner = binary(1);
    if (tokens[position]?.type !== 'punct' || tokens[position].value !== ')') return fail();
    position += 1;
    return inner;
  };
  const unary = () => {
    const token = tokens[position];
    if (token?.type !== 'punct' || (token.value !== '+' && token.value !== '-')) return primary();
    position += 1;
    const operand = unary();
    return operand.kind === 'number' ? { kind: 'number', value: token.value === '-' ? -operand.value : +operand.value } : fail();
  };
  const binary = (minimum) => {
    let left = unary();
    while (!failed) {
      const token = tokens[position];
      const precedence = token?.type === 'punct' ? BINARY_PRECEDENCE.get(token.value) : undefined;
      if (precedence === undefined || precedence < minimum) break;
      if (left.kind !== 'number') { failed = true; break; }
      position += 1;
      const right = binary(token.value === '**' ? precedence : precedence + 1);
      if (failed || right.kind !== 'number') { failed = true; break; }
      left = { kind: 'number', value: applyBinary(token.value, left.value, right.value) };
    }
    return left;
  };
  const result = binary(1);
  return failed ? null : { kind: result.kind, value: result.value, endIndex: position };
}

function isDeclarationTerminator(next, endToken) {
  if (next === undefined) return true;
  if (next.type === 'punct' && SAME_LINE_TERMINATORS.has(next.value)) return true;
  if (next.line <= endToken.line) return false;
  if (next.type === 'punct' && CONTINUATION_PUNCTUATION.has(next.value)) return false;
  return !(next.type === 'ident' && (next.value === 'in' || next.value === 'instanceof'));
}

function isCandidateAllowed(name, kind, value) {
  if (!TUNABLE_NAME.test(name)) return false;
  if (kind === 'number') return Number.isFinite(value) && !TRIVIAL_NUMBERS.has(value);
  return value.length > 0 && !/\s/u.test(value) && !MESSAGE_NAME.test(name);
}

/** Derive a deterministic lowerCamelCase config key from a constant name. */
export function suggestKey(name) {
  if (!/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/u.test(name)) return name;
  const parts = name.split('_').filter(Boolean);
  if (parts[0] === 'DEFAULT' && parts.length > 1) parts.shift();
  const [first, ...rest] = parts;
  return first.toLowerCase() + rest.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join('');
}

/** Extract allowed constant candidates from one source text. */
export function extractConstants(text) {
  const source = text.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  const tokens = tokenize(source);
  const candidates = [];
  const seenSpans = new Set();
  const add = (nameToken, expression, parsed, spanStart, spanEnd) => {
    const span = `${spanStart}:${spanEnd}`;
    if (!isCandidateAllowed(nameToken.value, parsed.kind, parsed.value) || seenSpans.has(span)) return;
    seenSpans.add(span);
    candidates.push({ line: nameToken.line, name: nameToken.value, expression, kind: parsed.kind, value: parsed.value, suggestedKey: suggestKey(nameToken.value) });
  };
  const clean = (start, end) => source.slice(start, end).replace(/\s+/gu, ' ').trim();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.type !== 'ident') continue;
    if (token.value === 'const' || token.value === 'let' || token.value === 'var') {
      const nameToken = tokens[index + 1];
      if (nameToken?.type !== 'ident') continue;
      const afterName = tokens[index + 2];
      let equals = -1;
      if (afterName?.type === 'punct' && afterName.value === '=') equals = index + 2;
      else if (afterName?.type === 'punct' && afterName.value === ':') {
        const stop = tokens.findIndex((item, cursor) => cursor > index + 2 && item.type === 'punct' && (item.value === '=' || [';', ',', '{', '}'].includes(item.value)));
        if (stop !== -1 && tokens[stop].value === '=') equals = stop;
      }
      if (equals === -1) continue;
      const parsed = parseExpression(tokens, equals + 1);
      if (parsed === null) continue;
      const endToken = tokens[parsed.endIndex - 1];
      if (endToken === undefined || !isDeclarationTerminator(tokens[parsed.endIndex], endToken)) continue;
      add(nameToken, clean(tokens[equals + 1].start, endToken.end), parsed, nameToken.start, endToken.end);
      continue;
    }
    const colon = tokens[index + 1];
    if (colon?.type !== 'punct' || colon.value !== ':') continue;
    const previous = tokens[index - 1];
    if (previous?.type !== 'punct' || (previous.value !== '{' && previous.value !== ',')) continue;
    const parsed = parseExpression(tokens, index + 2);
    if (parsed === null) continue;
    const endToken = tokens[parsed.endIndex - 1];
    const next = tokens[parsed.endIndex];
    if (endToken === undefined || (next !== undefined && !(next.type === 'punct' && (next.value === ',' || next.value === '}')))) continue;
    add(token, clean(tokens[index + 2].start, endToken.end), parsed, token.start, endToken.end);
  }
  return candidates;
}

function compareValues(left, right) {
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  return String(left).localeCompare(String(right));
}

/** Find constants whose value appears in two or more distinct source files. */
export function findDuplicatedConstants(files) {
  const groups = new Map();
  for (const file of files ?? []) {
    if (!isScannableFile(file)) continue;
    const relative = normalizeRelative(file.relative);
    for (const candidate of extractConstants(file.text)) {
      const key = `${candidate.kind === 'number' ? 'n' : 's'}:${String(candidate.value)}`;
      const item = { ...candidate, file: relative };
      if (groups.has(key)) groups.get(key).push(item);
      else groups.set(key, [item]);
    }
  }
  const findings = [];
  for (const group of groups.values()) {
    if (new Set(group.map((item) => item.file)).size < 2) continue;
    for (const item of group) {
      const others = group
        .filter((other) => other.file !== item.file)
        .map((other) => ({ file: other.file, line: other.line, name: other.name }))
        .sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line || left.name.localeCompare(right.name));
      findings.push({ file: item.file, line: item.line, name: item.name, expression: item.expression, value: item.value, suggestedKey: item.suggestedKey, others });
    }
  }
  return findings.sort((left, right) =>
    left.file.localeCompare(right.file) || left.line - right.line || left.name.localeCompare(right.name) || compareValues(left.value, right.value),
  );
}
