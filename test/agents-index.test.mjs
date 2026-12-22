import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(ROOT, 'skills/coding-standards/scripts/agents-index.mjs')
const roots = []

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'agents-index-'))
  roots.push(root)
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content, 'utf8')
  }
  return root
}

function write(root, relative, content) {
  const file = path.join(root, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}

function read(root, relative) {
  return readFileSync(path.join(root, relative), 'utf8')
}

function run(root, args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' })
}

test('generates a TypeScript index and reports missing descriptions', () => {
  const source = [
    '/**',
    ' * Loads a session for a token.',
    ' * Second sentence.',
    ' */',
    'export async function login(email: string, password: string): Promise<boolean> {',
    '  return true',
    '}',
    '',
    '// Reads one row',
    'export const readRow = (id: number) => {',
    '  function normalize() {',
    '    return id',
    '  }',
    '  return normalize()',
    '}',
    '',
    'export class Store {',
    '  constructor(private path: string) {}',
    '  /** Saves a value. */',
    '  save(value: string, force = false): void {}',
    '  get size() { return 1 }',
    '  set size(value: number) {}',
    '}',
    '',
  ].join('\n')
  const root = fixture({ 'src/index.ts': source })

  const result = run(root, ['--write', 'src'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /missing description: index\.ts:readRow\.normalize/)
  assert.match(result.stderr, /missing description: index\.ts:Store\.constructor/)

  const index = read(root, 'src/AGENTS.md')
  assert.match(index, /^# src\n\n<!-- agents-index:begin -->/u)
  assert.match(index, /\| `login` \| 5-7 \| `email: string, password: string` \| Loads a session for a token\. \|/u)
  assert.match(index, /\| `readRow` \| 10-15 \| `id: number` \| Reads one row\. \|/u)
  assert.match(index, /\| `readRow\.normalize` \| 11-13 \| none \| TODO: describe this function\. \|/u)
  assert.match(index, /\| `Store\.constructor` \| 18-18 \| `private path: string` \|/u)
  assert.match(index, /\| `Store\.save` \| 20-20 \| `value: string, force = false` \| Saves a value\. \|/u)
  assert.match(index, /\| `Store\.get size` \| 21-21 \| none \|/u)
  assert.match(index, /\| `Store\.set size` \| 22-22 \| `value: number` \|/u)
})

test('reads comments above object property and returned function expressions', () => {
  const root = fixture({
    'helpers/factory.ts': [
      '/** Builds helper functions. */',
      'export function buildHelpers() {',
      '  /** Stub for the segmented tabs atom. */',
      '  const tabs = {',
      '    /** Stub for SegmentedTabs. */',
      '    SegmentedTabs: function SegmentedTabs() {',
      '      return null',
      '    },',
      '    /** Stub for ResizableLog. */',
      '    ResizableLog: function ResizableLog() {',
      '      return null',
      '    },',
      '    /** Shorthand method stays excluded. */',
      '    render() {',
      '      return null',
      '    },',
      '  }',
      '  return tabs',
      '}',
      '',
      '/** Creates a recorder. */',
      'export function makeRecorder() {',
      '  /** Appends one record. */',
      '  return function record(value: string): string {',
      '    return value',
      '  }',
      '}',
      '',
      '/** Creates a request handler. */',
      'export function createRouteHandler() {',
      '  /** Handles one request. */',
      '  return async function handler(request: string): Promise<string> {',
      '    return request',
      '  }',
      '}',
      '',
      '/** Creates a wrapped value. */',
      'export function makeWrapped() {',
      '  /** Wraps a number. */',
      '  return (function wrap(value: number): number {',
      '    return value',
      '  })',
      '}',
      '',
    ].join('\n'),
  })

  const result = run(root, ['--write', 'helpers'])
  assert.equal(result.status, 0)
  const index = read(root, 'helpers/AGENTS.md')
  assert.match(index, /\| `buildHelpers\.SegmentedTabs` \| 6-8 \| none \| Stub for SegmentedTabs\. \|/u)
  assert.match(index, /\| `buildHelpers\.ResizableLog` \| 10-12 \| none \| Stub for ResizableLog\. \|/u)
  assert.match(index, /\| `makeRecorder\.record` \| 24-26 \| `value: string` \| Appends one record\. \|/u)
  assert.match(
    index,
    /\| `createRouteHandler\.handler` \| 32-34 \| `request: string` \| Handles one request\. \|/u,
  )
  assert.match(index, /\| `makeWrapped\.wrap` \| 40-42 \| `value: number` \| Wraps a number\. \|/u)
  assert.doesNotMatch(index, /render/u)
})

test('preserves notes and descriptions while updating line ranges', () => {
  const root = fixture({
    'src/alpha.ts': 'export function alpha() {\n  return 1\n}\n',
  })

  const first = run(root, ['--write', 'src'])
  assert.equal(first.status, 1)
  assert.match(read(root, 'src/AGENTS.md'), /TODO: describe this function\./u)

  const agentsPath = path.join(root, 'src/AGENTS.md')
  let content = readFileSync(agentsPath, 'utf8').replace('TODO: describe this function.', 'Custom alpha description.')
  content = `Manual note before.\n\n${content}\nManual note after.\n`
  writeFileSync(agentsPath, content, 'utf8')

  const second = run(root, ['--write', 'src'])
  assert.equal(second.status, 0)
  assert.equal(read(root, 'src/AGENTS.md'), content)
  assert.equal(run(root, ['--check', 'src']).status, 0)

  write(
    root,
    'src/alpha.ts',
    ['/** Adds one. */', 'export function addOne(value: number): number {', '  return value + 1', '}', '', 'export function alpha() {', '  return 1', '}'].join('\n') + '\n',
  )
  const before = read(root, 'src/AGENTS.md')
  const drift = run(root, ['--check', 'src'])
  assert.equal(drift.status, 1)
  assert.match(drift.stdout, /out of date: src\/AGENTS\.md/u)
  assert.equal(read(root, 'src/AGENTS.md'), before)

  const third = run(root, ['--write', 'src'])
  assert.equal(third.status, 0)
  const updated = read(root, 'src/AGENTS.md')
  assert.match(updated, /Manual note before\./u)
  assert.match(updated, /Manual note after\./u)
  assert.match(updated, /\| `addOne` \| 2-4 \| `value: number` \| Adds one\. \|/u)
  assert.match(updated, /\| `alpha` \| 6-8 \| none \| Custom alpha description\. \|/u)

  write(root, 'src/alpha.ts', read(root, 'src/alpha.ts').replace('export function alpha()', '/** Returns one. */\nexport function alpha()'))
  assert.equal(run(root, ['--write', 'src']).status, 0)
  assert.match(read(root, 'src/AGENTS.md'), /\| `alpha` \| 7-9 \| none \| Returns one\. \|/u)
})

test('migrates a legacy Index section and keeps surrounding sections', () => {
  const root = fixture({
    'legacy/tool.ts': 'export function alpha() {\n  return 1\n}\n',
    'legacy/AGENTS.md': [
      '# legacy',
      '',
      'Notes before.',
      '',
      '## Index',
      '',
      '### `tool.ts`',
      '',
      '| Function | Lines | Parameters | Description |',
      '| --- | --- | --- | --- |',
      '| `alpha` | 99-99 | none | Legacy description. |',
      '',
      '## Notes',
      '',
      'Keep this.',
      '',
    ].join('\n'),
  })

  const result = run(root, ['--write', 'legacy'])
  assert.equal(result.status, 0)
  const content = read(root, 'legacy/AGENTS.md')
  assert.match(content, /<!-- agents-index:begin -->\n## Index/u)
  assert.match(content, /\| `alpha` \| 1-3 \| none \| Legacy description\. \|/u)
  assert.match(content, /Notes before\./u)
  assert.match(content, /## Notes\n\nKeep this\./u)
  assert.equal((content.match(/## Index/gu) ?? []).length, 1)
  assert.equal(run(root, ['--check', 'legacy']).status, 0)
})

test('removes a managed block when the folder has no functions', () => {
  const root = fixture({ 'gone/file.ts': 'export function before() {\n  return 1\n}\n' })
  const result = run(root, ['--write', 'gone'])
  assert.equal(result.status, 1)
  assert.match(read(root, 'gone/AGENTS.md'), /<!-- agents-index:begin -->/u)

  write(root, 'gone/file.ts', '/** Type only. */\nexport type Only = number\n')
  const cleaned = run(root, ['--write', 'gone'])
  assert.equal(cleaned.status, 0)
  const content = read(root, 'gone/AGENTS.md')
  assert.doesNotMatch(content, /<!-- agents-index:begin -->/u)
  assert.match(content, /^# gone\n/u)
})

test('creates and checks an index for a qualifying data-only folder', () => {
  const root = fixture({
    'data/en.ts': 'export const en = { title: "Hello" }\n',
    'data/pt.ts': 'export const pt = { title: "Olá" }\n',
  })

  const before = run(root, ['--check', '--recursive', '.'])
  assert.equal(before.status, 1, before.stderr)
  assert.match(before.stdout, /out of date: data\/AGENTS\.md/u)
  assert.equal(existsSync(path.join(root, 'data/AGENTS.md')), false)

  const written = run(root, ['--write', '--recursive', '.'])
  assert.equal(written.status, 0, written.stderr)
  assert.equal(
    read(root, 'data/AGENTS.md'),
    [
      '# data',
      '',
      '<!-- agents-index:begin -->',
      '## Index',
      '',
      'No named functions; data-only source files: `en.ts`, `pt.ts`.',
      '<!-- agents-index:end -->',
      '',
    ].join('\n'),
  )

  const after = run(root, ['--check', '--recursive', '.'])
  assert.equal(after.status, 0, after.stderr)
})

test('indexes a data-only source file above 200 lines', () => {
  const lines = ['export const rows = [']
  while (lines.length < 205) lines.push("  { id: 'x' },")
  lines.push(']', '')
  const root = fixture({ 'table/rows.ts': lines.join('\n') })

  const before = run(root, ['--check', '--recursive', '.'])
  assert.equal(before.status, 1, before.stderr)
  assert.match(before.stdout, /out of date: table\/AGENTS\.md/u)

  const written = run(root, ['--write', '--recursive', '.'])
  assert.equal(written.status, 0, written.stderr)
  assert.match(read(root, 'table/AGENTS.md'), /No named functions; data-only source files: `rows\.ts`\./u)
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)
})

test('preserves manual notes around a data-folder block', () => {
  const root = fixture({
    'data/en.ts': 'export const en = {}\n',
    'data/pt.ts': 'export const pt = {}\n',
    'data/AGENTS.md': [
      '# data',
      '',
      'Manual note before.',
      '',
      '<!-- agents-index:begin -->',
      '## Index',
      '',
      'No named functions; data-only source files: `old.ts`.',
      '<!-- agents-index:end -->',
      '',
      'Manual note after.',
      '',
    ].join('\n'),
  })

  const drift = run(root, ['--check', 'data'])
  assert.equal(drift.status, 1)
  assert.match(drift.stdout, /out of date: data\/AGENTS\.md/u)

  const written = run(root, ['--write', 'data'])
  assert.equal(written.status, 0, written.stderr)
  const content = read(root, 'data/AGENTS.md')
  assert.match(content, /Manual note before\./u)
  assert.match(content, /Manual note after\./u)
  assert.match(content, /No named functions; data-only source files: `en\.ts`, `pt\.ts`\./u)
  assert.equal(run(root, ['--check', 'data']).status, 0)
})

test('an explicit single small data-only folder creates no index', () => {
  const root = fixture({ 'one/only.ts': 'export const only = 1\n' })
  const result = run(root, ['--write', 'one'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(existsSync(path.join(root, 'one/AGENTS.md')), false)
})

test('recursive mode applies the threshold and skips ignored folders', () => {
  const longLines = ['/** Big. */', 'export function big() {', '  return 1', '}', ...Array(197).fill('// filler'), '']
  const root = fixture({
    'one/only.ts': '/** Only. */\nexport function only() { return 1 }\n',
    'two/a.ts': '/** A. */\nexport function a() { return 1 }\n',
    'two/b.ts': '/** B. */\nexport function b() { return 1 }\n',
    'two/types.d.ts': 'export declare function ignored(): void\n',
    'long/c.ts': longLines.join('\n'),
    'node_modules/pkg/x.ts': '/** X. */\nexport function x() { return 1 }\n',
    'vendor/x.ts': '/** V. */\nexport function v() { return 1 }\n',
  })

  const result = run(root, ['--write', '--recursive', '.'])
  assert.equal(result.status, 0)
  assert.equal(existsSync(path.join(root, 'one/AGENTS.md')), false)
  assert.equal(existsSync(path.join(root, 'AGENTS.md')), true)
  assert.match(
    read(root, 'AGENTS.md'),
    /<!-- folder-indexes:begin -->\n## Folder indexes\n\n- \[long\/AGENTS\.md\]\(long\/AGENTS\.md\)\n- \[two\/AGENTS\.md\]\(two\/AGENTS\.md\)\n<!-- folder-indexes:end -->/u,
  )
  assert.doesNotMatch(read(root, 'AGENTS.md'), /one\/AGENTS\.md/u)
  assert.equal(existsSync(path.join(root, 'two/AGENTS.md')), true)
  assert.equal(existsSync(path.join(root, 'long/AGENTS.md')), true)
  assert.equal(existsSync(path.join(root, 'node_modules/pkg/AGENTS.md')), false)
  assert.equal(existsSync(path.join(root, 'vendor/AGENTS.md')), false)
  assert.doesNotMatch(read(root, 'two/AGENTS.md'), /ignored/u)
  assert.match(read(root, 'long/AGENTS.md'), /\| `big` \| 2-4 \| none \| Big\. \|/u)

  assert.equal(run(root, ['--write', 'one']).status, 0)
  assert.equal(existsSync(path.join(root, 'one/AGENTS.md')), true)
})

test('escapes table pipes and parses TSX and JavaScript files', () => {
  const root = fixture({
    'ui/a.ts':
      '/** Handles A | B with `code`. */\nexport function choose(value: \'a\' | \'b\'): void {}\n',
    'ui/Button.tsx': '/** Renders a button. */\nexport const Button = (props: Props) => <button>{props.label}</button>\n',
    'ui/plain.js': '/** Runs plain JS. */\nexport function run() { return 1 }\n',
  })

  const result = run(root, ['--write', 'ui'])
  assert.equal(result.status, 0)
  const content = read(root, 'ui/AGENTS.md')
  assert.match(content, /\| `choose` \| 2-2 \| `value: 'a' \\\| 'b'` \| Handles A \\\| B with `code`\. \|/u)
  assert.match(content, /\| `Button` \| 2-2 \| `props: Props` \| Renders a button\. \|/u)
  assert.match(content, /\| `run` \| 2-2 \| none \| Runs plain JS\. \|/u)
  assert.equal(run(root, ['--check', 'ui']).status, 0)
})

test('fails on a parse error without writing an index', () => {
  const root = fixture({ 'broken/bad.ts': 'export function broken( {\n' })
  const result = run(root, ['--write', 'broken'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /parse error/u)
  assert.equal(existsSync(path.join(root, 'broken/AGENTS.md')), false)
})

test('skips an incompatible typescript package and uses a compatible one', () => {
  const root = fixture({
    'src/a.ts': '/** A. */\nexport function a() { return 1 }\n',
    'node_modules/typescript/index.js': 'module.exports = {}\n',
  })
  const result = run(root, ['--write', 'src'])
  assert.equal(result.status, 0)
  assert.match(read(root, 'src/AGENTS.md'), /\| `a` \| 2-2 \| none \| A\. \|/u)
})

test('validates CLI usage', () => {
  const root = fixture({ 'src/a.ts': 'export function a() { return 1 }\n' })
  assert.equal(run(root, ['--help']).status, 0)
  assert.equal(run(root, []).status, 2)
  assert.equal(run(root, ['--write', 'src']).status, 1)
  assert.equal(run(root, ['--write', '--check', 'src']).status, 2)
  assert.equal(run(root, ['--check', '--fill-from-comments', 'src']).status, 2)
  assert.equal(run(root, ['--fill-from-comments', 'src']).status, 2)
  assert.equal(run(root, ['--write', 'missing']).status, 2)
})

test('fill mode harvests @returns and detached comments into one-line summaries', () => {
  const source = `/**
 * @param {string} value - input value.
 * @returns {string} Returns the uppercased value.
 */
export function shout(value: string): string {
  return value.toUpperCase()
}

// Loads a row by id.

export function loadRow(id: string): string {
  return id
}

/** Already described. */
export function described(): number {
  return 1
}
`
  const root = fixture({ 'src/a.ts': source })
  const result = run(root, ['--write', '--fill-from-comments', 'src'])
  assert.equal(result.status, 0, result.stderr)
  const filled = read(root, 'src/a.ts')
  assert.match(filled, /^\/\*\* Returns the uppercased value\. \*\/\n\/\*\*/u)
  assert.match(filled, /\/\/ Loads a row by id\.\n\n\/\*\* Loads a row by id\. \*\/\nexport function loadRow/u)
  assert.equal((filled.match(/Already described\./gu) ?? []).length, 1)
  const index = read(root, 'src/AGENTS.md')
  assert.match(index, /\| `shout` \| 6-8 \| `value: string` \| Returns the uppercased value\. \|/u)
  assert.match(index, /\| `loadRow` \| 13-15 \| `id: string` \| Loads a row by id\. \|/u)
  assert.match(index, /\| `described` \| 18-20 \| none \| Already described\. \|/u)
  assert.equal(run(root, ['--check', 'src']).status, 0)
})

test('fill mode leaves functions with no harvestable comment missing', () => {
  const source = 'export function undocumented(): number {\n  return 2\n}\n'
  const root = fixture({ 'src/a.ts': source })
  const result = run(root, ['--write', '--fill-from-comments', 'src'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /no harvestable comment for a\.ts:undocumented/u)
  assert.match(result.stderr, /missing description: a\.ts:undocumented/u)
  assert.equal(read(root, 'src/a.ts'), source)
  assert.match(read(root, 'src/AGENTS.md'), /TODO: describe this function\./u)
})

test('fill mode keeps a stored table description without rewriting source', () => {
  const source = '/**\n * @returns {number} Returns one.\n */\nexport function one(): number {\n  return 1\n}\n'
  const root = fixture({ 'src/a.ts': source })
  assert.equal(run(root, ['--write', 'src']).status, 1)
  const agentsPath = path.join(root, 'src/AGENTS.md')
  writeFileSync(agentsPath, readFileSync(agentsPath, 'utf8').replace('TODO: describe this function.', 'Stored one description.'), 'utf8')
  const result = run(root, ['--write', '--fill-from-comments', 'src'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(read(root, 'src/a.ts'), source)
  assert.match(read(root, 'src/AGENTS.md'), /Stored one description\./u)
})
