/**
 * Dependency-free Rust lexer and delimiter validation for agents-index.
 *
 * Keeps comments in a separate list so the Rust parser can read doc
 * comments, and rejects unbalanced delimiters, unclosed strings and
 * unclosed comments with `parse error at line N: ...`.
 */

const IDENT_START = /[\p{XID_Start}]/u
const IDENT_CONTINUE = /[\p{XID_Continue}]/u
const OPERATORS = ['->', '=>']
const PAIRS = { '(': ')', '[': ']', '{': '}' }
const CLOSING = { ')': '(', ']': '[', '}': '{' }

/**
 * Tokenize Rust source and validate delimiter balance.
 *
 * @param {string} text - Rust source text.
 * @returns {{tokens: object[], comments: object[], matching: Map<number, number>}}
 */
export function lexRust(text) {
  const lineStarts = [0]
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') lineStarts.push(index + 1)
  }
  const lineAt = (offset) => {
    let low = 0
    let high = lineStarts.length - 1
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (lineStarts[middle] <= offset) low = middle
      else high = middle - 1
    }
    return low + 1
  }
  const fail = (offset, message) => {
    throw new Error(`parse error at line ${lineAt(offset)}: ${message}`)
  }
  const tokens = []
  const comments = []
  const token = (type, start, end) => {
    tokens.push({ type, value: text.slice(start, end), start, end, line: lineAt(start) })
  }
  const comment = (kind, start, end) => {
    comments.push({ kind, start, end, text: text.slice(start, end) })
  }
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (isWhitespace(char)) index += 1
    else if (char === '/' && text[index + 1] === '/') {
      const start = index
      let end = index + 2
      while (end < text.length && text[end] !== '\n') end += 1
      const raw = text.slice(start, end)
      if (raw.startsWith('///') && !raw.startsWith('////')) comment('doc-line', start, end)
      else if (raw.startsWith('//!')) comment('inner-doc-line', start, end)
      else comment('line', start, end)
      index = end
    } else if (char === '/' && text[index + 1] === '*') {
      const start = index
      let depth = 1
      let end = index + 2
      while (end < text.length && depth > 0) {
        if (text[end] === '/' && text[end + 1] === '*') {
          depth += 1
          end += 2
        } else if (text[end] === '*' && text[end + 1] === '/') {
          depth -= 1
          end += 2
        } else end += 1
      }
      if (depth > 0) fail(start, 'unclosed block comment')
      const raw = text.slice(start, end)
      if (raw.startsWith('/**') && !raw.startsWith('/**/')) comment('doc-block', start, end)
      else if (raw.startsWith('/*!')) comment('inner-doc-block', start, end)
      else comment('block', start, end)
      index = end
    } else if (rawStringPrefix(text, index)) {
      const end = rawStringEnd(text, index, fail)
      token('string', index, end)
      index = end
    } else if ((char === 'b' || char === 'c') && text[index + 1] === '"') {
      const end = stringEnd(text, index + 1, fail)
      token('string', index, end)
      index = end
    } else if (char === 'b' && text[index + 1] === "'") {
      const end = quoteEnd(text, index + 1, fail).end
      token('char', index, end)
      index = end
    } else if (char === 'r' && text[index + 1] === '#' && isIdentStart(text, index + 2)) {
      let end = index + 2
      while (end < text.length && isIdentContinue(text, end)) end += charLength(text, end)
      token('ident', index, end)
      index = end
    } else if (char === '"') {
      const end = stringEnd(text, index, fail)
      token('string', index, end)
      index = end
    } else if (char === "'") {
      const { type, end } = quoteEnd(text, index, fail)
      token(type, index, end)
      index = end
    } else if (char >= '0' && char <= '9') {
      const end = numberEnd(text, index)
      token('number', index, end)
      index = end
    } else if (isIdentStart(text, index)) {
      let end = index
      while (end < text.length && isIdentContinue(text, end)) end += charLength(text, end)
      token('ident', index, end)
      index = end
    } else {
      const operator = OPERATORS.find((value) => text.startsWith(value, index))
      const end = index + (operator === undefined ? 1 : operator.length)
      token('punct', index, end)
      index = end
    }
  }
  return { tokens, comments, matching: matchDelimiters(tokens) }
}

function rawStringPrefix(text, index) {
  let cursor = index
  if (text[cursor] === 'b' || text[cursor] === 'c') cursor += 1
  else if (text[cursor] !== 'r') return false
  if (text[cursor] !== 'r') return false
  cursor += 1
  while (text[cursor] === '#') cursor += 1
  return text[cursor] === '"'
}

function rawStringEnd(text, start, fail) {
  let index = start
  if (text[index] === 'b' || text[index] === 'c') index += 1
  index += 1
  let hashes = 0
  while (text[index] === '#') {
    hashes += 1
    index += 1
  }
  index += 1
  while (index < text.length) {
    if (text[index] === '"') {
      let cursor = index + 1
      let count = 0
      while (count < hashes && text[cursor] === '#') {
        count += 1
        cursor += 1
      }
      if (count === hashes) return cursor
    }
    index += 1
  }
  fail(start, 'unclosed raw string literal')
}

function stringEnd(text, quote, fail) {
  let index = quote + 1
  while (index < text.length) {
    if (text[index] === '\\') {
      if (index + 1 >= text.length) break
      index += 2
    } else if (text[index] === '"') return index + 1
    else index += 1
  }
  fail(quote, 'unclosed string literal')
}

function quoteEnd(text, start, fail) {
  const next = start + 1
  if (next >= text.length) fail(start, 'unclosed character literal')
  if (text[next] === '\\') {
    let index = next + 1
    if (index >= text.length) fail(start, 'unclosed character literal')
    if (text[index] === 'x') index += 3
    else if (text[index] === 'u' && text[index + 1] === '{') {
      index += 2
      while (index < text.length && text[index] !== '}') {
        if (text[index] === '\n') fail(start, 'unclosed character literal')
        index += 1
      }
      if (index >= text.length) fail(start, 'unclosed character literal')
      index += 1
    } else index += charLength(text, index)
    if (text[index] !== "'") fail(start, 'unclosed character literal')
    return { type: 'char', end: index + 1 }
  }
  const point = codePoint(text, next)
  if (point && point !== '\n' && point !== '\r') {
    const after = next + point.length
    if (text[after] === "'") return { type: 'char', end: after + 1 }
  }
  if (isIdentStart(text, next)) {
    let index = next
    while (index < text.length && isIdentContinue(text, index)) index += charLength(text, index)
    return { type: 'lifetime', end: index }
  }
  return { type: 'punct', end: next }
}

function numberEnd(text, start) {
  let index = start
  while (index < text.length && /[0-9A-Za-z_]/.test(text[index])) index += 1
  if (text[index] === '.' && /[0-9]/.test(text[index + 1] ?? '')) {
    index += 1
    while (index < text.length && /[0-9A-Za-z_]/.test(text[index])) index += 1
  }
  return index
}

function isWhitespace(char) {
  return (
    char === ' ' || char === '\t' || char === '\n' || char === '\r' ||
    char === '\uFEFF' || char === '\f' || char === '\v'
  )
}

function codePoint(text, index) {
  const code = text.codePointAt(index)
  return code === undefined ? '' : String.fromCodePoint(code)
}

function charLength(text, index) {
  const code = text.codePointAt(index)
  return code === undefined ? 0 : code > 0xffff ? 2 : 1
}

function isIdentStart(text, index) {
  const point = codePoint(text, index)
  return point === '_' || (point !== '' && IDENT_START.test(point))
}

function isIdentContinue(text, index) {
  const point = codePoint(text, index)
  return point === '_' || (point !== '' && IDENT_CONTINUE.test(point))
}

function matchDelimiters(tokens) {
  const matching = new Map()
  const stack = []
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.type !== 'punct') continue
    if (PAIRS[token.value]) {
      stack.push(index)
      continue
    }
    if (!CLOSING[token.value]) continue
    const open = stack.pop()
    if (open === undefined) {
      throw new Error(`parse error at line ${token.line}: unexpected '${token.value}'`)
    }
    const opening = tokens[open]
    if (opening.value !== CLOSING[token.value]) {
      throw new Error(
        `parse error at line ${token.line}: expected '${PAIRS[opening.value]}' to close '${opening.value}' from line ${opening.line}`,
      )
    }
    matching.set(open, index)
    matching.set(index, open)
  }
  if (stack.length > 0) {
    const opening = tokens[stack[stack.length - 1]]
    throw new Error(`parse error at line ${opening.line}: unclosed '${opening.value}'`)
  }
  return matching
}
