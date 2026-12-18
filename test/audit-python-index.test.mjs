import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const AUDIT = path.join(ROOT, 'skills/coding-standards/scripts/audit-python.mjs')
const AGENTS_INDEX = path.join(ROOT, 'skills/coding-standards/scripts/agents-index.mjs')
const roots = []

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function newRoot(name) {
  const root = mkdtempSync(path.join(tmpdir(), `audit-python-index-${name}-`))
  roots.push(root)
  return root
}

function write(root, relative, content) {
  const file = path.join(root, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}

function run(script, root, args, env = process.env) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', env })
}

function pythonModule(name) {
  return `"""${name}."""\n\ndef ${name}():\n    """Returns ${name}."""\n    return "${name}"\n`
}

test('a folder with two Python files requires a current AGENTS index', () => {
  const root = newRoot('two')
  write(root, 'src/alpha.py', pythonModule('alpha'))
  write(root, 'src/beta.py', pythonModule('beta'))

  const missing = run(AUDIT, root, ['.', '--json'])
  assert.equal(missing.status, 1, missing.stderr)
  const missingParsed = JSON.parse(missing.stdout)
  const problem = missingParsed.problems.find((item) => item.rule === 'agents-index')
  assert.ok(problem, JSON.stringify(missingParsed))
  assert.equal(problem.file, 'src/AGENTS.md')
  assert.match(problem.message, /missing AGENTS\.md/u)

  const generated = run(AGENTS_INDEX, root, ['--write', 'src'])
  assert.equal(generated.status, 0, generated.stderr)
  const clean = run(AUDIT, root, ['.'])
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)

  write(root, 'src/alpha.py', `"""alpha."""\n\n# Added line.\ndef alpha():\n    """Returns alpha."""\n    return "alpha"\n`)
  const drift = run(AUDIT, root, ['.', '--json'])
  assert.equal(drift.status, 1, drift.stderr)
  const driftParsed = JSON.parse(drift.stdout)
  assert.ok(driftParsed.problems.some((item) => item.rule === 'agents-index' && /out of date/u.test(item.message)))
})

test('a single small Python file at the project root does not require an index', () => {
  const root = newRoot('root-file')
  write(root, 'manage.py', '"""Manage."""\n\ndef main():\n    """Runs main."""\n    return 1\n')
  const result = run(AUDIT, root, ['.'])
  assert.equal(result.status, 0, result.stdout + result.stderr)
})

test('a Python file above 400 lines is reported at line 401', () => {
  const root = newRoot('long')
  const lines = [
    '"""Long module."""',
    'def long_function():',
    '    """Returns one."""',
    '    return 1',
  ]
  while (lines.length < 405) lines.push('# filler')
  write(root, 'long/long_file.py', `${lines.join('\n')}\n`)

  const generated = run(AGENTS_INDEX, root, ['--write', 'long'])
  assert.equal(generated.status, 0, generated.stderr)
  const result = run(AUDIT, root, ['.', '--json'])
  assert.equal(result.status, 1, result.stderr)
  const parsed = JSON.parse(result.stdout)
  const problem = parsed.problems.find((item) => item.rule === 'source-file-length')
  assert.ok(problem, JSON.stringify(parsed))
  assert.equal(problem.file, 'long/long_file.py')
  assert.equal(problem.line, 401)
  assert.match(problem.message, /405 lines/u)
})

test('missing agents-index script exits 2 with an actionable message', () => {
  const root = newRoot('missing-index')
  write(root, 'src/clean.py', '"""Clean."""\n\ndef clean():\n    """Returns one."""\n    return 1\n')
  const result = run(AUDIT, root, ['.', '--agents-index', path.join(root, 'missing.mjs')])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /audit-python: agents-index script not found/u)
})

test('agents-index environment failures exit 2', () => {
  const root = newRoot('index-env')
  write(root, 'src/a.py', '"""A."""\n\ndef a():\n    """A."""\n    return 1\n')
  write(root, 'src/b.py', '"""B."""\n\ndef b():\n    """B."""\n    return 1\n')
  write(root, 'src/AGENTS.md', '# src\n\n<!-- agents-index:begin -->\n<!-- agents-index:end -->\n')
  const fake = path.join(root, 'fake-agents-index.mjs')
  write(
    root,
    'fake-agents-index.mjs',
    "console.error('agents-index: cannot find a compatible typescript compiler API');\nprocess.exit(2);\n",
  )
  const result = run(AUDIT, root, ['.', '--agents-index', fake])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /audit-python: agents-index could not run: cannot find a compatible typescript compiler API/u)
})

test('missing Python interpreter exits 2 with an actionable message', () => {
  const root = newRoot('missing-python')
  write(root, 'src/clean.py', '"""Clean."""\n\ndef clean():\n    """Returns one."""\n    return 1\n')
  const env = { ...process.env, PYTHON: '/nonexistent/python-for-test' }
  const result = run(AUDIT, root, ['.'], env)
  assert.equal(result.status, 2)
  assert.match(result.stderr, /audit-python: cannot find Python 3\.10\+/u)
  assert.match(result.stderr, /PYTHON/u)
})
