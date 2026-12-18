import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { analyzePythonFiles } from '../skills/coding-standards/scripts/python/analyze.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(ROOT, 'skills/coding-standards/scripts/audit-python.mjs')
const roots = []

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `audit-python-${name}-`))
  roots.push(root)
  return root
}

function write(root, relative, content) {
  const file = path.join(root, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}

function run(root, args, env = process.env) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8', env })
}

function cleanFile() {
  return [
    '"""Clean module."""',
    '',
    'import os',
    '',
    '',
    'def greet(name: str) -> str:',
    '    """Return a greeting."""',
    '    if name is None:',
    '        return "hello"',
    '    return f"hello {name}"',
    '',
  ].join('\n')
}

function badFile() {
  return [
    'import os, sys',
    'from math import *',
    'from typing import Any',
    '',
    'def badName(l, x: Any):',
    '    data = lambda value: value',
    '    if x == None:',
    '        return type(x) == int',
    '    if x != True:  ',
    '        pass',
    '    if not x is None:',
    '        return None',
    '    try:',
    '        return len(data)',
    '    except:',
    '        return None',
    '',
    'class bad_class:',
    '    def method(other, self):',
    '        return other',
    '',
    '    @classmethod',
    '    def build(other):',
    '        return other',
    '',
    '# This comment is intentionally long enough to exceed the seventy two character limit.',
    'x = 1',
    'import late',
    '',
  ].join('\n')
}

test('clean Python project exits 0 and prints the JSON contract', () => {
  const root = newRoot('clean')
  write(root, 'src/clean.py', cleanFile())
  const text = run(root, ['.'])
  assert.equal(text.status, 0, text.stderr)
  assert.match(text.stdout, /^ok: no problems found \(1 source files\)/mu)
  const json = run(root, ['.', '--json'])
  assert.equal(json.status, 0, json.stderr)
  const parsed = JSON.parse(json.stdout)
  assert.equal(parsed.ok, true)
  assert.deepEqual(parsed.problems, [])
  assert.deepEqual(parsed.warnings, [])
  assert.deepEqual(parsed.summary, { problems: 0, files: 1 })
})

test('style violations report every expected rule with file and line', () => {
  const root = newRoot('violations')
  write(root, 'src/bad.py', badFile())
  write(root, 'tabs/tabs.py', 'def tabbed():\n\treturn 1\n')
  const result = run(root, ['.'])
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /^src\/bad\.py:1: python-imports \(coding-standards\) multiple modules/mu)
  assert.match(result.stdout, /^src\/bad\.py:2: python-imports \(coding-standards\) wildcard import/mu)
  assert.match(result.stdout, /^src\/bad\.py:5: no-any \(coding-standards\) uses Any type/mu)
  assert.match(result.stdout, /^src\/bad\.py:5: python-naming \(coding-standards\) function "badName"/mu)
  assert.match(result.stdout, /^src\/bad\.py:6: python-lambda-assignment \(coding-standards\)/mu)
  assert.match(result.stdout, /^src\/bad\.py:7: python-singletons \(coding-standards\)/mu)
  assert.match(result.stdout, /^src\/bad\.py:8: python-type-check \(coding-standards\)/mu)
  assert.match(result.stdout, /^src\/bad\.py:9: python-boolean-comparison \(coding-standards\)/mu)
  assert.match(result.stdout, /^src\/bad\.py:9: python-trailing-whitespace \(coding-standards\)/mu)
  assert.match(result.stdout, /^src\/bad\.py:11: python-singletons \(coding-standards\)/mu)
  assert.match(result.stdout, /^src\/bad\.py:15: python-exceptions \(coding-standards\) bare except/mu)
  assert.match(result.stdout, /^src\/bad\.py:18: python-naming \(coding-standards\) class "bad_class"/mu)
  assert.match(result.stdout, /^src\/bad\.py:19: python-naming \(coding-standards\) method "method"/mu)
  assert.match(result.stdout, /^src\/bad\.py:23: python-naming \(coding-standards\) method "build"/mu)
  assert.match(result.stdout, /^src\/bad\.py:26: python-line-length \(coding-standards\) line has \d+ characters/mu)
  assert.match(result.stdout, /^src\/bad\.py:28: python-imports \(coding-standards\) import after module code/mu)
  assert.match(result.stdout, /^tabs\/tabs\.py:2: python-indentation \(coding-standards\) tab/mu)

  const json = run(root, ['.', '--json'])
  assert.equal(json.status, 1)
  const parsed = JSON.parse(json.stdout)
  assert.equal(parsed.ok, false)
  assert.equal(parsed.summary.problems, parsed.problems.length)
  assert.equal(parsed.summary.files, 2)
  assert.ok(parsed.problems.every((problem) =>
    typeof problem.file === 'string' &&
    Number.isInteger(problem.line) &&
    typeof problem.rule === 'string' &&
    problem.skill === 'coding-standards' &&
    typeof problem.message === 'string'))
  const rules = new Set(parsed.problems.map((problem) => problem.rule))
  for (const rule of [
    'no-any',
    'python-line-length',
    'python-indentation',
    'python-trailing-whitespace',
    'python-imports',
    'python-naming',
    'python-exceptions',
    'python-singletons',
    'python-lambda-assignment',
    'python-boolean-comparison',
    'python-type-check',
  ]) {
    assert.ok(rules.has(rule), `missing rule ${rule}: ${JSON.stringify(parsed.problems)}`)
  }
})

test('--line-length changes the code limit and keeps comments at 72', () => {
  const root = newRoot('length')
  const codeLine = `value = "${'a'.repeat(80)}"`
  write(root, 'code/long_line.py', `${codeLine}\n`)
  write(root, 'comments/long_comment.py', `# ${'b'.repeat(75)}\n`)
  const defaultRun = run(root, ['.', '--json'])
  assert.equal(defaultRun.status, 1)
  const defaultProblems = JSON.parse(defaultRun.stdout).problems.filter((problem) => problem.rule === 'python-line-length')
  assert.ok(defaultProblems.some((problem) => problem.file === 'code/long_line.py'))
  assert.ok(defaultProblems.some((problem) => problem.file === 'comments/long_comment.py'))

  const raised = run(root, ['.', '--line-length', '100', '--json'])
  assert.equal(raised.status, 1)
  const raisedProblems = JSON.parse(raised.stdout).problems.filter((problem) => problem.rule === 'python-line-length')
  assert.equal(raisedProblems.some((problem) => problem.file === 'code/long_line.py'), false)
  assert.equal(raisedProblems.some((problem) => problem.file === 'comments/long_comment.py'), true)
})

test('a trailing noqa suppresses findings on that line', () => {
  const root = newRoot('noqa')
  write(root, 'src/noqa.py', `value = "${'a'.repeat(80)}"  # noqa\n`)
  const result = run(root, ['.'])
  assert.equal(result.status, 0, result.stderr)
})

test('reports Any aliases and non-four-space block indentation', () => {
  const root = newRoot('variants')
  write(root, 'alias/use_any.py', 'import typing as t\n\nvalue: t.Any = 1\n')
  write(root, 'indent/two_spaces.py', 'def f():\n  return 1\n')
  const result = run(root, ['.', '--json'])
  assert.equal(result.status, 1, result.stderr)
  const parsed = JSON.parse(result.stdout)
  const alias = parsed.problems.find((item) => item.rule === 'no-any')
  assert.ok(alias, JSON.stringify(parsed))
  assert.equal(alias.file, 'alias/use_any.py')
  assert.equal(alias.line, 3)
  const indentation = parsed.problems.find((item) => item.rule === 'python-indentation')
  assert.ok(indentation, JSON.stringify(parsed))
  assert.equal(indentation.file, 'indent/two_spaces.py')
  assert.equal(indentation.line, 2)
})

test('tabs inside multiline strings are data, not indentation', () => {
  const root = newRoot('string-tab')
  write(
    root,
    'src/text.py',
    'def text():\n    value = """first\n\tsecond\n"""\n    return value\n',
  )
  const result = run(root, ['.', '--json'])
  assert.equal(result.status, 0, result.stderr)
  const parsed = JSON.parse(result.stdout)
  assert.deepEqual(
    parsed.problems.filter((item) => item.rule === 'python-indentation'),
    [],
  )
})

test('line numbers follow Python newlines when strings contain Unicode separators', () => {
  const root = newRoot('separators')
  const longLine = `value = "${'x'.repeat(80)}"`
  write(root, 'src/unicode.py', `text = "a\u2028b"\n${longLine}\n`)
  const result = run(root, ['.', '--json'])
  assert.equal(result.status, 1, result.stderr)
  const parsed = JSON.parse(result.stdout)
  const problem = parsed.problems.find((item) => item.rule === 'python-line-length')
  assert.ok(problem, JSON.stringify(parsed))
  assert.equal(problem.line, 2)
})

test('a UTF-8 BOM is accepted', () => {
  const root = newRoot('bom')
  write(
    root,
    'src/bom.py',
    '\uFEFF"""BOM."""\n\ndef run():\n    """Runs."""\n    return 1\n',
  )
  const result = run(root, ['.'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test('falls back from an old python3 to a working python', () => {
  const found = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' })
  assert.equal(found.status, 0, found.stderr)
  const real = found.stdout.trim()
  const root = newRoot('fallback')
  write(root, 'src/clean.py', cleanFile())
  const bin = path.join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  const old = path.join(bin, 'python3')
  writeFileSync(
    old,
    '#!/bin/sh\necho "python helper requires Python 3.10 or newer (found 3.9)" >&2\nexit 2\n',
  )
  chmodSync(old, 0o755)
  const wrapper = path.join(bin, 'python')
  writeFileSync(wrapper, `#!/bin/sh\nexec "${real}" "$@"\n`)
  chmodSync(wrapper, 0o755)
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }
  delete env.PYTHON
  const result = run(root, ['.'], env)
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test('falls back when an old python3 exits before reading a large payload', () => {
  const found = spawnSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' })
  assert.equal(found.status, 0, found.stderr)
  const real = found.stdout.trim()
  const root = newRoot('fallback-large')
  const bin = path.join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  const old = path.join(bin, 'python3')
  writeFileSync(
    old,
    '#!/bin/sh\necho "python helper requires Python 3.10 or newer (found 3.9)" >&2\nexit 2\n',
  )
  chmodSync(old, 0o755)
  const wrapper = path.join(bin, 'python')
  writeFileSync(wrapper, `#!/bin/sh\nexec "${real}" "$@"\n`)
  chmodSync(wrapper, 0o755)
  const previousPath = process.env.PATH
  const previousPython = process.env.PYTHON
  process.env.PATH = `${bin}:${previousPath}`
  delete process.env.PYTHON
  try {
    const payload = 'x = 1\n'.repeat(20000)
    const results = analyzePythonFiles([{ relative: 'big.py', text: payload }])
    assert.equal(results.length, 1)
    assert.equal(results[0].relative, 'big.py')
  } finally {
    process.env.PATH = previousPath
    if (previousPython === undefined) delete process.env.PYTHON
    else process.env.PYTHON = previousPython
  }
})

test('does not ignore a source folder named env', () => {
  const root = newRoot('env-dir')
  write(root, 'src/env/long.py', `value = "${'a'.repeat(80)}"\n`)
  const result = run(root, ['.', '--json'])
  assert.equal(result.status, 1, result.stderr)
  const parsed = JSON.parse(result.stdout)
  assert.ok(parsed.problems.some((item) => item.file === 'src/env/long.py' && item.rule === 'python-line-length'))
})

test('audit never executes target code', () => {
  const root = newRoot('noexec')
  write(
    root,
    'src/side_effect.py',
    "from pathlib import Path\n\nPath('marker.txt').write_text('executed')\n",
  )
  const result = run(root, ['.'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(existsSync(path.join(root, 'marker.txt')), false)
})

test('syntax errors are reported without crashing', () => {
  const root = newRoot('syntax')
  write(root, 'src/broken.py', 'def broken(:\n    pass\n')
  const result = run(root, ['.', '--json'])
  assert.equal(result.status, 1)
  const parsed = JSON.parse(result.stdout)
  const problem = parsed.problems.find((item) => item.rule === 'python-syntax')
  assert.ok(problem, JSON.stringify(parsed))
  assert.equal(problem.file, 'src/broken.py')
  assert.equal(problem.line, 1)
  assert.match(problem.message, /parse error at line 1/mu)
})

test('usage errors exit 2 and help exits 0', () => {
  const root = newRoot('usage')
  write(root, 'src/clean.py', cleanFile())
  assert.equal(run(root, []).status, 2)
  assert.equal(run(root, ['missing-dir']).status, 2)
  assert.equal(run(root, ['.', '--nope']).status, 2)
  assert.equal(run(root, ['.', '--line-length', 'abc']).status, 2)
  assert.equal(run(root, ['.', '--agents-index']).status, 2)
  const help = run(root, ['--help'])
  assert.equal(help.status, 0)
  assert.match(help.stdout, /Usage: node audit-python\.mjs/mu)
  assert.match(help.stdout, /file:line: rule \(source-skill\) message/u)
})
