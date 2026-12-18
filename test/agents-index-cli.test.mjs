import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SKILL_SCRIPTS = path.join(ROOT, 'skills/coding-standards/scripts')
const TYPESCRIPT_PACKAGE = path.join(ROOT, 'node_modules/typescript')
const SOURCE = '/** Adds one. */\nexport function addOne(value: number) {\n  return value + 1\n}\n'
const roots = []

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function fixture(files = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'agents-index-cli-'))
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

function copySkill(root, prefix = 'installed') {
  const scripts = path.join(root, prefix, 'scripts')
  mkdirSync(path.dirname(scripts), { recursive: true })
  cpSync(SKILL_SCRIPTS, scripts, { recursive: true })
  return path.join(scripts, 'agents-index.mjs')
}

function addCompiler(directory) {
  mkdirSync(path.join(directory, 'node_modules'), { recursive: true })
  symlinkSync(TYPESCRIPT_PACKAGE, path.join(directory, 'node_modules/typescript'), 'dir')
}

function environment(overrides = {}) {
  const env = { ...process.env, ...overrides }
  if (!('AGENTS_INDEX_TYPESCRIPT' in overrides)) delete env.AGENTS_INDEX_TYPESCRIPT
  return env
}

function run(script, cwd, args, env = environment()) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env })
}

function project() {
  const root = fixture({ 'project/src/a.ts': SOURCE })
  return { root, script: copySkill(root), cwd: path.join(root, 'project') }
}

function assertIndexed(result, root, label) {
  assert.equal(result.status, 0, `${label}: ${result.stderr}`)
  const index = readFileSync(path.join(root, 'project/src/AGENTS.md'), 'utf8')
  assert.match(index, /\| `addOne` \| 2-4 \| `value: number` \| Adds one\. \|/u)
}

test('loads typescript from each explicit --typescript path form', () => {
  const forms = [
    {
      name: 'project directory',
      setup(root) {
        addCompiler(path.join(root, 'compiler'))
        return path.join(root, 'compiler')
      },
    },
    {
      name: 'node_modules directory',
      setup(root) {
        addCompiler(path.join(root, 'compiler'))
        return path.join(root, 'compiler/node_modules')
      },
    },
    {
      name: 'typescript package directory',
      setup(root) {
        const packageDirectory = path.join(root, 'standalone-typescript')
        symlinkSync(TYPESCRIPT_PACKAGE, packageDirectory, 'dir')
        return packageDirectory
      },
    },
  ]
  for (const form of forms) {
    const { root, script, cwd } = project()
    const typescript = form.setup(root)
    const result = run(script, cwd, ['--write', 'src', '--typescript', typescript])
    assertIndexed(result, root, form.name)
  }
})

test('loads typescript from AGENTS_INDEX_TYPESCRIPT', () => {
  const { root, script, cwd } = project()
  addCompiler(path.join(root, 'compiler'))
  const env = environment({ AGENTS_INDEX_TYPESCRIPT: path.join(root, 'compiler') })
  const result = run(script, cwd, ['--write', 'src'], env)
  assertIndexed(result, root, 'environment variable')
})

test('prefers --typescript over AGENTS_INDEX_TYPESCRIPT', () => {
  const { root, script, cwd } = project()
  addCompiler(path.join(root, 'compiler'))
  const env = environment({ AGENTS_INDEX_TYPESCRIPT: path.join(root, 'missing') })
  const result = run(script, cwd, ['--write', 'src', '--typescript', path.join(root, 'compiler')], env)
  assertIndexed(result, root, 'cli precedence')
})

test('finds typescript in a sibling dsh-skills clone', () => {
  for (const suffix of ['dsh-skills', 'projects/dsh-skills']) {
    const root = fixture({ 'project/src/a.ts': SOURCE })
    const script = copySkill(root)
    addCompiler(path.join(root, suffix))
    const cwd = path.join(root, 'project')
    const result = run(script, cwd, ['--write', 'src'])
    assertIndexed(result, root, suffix)
  }
})

test('reports options and a working command when typescript is unavailable', () => {
  const { root, script, cwd } = project()
  const result = run(script, cwd, ['--check', 'src'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /--typescript/u)
  assert.match(result.stderr, /AGENTS_INDEX_TYPESCRIPT/u)
  assert.match(
    result.stderr,
    /Clone dsh-skills, run npm install once in the clone, then run:/u,
  )
  assert.ok(
    result.stderr.includes(
      `cd dsh-skills && node skills/coding-standards/scripts/agents-index.mjs ${path.join(root, 'project/src')} --check`,
    ),
  )
  assert.ok(result.stderr.includes(`${path.join(root, 'project/src')} --check`))
})

test('prints a command for a detected sibling clone without dependencies', () => {
  const root = fixture({ 'project/src/a.ts': SOURCE })
  const cloneScript = copySkill(root, 'dsh-skills/skills/coding-standards')
  const clone = path.join(root, 'dsh-skills')
  const result = run(cloneScript, path.join(root, 'project'), ['--check', 'src'])
  assert.equal(result.status, 2)
  assert.ok(result.stderr.includes(`Detected a dsh-skills clone at ${clone}`))
  assert.ok(
    result.stderr.includes(
      `cd ${clone} && node ${cloneScript} ${path.join(root, 'project/src')} --check`,
    ),
  )
  assert.match(result.stderr, /--typescript/u)
  assert.match(result.stderr, /AGENTS_INDEX_TYPESCRIPT/u)
})

test('requires a path after --typescript', () => {
  const { script, cwd } = project()
  assert.equal(run(script, cwd, ['--check', 'src', '--typescript']).status, 2)
  assert.equal(run(script, cwd, ['--check', 'src', '--typescript', '--recursive']).status, 2)
})

test('indexes a Python-only project from an installed skill copy without TypeScript', () => {
  const root = fixture({
    'project/src/a.py': '"""A."""\n\ndef a():\n    """Returns a."""\n    return 1\n',
  })
  const script = copySkill(root)
  const result = run(script, path.join(root, 'project'), ['--write', 'src'], environment())
  assert.equal(result.status, 0, result.stderr)
  const index = readFileSync(path.join(root, 'project/src/AGENTS.md'), 'utf8')
  assert.match(index, /\| `a` \| 3-5 \| none \| Returns a\. \|/u)
})
