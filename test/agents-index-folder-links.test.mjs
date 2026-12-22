import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = path.join(ROOT, 'skills/coding-standards/scripts/agents-index.mjs')
const SOURCE = '/** Returns a value. */\nexport function value(): number {\n  return 1\n}\n'
const roots = []

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'agents-index-links-'))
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

function twoSources(folder) {
  return { [`${folder}/a.ts`]: SOURCE, [`${folder}/b.ts`]: SOURCE }
}

test('recursive write creates folder indexes and a stable root folder-indexes block', () => {
  const root = fixture({
    ...twoSources('lib'),
    ...twoSources('src/classify'),
    ...twoSources('src/tools'),
  })

  const result = run(root, ['--write', '--recursive', '.'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(read(root, 'lib/AGENTS.md'), /<!-- agents-index:begin -->/u)
  assert.match(read(root, 'src/classify/AGENTS.md'), /<!-- agents-index:begin -->/u)
  assert.match(read(root, 'src/tools/AGENTS.md'), /<!-- agents-index:begin -->/u)

  const expected = [
    `# ${path.basename(root)}`,
    '',
    '<!-- folder-indexes:begin -->',
    '## Folder indexes',
    '',
    '- [lib/AGENTS.md](lib/AGENTS.md)',
    '- [src/classify/AGENTS.md](src/classify/AGENTS.md)',
    '- [src/tools/AGENTS.md](src/tools/AGENTS.md)',
    '<!-- folder-indexes:end -->',
    '',
  ].join('\n')
  assert.equal(read(root, 'AGENTS.md'), expected)
  assert.equal(existsSync(path.join(root, 'src/AGENTS.md')), false)
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)

  assert.equal(run(root, ['--write', '--recursive', '.']).status, 0)
  assert.equal(read(root, 'AGENTS.md'), expected)
})

test('a nested folder index is listed at the root and excluded from its own block', () => {
  const root = fixture({
    ...twoSources('src'),
    ...twoSources('src/classify'),
  })
  assert.equal(run(root, ['--write', '--recursive', '.']).status, 0)
  assert.match(
    read(root, 'AGENTS.md'),
    /- \[src\/AGENTS\.md\]\(src\/AGENTS\.md\)\n- \[src\/classify\/AGENTS\.md\]\(src\/classify\/AGENTS\.md\)/u,
  )
  const nested = read(root, 'src/AGENTS.md')
  assert.match(nested, /<!-- agents-index:begin -->/u)
  assert.match(
    nested,
    /<!-- folder-indexes:begin -->\n## Folder indexes\n\n- \[src\/classify\/AGENTS\.md\]\(classify\/AGENTS\.md\)\n<!-- folder-indexes:end -->/u,
  )
  assert.doesNotMatch(nested, /- \[src\/AGENTS\.md\]/u)
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)
})

test('check fails when a new folder index is missing from the root block and write fixes it', () => {
  const root = fixture(twoSources('packages/alpha'))
  assert.equal(run(root, ['--write', '--recursive', '.']).status, 0)
  const before = read(root, 'AGENTS.md')
  assert.match(before, /- \[packages\/alpha\/AGENTS\.md\]\(packages\/alpha\/AGENTS\.md\)/u)

  write(root, 'packages/beta/a.ts', SOURCE)
  write(root, 'packages/beta/b.ts', SOURCE)
  assert.equal(run(root, ['--write', 'packages/beta']).status, 0)
  assert.equal(read(root, 'AGENTS.md'), before)

  const stale = run(root, ['--check', '--recursive', '.'])
  assert.equal(stale.status, 1)
  assert.match(
    stale.stderr,
    /missing folder index link: AGENTS\.md does not link packages\/beta\/AGENTS\.md; run agents-index\.mjs --write --recursive/u,
  )
  assert.match(
    stale.stderr,
    /missing folder index entry: AGENTS\.md lacks packages\/beta\/AGENTS\.md; run agents-index\.mjs --write --recursive/u,
  )
  assert.equal(read(root, 'AGENTS.md'), before)

  const updated = run(root, ['--write', '--recursive', '.'])
  assert.equal(updated.status, 0, updated.stderr)
  assert.match(
    read(root, 'AGENTS.md'),
    /- \[packages\/alpha\/AGENTS\.md\]\(packages\/alpha\/AGENTS\.md\)\n- \[packages\/beta\/AGENTS\.md\]\(packages\/beta\/AGENTS\.md\)/u,
  )
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)
})

test('nested parent AGENTS.md is the nearest ancestor and receives the link block', () => {
  const root = fixture({
    'src/AGENTS.md': '# src\n\nManual parent note.\n',
    ...twoSources('src/classify'),
  })

  const written = run(root, ['--write', '--recursive', '.'])
  assert.equal(written.status, 0, written.stderr)
  assert.equal(
    read(root, 'src/AGENTS.md'),
    [
      '# src',
      '',
      'Manual parent note.',
      '',
      '<!-- folder-indexes:begin -->',
      '## Folder indexes',
      '',
      '- [src/classify/AGENTS.md](classify/AGENTS.md)',
      '<!-- folder-indexes:end -->',
      '',
    ].join('\n'),
  )
  assert.match(
    read(root, 'AGENTS.md'),
    /- \[src\/classify\/AGENTS\.md\]\(src\/classify\/AGENTS\.md\)/u,
  )
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)

  write(root, 'src/AGENTS.md', '# src\n\nManual parent note.\n')
  const missingParent = run(root, ['--check', '--recursive', '.'])
  assert.equal(missingParent.status, 1)
  assert.match(
    missingParent.stderr,
    /missing folder index link: src\/AGENTS\.md does not link src\/classify\/AGENTS\.md; run agents-index\.mjs --write --recursive/u,
  )

  assert.equal(run(root, ['--write', '--recursive', '.']).status, 0)
  assert.match(read(root, 'src/AGENTS.md'), /\(classify\/AGENTS\.md\)/u)
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)
})

test('manual links at the nearest ancestor are accepted with relative and root-relative targets', () => {
  const root = fixture(twoSources('src/classify'))
  assert.equal(run(root, ['--write', 'src/classify']).status, 0)
  assert.equal(existsSync(path.join(root, 'AGENTS.md')), false)

  const links = [
    'classify/AGENTS.md',
    './classify/AGENTS.md',
    '../src/classify/AGENTS.md',
    'src/classify/AGENTS.md',
  ]
  for (const target of links) {
    write(root, 'src/AGENTS.md', `# src\n\n- [classify](${target})\n`)
    assert.equal(run(root, ['--check', '--recursive', '.']).status, 0, target)
  }

  write(root, 'src/AGENTS.md', '# src\n\nNo link here.\n')
  const missing = run(root, ['--check', '--recursive', '.'])
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /src\/AGENTS\.md does not link src\/classify\/AGENTS\.md/u)
})

test('stale folder-index entries are reported and removed from root and ancestor files', () => {
  const root = fixture({
    'src/AGENTS.md': '# src\n',
    ...twoSources('src/classify'),
    ...twoSources('src/legacy'),
  })
  assert.equal(run(root, ['--write', '--recursive', '.']).status, 0)
  assert.match(read(root, 'AGENTS.md'), /src\/legacy\/AGENTS\.md/u)
  assert.match(read(root, 'src/AGENTS.md'), /legacy\/AGENTS\.md/u)

  rmSync(path.join(root, 'src/legacy'), { recursive: true, force: true })
  const stale = run(root, ['--check', '--recursive', '.'])
  assert.equal(stale.status, 1)
  assert.match(
    stale.stderr,
    /stale folder index entry: AGENTS\.md lists src\/legacy\/AGENTS\.md; run agents-index\.mjs --write --recursive/u,
  )
  assert.match(
    stale.stderr,
    /stale folder index entry: src\/AGENTS\.md lists src\/legacy\/AGENTS\.md; run agents-index\.mjs --write --recursive/u,
  )

  const fixed = run(root, ['--write', '--recursive', '.'])
  assert.equal(fixed.status, 0, fixed.stderr)
  assert.doesNotMatch(read(root, 'AGENTS.md'), /legacy/u)
  assert.doesNotMatch(read(root, 'src/AGENTS.md'), /legacy/u)
  assert.match(read(root, 'src/AGENTS.md'), /- \[src\/classify\/AGENTS\.md\]\(classify\/AGENTS\.md\)/u)
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)
})

test('write preserves manual notes and coexists with the folder own agents-index block', () => {
  const root = fixture({
    'AGENTS.md': '# repo\n\nManual intro.\n\n## Folder indexes\n\n- [manual](src/classify/AGENTS.md)\n',
    'root-a.ts': SOURCE,
    'root-b.ts': SOURCE,
    ...twoSources('src/classify'),
  })

  const result = run(root, ['--write', '--recursive', '.'])
  assert.equal(result.status, 0, result.stderr)
  const content = read(root, 'AGENTS.md')
  assert.match(content, /^# repo\n\nManual intro\./u)
  assert.match(content, /## Folder indexes\n\n- \[manual\]\(src\/classify\/AGENTS\.md\)/u)
  assert.equal((content.match(/<!-- agents-index:begin -->/gu) ?? []).length, 1)
  assert.equal((content.match(/<!-- folder-indexes:begin -->/gu) ?? []).length, 1)
  assert.match(
    content,
    /<!-- folder-indexes:begin -->\n## Folder indexes\n\n- \[src\/classify\/AGENTS\.md\]\(src\/classify\/AGENTS\.md\)\n<!-- folder-indexes:end -->/u,
  )
  assert.equal(run(root, ['--check', '--recursive', '.']).status, 0)

  assert.equal(run(root, ['--write', '--recursive', '.']).status, 0)
  assert.equal(read(root, 'AGENTS.md'), content)
})

test('non-recursive runs leave folder-index links untouched', () => {
  const root = fixture({
    'AGENTS.md': '# root\n\nManual only.\n',
    ...twoSources('src/classify'),
  })
  const result = run(root, ['--write', 'src/classify'])
  assert.equal(result.status, 0, result.stderr)
  assert.equal(read(root, 'AGENTS.md'), '# root\n\nManual only.\n')
  assert.equal(existsSync(path.join(root, 'src/AGENTS.md')), false)
  assert.equal(run(root, ['--check', 'src/classify']).status, 0)
})

test('a single folder-indexes marker is an error in write and check', () => {
  const malformed = '# root\n\n<!-- folder-indexes:begin -->\n## Folder indexes\n'
  const root = fixture({
    'AGENTS.md': malformed,
    ...twoSources('src/classify'),
  })

  const writeResult = run(root, ['--write', '--recursive', '.'])
  assert.equal(writeResult.status, 1)
  assert.match(writeResult.stderr, /AGENTS\.md has only one folder-indexes marker/u)
  assert.equal(read(root, 'AGENTS.md'), malformed)

  const checkResult = run(root, ['--check', '--recursive', '.'])
  assert.equal(checkResult.status, 1)
  assert.match(checkResult.stderr, /AGENTS\.md has only one folder-indexes marker/u)
})

test('git repositories resolve the root from the top-level for multiple targets', (t) => {
  const root = fixture({
    ...twoSources('packages/alpha'),
    ...twoSources('packages/beta'),
  })
  const init = spawnSync('git', ['init', '-q'], { cwd: root, encoding: 'utf8' })
  if (init.status !== 0) {
    t.skip('git is unavailable')
    return
  }

  const written = run(root, ['--write', '--recursive', 'packages/alpha', 'packages/beta'])
  assert.equal(written.status, 0, written.stderr)
  assert.equal(
    read(root, 'AGENTS.md'),
    [
      `# ${path.basename(root)}`,
      '',
      '<!-- folder-indexes:begin -->',
      '## Folder indexes',
      '',
      '- [packages/alpha/AGENTS.md](packages/alpha/AGENTS.md)',
      '- [packages/beta/AGENTS.md](packages/beta/AGENTS.md)',
      '<!-- folder-indexes:end -->',
      '',
    ].join('\n'),
  )
  assert.equal(run(root, ['--check', '--recursive', 'packages/alpha', 'packages/beta']).status, 0)
})
