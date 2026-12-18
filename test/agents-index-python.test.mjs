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
  const root = mkdtempSync(path.join(tmpdir(), 'agents-index-python-'))
  roots.push(root)
  for (const [relative, content] of Object.entries(files)) {
    write(root, relative, content)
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

function run(root, args, env = process.env) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8', env })
}

function pythonSource() {
  return [
    '# module comment ignored',
    'def alpha(a: int, b: int = 2):',
    '    """Adds a and b."""',
    '    return a + b',
    '',
    '# Handles one request.',
    'async def handler(request):',
    '    return request',
    '',
    'def outer():',
    '    """Runs outer."""',
    '    def inner(value):',
    '        """Returns value."""',
    '        return value',
    '    return inner',
    '',
    'class Store:',
    '    """Store."""',
    '',
    '    def __init__(self, path: str):',
    '        """Opens the store."""',
    '        self.path = path',
    '',
    '    # Builds a store.',
    '    @classmethod',
    '    def open(cls, path):',
    '        return cls(path)',
    '',
    '    def save(self, value):',
    '        """Saves a value."""',
    '        return self.path',
    '',
  ].join('\n')
}

test('generates a Python index with docstrings, comments, decorators and nested functions', () => {
  const root = fixture({ 'src/store.py': pythonSource() })
  const result = run(root, ['--write', 'src'])
  assert.equal(result.status, 0, result.stderr)

  const index = read(root, 'src/AGENTS.md')
  assert.match(index, /^# src\n\n<!-- agents-index:begin -->/u)
  assert.match(index, /\| `alpha` \| 2-4 \| `a: int, b: int = 2` \| Adds a and b\. \|/u)
  assert.match(index, /\| `handler` \| 7-8 \| `request` \| Handles one request\. \|/u)
  assert.match(index, /\| `outer` \| 10-15 \| none \| Runs outer\. \|/u)
  assert.match(index, /\| `outer\.inner` \| 12-14 \| `value` \| Returns value\. \|/u)
  assert.match(index, /\| `Store\.__init__` \| 20-22 \| `self, path: str` \| Opens the store\. \|/u)
  assert.match(index, /\| `Store\.open` \| 25-27 \| `cls, path` \| Builds a store\. \|/u)
  assert.match(index, /\| `Store\.save` \| 29-31 \| `self, value` \| Saves a value\. \|/u)
})

test('keeps existing descriptions and notes while updating Python line ranges', () => {
  const root = fixture({
    'src/store.py': [
      'def alpha():',
      '    return 1',
      '',
      'def beta():',
      '    return 2',
      '',
    ].join('\n'),
  })
  const first = run(root, ['--write', 'src'])
  assert.equal(first.status, 1)
  const agentsPath = path.join(root, 'src/AGENTS.md')
  let content = readFileSync(agentsPath, 'utf8')
  content = content.replaceAll('TODO: describe this function.', 'Described in the table.')
  content = `Manual note before.\n\n${content}\nManual note after.\n`
  writeFileSync(agentsPath, content, 'utf8')

  const second = run(root, ['--write', 'src'])
  assert.equal(second.status, 0)
  assert.equal(read(root, 'src/AGENTS.md'), content)
  assert.equal(run(root, ['--check', 'src']).status, 0)

  write(root, 'src/store.py', ['VALUE = 1', '', 'def alpha():', '    return 1', '', 'def beta():', '    return 2', ''].join('\n'))
  const drift = run(root, ['--check', 'src'])
  assert.equal(drift.status, 1)
  assert.match(drift.stdout, /out of date: src\/AGENTS\.md/u)
  assert.equal(read(root, 'src/AGENTS.md'), content)
})

test('reports missing Python descriptions and parse errors without writing an index', () => {
  const missing = fixture({ 'src/plain.py': 'def alpha():\n    return 1\n' })
  const result = run(missing, ['--write', 'src'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /missing description: plain\.py:alpha/u)
  assert.match(read(missing, 'src/AGENTS.md'), /TODO: describe this function\./u)

  const broken = fixture({ 'broken/bad.py': 'def broken(:\n    pass\n' })
  const parse = run(broken, ['--write', 'broken'])
  assert.equal(parse.status, 1)
  assert.match(parse.stderr, /agents-index: .*bad\.py: parse error at line 1/u)
  assert.equal(existsSync(path.join(broken, 'broken/AGENTS.md')), false)
})

test('python-only folders do not require TypeScript', () => {
  const root = fixture({
    'one/only.py': '"""Only."""\ndef only():\n    """Only one."""\n    return 1\n',
    'two/a.py': '"""A."""\ndef a():\n    """A."""\n    return 1\n',
    'two/b.py': '"""B."""\ndef b():\n    """B."""\n    return 1\n',
    'two/AGENTS.md': '# two\n',
    'two/__pycache__/ignored.py': 'def ignored():\n    pass\n',
    'vendor/x.py': 'def x():\n    pass\n',
  })
  const result = run(root, ['--write', '--recursive', '.'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(existsSync(path.join(root, 'one/AGENTS.md')), false)
  assert.match(read(root, 'two/AGENTS.md'), /\| `a` \| 2-4 \| none \| A\. \|/u)
  assert.match(read(root, 'two/AGENTS.md'), /\| `b` \| 2-4 \| none \| B\. \|/u)
  assert.doesNotMatch(read(root, 'two/AGENTS.md'), /ignored/u)
  assert.equal(existsSync(path.join(root, 'vendor/AGENTS.md')), false)
})

test('does not skip a source folder named env and accepts a UTF-8 BOM', () => {
  const root = fixture({
    'env/a.py': '\uFEFF"""A."""\n\ndef a():\n    """A."""\n    return 1\n',
    'env/b.py': '"""B."""\n\ndef b():\n    """B."""\n    return 1\n',
  })
  const result = run(root, ['--write', '--recursive', '.'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(existsSync(path.join(root, 'env/AGENTS.md')), true)
  assert.match(read(root, 'env/AGENTS.md'), /\| `a` \| 3-5 \| none \| A\. \|/u)
})

test('reports a missing Python interpreter with an actionable message', () => {
  const root = fixture({ 'src/a.py': 'def a():\n    """A."""\n    return 1\n' })
  const env = { ...process.env, PYTHON: '/nonexistent/python-for-test' }
  const result = run(root, ['--check', 'src'], env)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /cannot find Python 3\.10\+/u)
  assert.match(result.stderr, /PYTHON/u)
})
