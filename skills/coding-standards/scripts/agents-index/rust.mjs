/**
 * Rust function extraction for the AGENTS.md index generator.
 *
 * Walks the token stream produced by rust-lexer.mjs and records free
 * functions, impl and trait methods, nested and module functions with
 * their line ranges, parameters and doc-comment descriptions. Macros are
 * never expanded and rustc is never executed.
 */
import { lexRust } from './rust-lexer.mjs'

const DIRECTIVE =
  /^(?:TODO\b.*|FIXME\b.*|HACK\b.*|XXX\b.*|clippy(?:[:\s(].*)?$|rustfmt(?:[:\s(].*)?$|rust-analyzer\b.*|(?:allow|warn|deny|forbid|expect)\s*\(.*|#!?\[.*|eslint[- ].*|@ts-(?:ignore|expect-error|nocheck)\b.*|c8\s.*|istanbul\s.*|v8\s.*|prettier-ignore\b.*|noinspection\b.*)$/i
const IMPL_SKIP = new Set([
  'impl', 'for', 'dyn', 'mut', 'const', 'unsafe', 'extern', 'crate', 'self',
  'super', 'auto', 'default', 'safe', 'where', 'static', 'move',
])
const OPENERS = new Set(['(', '[', '{'])

/**
 * Parse Rust source into index functions.
 *
 * @param {string} text - Rust source text.
 * @returns {{name: string, startLine: number, endLine: number, parameters: string, description: string|null}[]}
 */
export function parseRustSource(text) {
  const { tokens, comments, matching } = lexRust(text)
  const functions = []
  scanRange({ text, tokens, comments, matching, functions }, 0, tokens.length, [])
  functions.sort(
    (left, right) =>
      left.startLine - right.startLine ||
      left.endLine - right.endLine ||
      left.name.localeCompare(right.name),
  )
  return functions
}

function findBody(tokens, matching, from, to, wantType = false) {
  let angle = 0
  let collect = wantType
  let typeName = null
  let index = from
  while (index < to) {
    const token = tokens[index]
    if (token.type === 'punct') {
      if (token.value === '<') {
        angle += 1
        index += 1
        continue
      }
      if (token.value === '>') {
        if (angle > 0) angle -= 1
        index += 1
        continue
      }
      if (token.value === '(' || token.value === '[') {
        const close = matching.get(index)
        index = close === undefined ? index + 1 : close + 1
        continue
      }
      if (token.value === '{') {
        const close = matching.get(index)
        if (angle === 0) return { body: index, type: typeName }
        index = close === undefined ? index + 1 : close + 1
        continue
      }
      if (token.value === ';' && angle === 0) return { next: index + 1, type: typeName }
      if (token.value === '}') return { next: index, type: typeName }
      index += 1
      continue
    }
    if (collect && angle === 0 && token.type === 'ident') {
      if (token.value === 'where') collect = false
      else if (!IMPL_SKIP.has(token.value)) typeName = token.value
    }
    index += 1
  }
  return { next: to, type: typeName }
}

function parseFunction(scanner, index, to, scope, pending) {
  const { tokens, matching } = scanner
  const fnToken = tokens[index]
  const nameToken = tokens[index + 1]
  if (nameToken?.type !== 'ident') return null
  let cursor = index + 2
  let angle = 0
  let openParen = -1
  while (cursor < to) {
    const token = tokens[cursor]
    if (token.type === 'punct') {
      if (token.value === '<') {
        angle += 1
        cursor += 1
        continue
      }
      if (token.value === '>') {
        if (angle > 0) angle -= 1
        cursor += 1
        continue
      }
      if (token.value === '(' && angle === 0) {
        openParen = cursor
        break
      }
      if (angle === 0 && (token.value === '{' || token.value === ';' || token.value === ')' || token.value === '}')) {
        break
      }
    }
    cursor += 1
  }
  if (openParen === -1) return null
  const closeParen = matching.get(openParen)
  if (closeParen === undefined) return null
  const result = findBody(tokens, matching, closeParen + 1, to)
  const itemStart = pending ?? fnToken.start
  const parameters = parameterText(scanner, tokens[openParen], tokens[closeParen]) || 'none'
  const description = descriptionFor(scanner, itemStart, fnToken.start)
  const name = [...scope, nameToken.value].join('.')
  if (result.body !== undefined) {
    const closeBrace = matching.get(result.body)
    if (closeBrace === undefined) return null
    return {
      entry: { name, startLine: fnToken.line, endLine: tokens[closeBrace].line, parameters, description },
      name: nameToken.value,
      body: { open: result.body, close: closeBrace },
      next: closeBrace + 1,
    }
  }
  return { entry: null, name: nameToken.value, body: null, next: result.next }
}

function parameterText(scanner, open, close) {
  const { text, comments } = scanner
  let value = ''
  let cursor = open.end
  for (const comment of comments) {
    if (comment.end <= cursor) continue
    if (comment.start >= close.start) break
    if (comment.start > cursor) value += text.slice(cursor, comment.start)
    value += ' '
    cursor = comment.end
  }
  value += text.slice(cursor, close.start)
  return value.replace(/\s+/g, ' ').trim().replace(/,\s*$/, '').trim()
}

function scanRange(scanner, from, to, scope) {
  const { tokens, matching } = scanner
  let index = from
  let pending = null
  while (index < to) {
    const token = tokens[index]
    if (token.type === 'punct') {
      if (token.value === '#' && tokens[index + 1]?.value === '[') {
        pending = pending ?? token.start
        const close = matching.get(index + 1)
        index = close === undefined ? index + 2 : close + 1
        continue
      }
      if (token.value === '#' && tokens[index + 1]?.value === '!' && tokens[index + 2]?.value === '[') {
        const close = matching.get(index + 2)
        index = close === undefined ? index + 3 : close + 1
        continue
      }
      if (token.value === ';') {
        pending = null
        index += 1
        continue
      }
      if (OPENERS.has(token.value)) {
        const close = matching.get(index)
        if (close !== undefined) scanRange(scanner, index + 1, close, scope)
        pending = null
        index = close === undefined ? index + 1 : close + 1
        continue
      }
      index += 1
      continue
    }
    if (token.type !== 'ident') {
      index += 1
      continue
    }
    if (token.value === 'pub') {
      pending = pending ?? token.start
      if (tokens[index + 1]?.value === '(') {
        const close = matching.get(index + 1)
        index = close === undefined ? index + 2 : close + 1
      } else index += 1
    } else if (
      token.value === 'async' || token.value === 'unsafe' || token.value === 'const' ||
      token.value === 'default' || token.value === 'safe' || token.value === 'auto'
    ) {
      pending = pending ?? token.start
      index += 1
    } else if (token.value === 'extern') {
      let look = index + 1
      if (tokens[look]?.type === 'string') look += 1
      if (tokens[look]?.value === '{') {
        const close = matching.get(look)
        pending = null
        index = close === undefined ? look + 1 : close + 1
      } else if (tokens[look]?.value === 'crate') {
        let cursor = look
        while (cursor < to && tokens[cursor].value !== ';') cursor += 1
        pending = null
        index = cursor < to ? cursor + 1 : to
      } else {
        pending = pending ?? token.start
        index += 1
      }
    } else if (token.value === 'fn') {
      const parsed = parseFunction(scanner, index, to, scope, pending)
      if (parsed) {
        if (parsed.entry) scanner.functions.push(parsed.entry)
        if (parsed.body) {
          scanRange(scanner, parsed.body.open + 1, parsed.body.close, [...scope, parsed.name])
        }
        index = parsed.next
      } else index += 1
      pending = null
    } else if (token.value === 'mod') {
      const nameToken = tokens[index + 1]
      const look = index + 2
      if (nameToken?.type === 'ident' && tokens[look]?.value === '{') {
        const close = matching.get(look)
        if (close !== undefined) scanRange(scanner, look + 1, close, [...scope, nameToken.value])
        index = close === undefined ? look + 1 : close + 1
      } else if (nameToken?.type === 'ident' && tokens[look]?.value === ';') index = look + 1
      else index += 1
      pending = null
    } else if (token.value === 'impl') {
      const header = findBody(tokens, matching, index + 1, to, true)
      if (header.body !== undefined) {
        const close = matching.get(header.body)
        const childScope = header.type ? [...scope, header.type] : scope
        if (close !== undefined) scanRange(scanner, header.body + 1, close, childScope)
        index = close === undefined ? header.body + 1 : close + 1
      } else index = header.next
      pending = null
    } else if (token.value === 'trait') {
      const nameToken = tokens[index + 1]
      if (nameToken?.type === 'ident') {
        const header = findBody(tokens, matching, index + 2, to)
        if (header.body !== undefined) {
          const close = matching.get(header.body)
          if (close !== undefined) scanRange(scanner, header.body + 1, close, [...scope, nameToken.value])
          index = close === undefined ? header.body + 1 : close + 1
        } else index = header.next
      } else index += 1
      pending = null
    } else if (token.value === 'macro_rules' || token.value === 'macro') {
      let cursor = index + 1
      if (tokens[cursor]?.value === '!') cursor += 1
      if (tokens[cursor]?.type === 'ident') cursor += 1
      if (OPENERS.has(tokens[cursor]?.value)) {
        const close = matching.get(cursor)
        index = close === undefined ? cursor + 1 : close + 1
      } else index += 1
      pending = null
    } else {
      if (tokens[index + 1]?.value === '!' && OPENERS.has(tokens[index + 2]?.value)) {
        const close = matching.get(index + 2)
        index = close === undefined ? index + 3 : close + 1
        pending = null
      } else index += 1
    }
  }
}

function descriptionFor(scanner, itemStart, fnStart) {
  const { text, comments } = scanner
  const attached = attachedComments(text, comments, itemStart)
  const inline = comments.filter(
    (comment) =>
      comment.start >= itemStart && comment.end <= fnStart && isOwnLine(text, comment.start),
  )
  const doc = []
  const plain = []
  for (const comment of [...attached, ...inline]) {
    if (comment.kind === 'doc-line' || comment.kind === 'doc-block') doc.push(comment)
    else if (comment.kind === 'line' || comment.kind === 'block') plain.push(comment)
  }
  return firstSentence(cleanComments(doc)) ?? firstSentence(cleanComments(plain))
}

function attachedComments(text, comments, offset) {
  const attached = []
  let cursor = offset
  for (let index = comments.length - 1; index >= 0; index -= 1) {
    const comment = comments[index]
    if (comment.end > cursor) continue
    const gap = text.slice(comment.end, cursor)
    if (gap.trim() !== '' || (gap.match(/\n/g) ?? []).length > 1) break
    if (!isOwnLine(text, comment.start)) break
    attached.unshift(comment)
    cursor = comment.start
  }
  return attached
}

function isOwnLine(text, offset) {
  return text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset).trim() === ''
}

function cleanComments(comments) {
  const lines = []
  for (const comment of comments) {
    const body = cleanComment(comment)
    if (!body) continue
    for (const line of body.split(/\r?\n/)) {
      const value = line.trim()
      if (value && !DIRECTIVE.test(value)) lines.push(value)
    }
  }
  return lines.join('\n')
}

function cleanComment(comment) {
  const raw = comment.text
  if (comment.kind === 'doc-line') return raw.replace(/^\/\/\/\s?/, '')
  if (comment.kind === 'line') return raw.replace(/^\/\/+\s?/, '')
  const body = raw
    .replace(comment.kind === 'doc-block' ? /^\/\*\*/ : /^\/\*/, '')
    .replace(/\*\/$/, '')
  return body
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*\s?/, '').trim())
    .join('\n')
    .trim()
}

function firstSentence(value) {
  const normalized = value.replace(/\s+/g, ' ').trim()
  if (!normalized) return null
  const match = normalized.match(/^(.+?[.!?])(?:\s|$)/)
  let sentence = match ? match[1] : normalized
  if (!/[.!?]$/.test(sentence)) sentence += '.'
  return sentence
}
