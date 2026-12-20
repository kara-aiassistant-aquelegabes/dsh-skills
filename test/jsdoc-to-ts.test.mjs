import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(ROOT, 'skills/coding-standards/scripts/jsdoc-to-ts.mjs')
const roots = []

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'jsdoc-to-ts-'))
  roots.push(root)
  for (const [relative, content] of Object.entries(files)) write(root, relative, content)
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

const GREET = [
  '/**',
  ' * Greets someone.',
  ' * @param {string} name - who to greet',
  " * @param {'low'|'high'} level - level",
  ' * @param {number} [limit=10] - maximum results',
  ' * @param {boolean} [verbose] - extra logging',
  ' * @param {string[]} tags - labels',
  ' * @param {Array<number>} scores - scores',
  ' * @returns {Promise<string>} a greeting',
  ' */',
  'async function greet(name, level, limit = 10, verbose, tags, scores) {',
  '  return name',
  '}',
  '',
].join('\n')

test('rewrites primitives, literal unions, optionals and arrays', () => {
  const root = fixture({ 'a.js': GREET })

  const result = run(root, ['a.js'])

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /converted: a\.js/)
  const output = read(root, 'a.js')
  assert.match(
    output,
    /async function greet\(name: string, level: 'low' \| 'high', limit: number = 10, verbose\?: boolean, tags: string\[\], scores: number\[\]\): Promise<string> \{/,
  )
})

test('maps Object and object to Record or the --object-type name', () => {
  const source = [
    '/**',
    ' * @param {Object} opts - options',
    ' * @param {object} meta - metadata',
    ' * @returns {boolean} ok',
    ' */',
    'function check(opts, meta) { return true }',
    '',
  ].join('\n')
  const root = fixture({ 'a.js': source })

  const first = run(root, ['a.js'])
  assert.equal(first.status, 0, first.stderr)
  assert.match(read(root, 'a.js'), /opts: Record<string, unknown>, meta: Record<string, unknown>/)

  write(root, 'a.js', source)
  const second = run(root, ['--object-type', 'Session', 'a.js'])
  assert.equal(second.status, 0, second.stderr)
  assert.match(read(root, 'a.js'), /opts: Session, meta: Session/)
})

test('rewrites arrow consts and class methods', () => {
  const root = fixture({
    'a.js': [
      '/**',
      ' * Trims padding.',
      ' * @param {string} value - padded text',
      ' * @returns {string} trimmed text',
      ' */',
      'const trimPad = (value) => value.trim()',
      '',
      'class Greeter {',
      '  /**',
      '   * Shouts a word.',
      '   * @param {string} word - word to shout',
      '   * @returns {string} the shout',
      '   */',
      '  shout(word) { return word }',
      '}',
      '',
    ].join('\n'),
  })

  const result = run(root, ['a.js'])

  assert.equal(result.status, 0, result.stderr)
  const output = read(root, 'a.js')
  assert.match(output, /const trimPad = \(value: string\): string => value\.trim\(\)/)
  assert.match(output, /shout\(word: string\): string \{ return word \}/)
})

test('leaves unconvertible functions untouched and lists them', () => {
  const root = fixture({
    'a.js': [
      '/**',
      ' * @param {{a: string}} cfg - shape',
      ' * @param {function(string): void} callback - called back',
      ' */',
      'function bad(cfg, callback) { return cfg }',
      '',
      '/**',
      ' * @param name - who (no type given)',
      ' */',
      'function untyped(name) { return name }',
      '',
      '/**',
      ' * @param {string} word - word',
      ' */',
      'function good(word) { return word }',
      '',
    ].join('\n'),
  })

  const result = run(root, ['a.js'])

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stderr, /a\.js:5: bad: parameter "cfg": complex object shape/)
  assert.match(result.stderr, /bad: parameter "callback": function-typed type/)
  assert.match(result.stderr, /untyped: missing JSDoc type for parameter "name"/)
  const output = read(root, 'a.js')
  assert.match(output, /function bad\(cfg, callback\) \{ return cfg \}/)
  assert.match(output, /function untyped\(name\) \{ return name \}/)
  assert.match(output, /function good\(word: string\) \{ return word \}/)
})

test('leaves a file without JSDoc byte-identical', () => {
  const source = 'function plain(x) {\n  return x + 1\n}\n\nconst double = (y) => y * 2\n'
  const root = fixture({ 'plain.js': source })

  const result = run(root, ['plain.js'])

  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stdout, /converted:/)
  assert.equal(read(root, 'plain.js'), source)
})

test('dry-run writes nothing and check exits 1 while rewrites are pending', () => {
  const root = fixture({ 'a.js': GREET })

  const dry = run(root, ['--dry-run', 'a.js'])
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /would change: a\.js/)
  assert.equal(read(root, 'a.js'), GREET)

  const check = run(root, ['--check', 'a.js'])
  assert.equal(check.status, 1)
  assert.equal(read(root, 'a.js'), GREET)

  const applied = run(root, ['a.js'])
  assert.equal(applied.status, 0, applied.stderr)
  const recheck = run(root, ['--check', 'a.js'])
  assert.equal(recheck.status, 0, recheck.stderr)
  assert.doesNotMatch(recheck.stdout, /would change:/)
})

test('accepts a directory and converts every source file in it', () => {
  const root = fixture({
    'src/one.js': '/** @param {number} n - number */\nfunction one(n) { return n }\n',
    'src/two.mjs': '/** @param {boolean} flag - flag */\nexport function two(flag) { return flag }\n',
    'src/notes.txt': 'not a source file\n',
  })

  const result = run(root, ['src'])

  assert.equal(result.status, 0, result.stderr)
  assert.match(read(root, 'src/one.js'), /function one\(n: number\)/)
  assert.match(read(root, 'src/two.mjs'), /two\(flag: boolean\)/)
  assert.equal(read(root, 'src/notes.txt'), 'not a source file\n')
})

test('usage errors exit 2', () => {
  const root = fixture({ 'a.js': GREET })
  for (const args of [[], ['--no-such-option', 'a.js'], ['--object-type'], ['missing.js']]) {
    const result = run(root, args)
    assert.equal(result.status, 2, `${args.join(' ')}: ${result.stdout} ${result.stderr}`)
    assert.match(result.stderr, /jsdoc-to-ts:/)
  }
})
