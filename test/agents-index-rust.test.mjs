import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPTS = path.join(ROOT, 'skills/coding-standards/scripts')
const SCRIPT = path.join(SCRIPTS, 'agents-index.mjs')
const roots = []

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'agents-index-rust-'))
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

function environment(overrides = {}) {
  const env = { ...process.env, ...overrides }
  if (!('AGENTS_INDEX_TYPESCRIPT' in overrides)) delete env.AGENTS_INDEX_TYPESCRIPT
  return env
}

function run(cwd, args, env = process.env, script = SCRIPT) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env })
}

function copySkill(root) {
  const scripts = path.join(root, 'installed/scripts')
  mkdirSync(path.dirname(scripts), { recursive: true })
  cpSync(SCRIPTS, scripts, { recursive: true })
  return path.join(scripts, 'agents-index.mjs')
}

function rustLibrary() {
  return [
    '/// Adds two numbers.',
    '/// Trailing doc detail.',
    '#[inline]',
    'pub async fn add(',
    '    mut value: u32,',
    '    name: &str,',
    ') -> u32 {',
    '    /// Returns the value.',
    '    fn helper(x: u8) -> u8 {',
    '        x',
    '    }',
    '    value',
    '}',
    '',
    '/// Reads a pointer.',
    '#[derive(Debug)]',
    'pub(crate) const unsafe extern "C" fn raw_ptr<T: Clone>(',
    '    data: &[u8],',
    '    flag: bool,',
    ') -> usize',
    'where',
    '    T: Fn(i32) -> i32,',
    '{',
    '    0',
    '}',
    '',
    'impl<T> Store<T> {',
    '    /// Saves a value.',
    '    pub fn save(&mut self, value: T) {',
    '        self.value = Some(value);',
    '    }',
    '}',
    '',
    'impl fmt::Display for Store<T> {',
    '    /** Formats a store. */',
    '    #[inline]',
    '    fn fmt(&self, f: &mut fmt::Formatter<\'_>) -> fmt::Result {',
    '        write!(f, "{}", self.value)',
    '    }',
    '}',
    '',
    '/// Runs a job.',
    'pub trait Runner {',
    '    /// Declares only.',
    '    fn run(&self);',
    '    // Handles the default path.',
    '    #[inline]',
    '    fn default(&self) -> bool {',
    '        true',
    '    }',
    '}',
    '',
    'mod outer {',
    '    mod inner {',
    '        // Module function.',
    '        pub(crate) fn module_fn() {}',
    '    }',
    '}',
  ].join('\n')
}

test('generates a Rust index with methods, traits, modules, attributes and modifiers', () => {
  const root = fixture({ 'src/lib.rs': rustLibrary() })
  const result = run(root, ['--write', 'src'])
  assert.equal(result.status, 0, result.stderr)

  const index = read(root, 'src/AGENTS.md')
  assert.match(index, /^# src\n\n<!-- agents-index:begin -->/u)
  assert.match(index, /\| `add` \| 4-13 \| `mut value: u32, name: &str` \| Adds two numbers\. \|/u)
  assert.match(index, /\| `add\.helper` \| 9-11 \| `x: u8` \| Returns the value\. \|/u)
  assert.match(index, /\| `raw_ptr` \| 17-25 \| `data: &\[u8\], flag: bool` \| Reads a pointer\. \|/u)
  assert.match(index, /\| `Store\.save` \| 29-31 \| `&mut self, value: T` \| Saves a value\. \|/u)
  assert.match(index, /\| `Store\.fmt` \| 37-39 \| `&self, f: &mut fmt::Formatter<'_>` \| Formats a store\. \|/u)
  assert.match(index, /\| `Runner\.default` \| 48-50 \| `&self` \| Handles the default path\. \|/u)
  assert.match(index, /\| `outer\.inner\.module_fn` \| 56-56 \| none \| Module function\. \|/u)
  assert.doesNotMatch(index, /Runner\.run/u)
  assert.equal(index.split('\n').filter((line) => /^\| `/.test(line)).length, 7)
  assert.equal(run(root, ['--check', 'src']).status, 0)
})

test('ignores functions in strings, comments, macros, extern blocks and closures', () => {
  const root = fixture({
    'src/traps.rs': [
      '/// Real function.',
      'pub fn real() {',
      '    let a = "fn fake_string() {}";',
      '    let b = r#"fn fake_raw() {}"#;',
      '    let c = br##"fn fake_byte() {}"##;',
      '    let d = b"fn fake_byte_string() {}";',
      '    let e = c"fn fake_c_string() {}";',
      '    let f = \'x\';',
      '    let lifetime: &\'static str = "x";',
      '    let closure = |x: i32| x + 1;',
      '    let closure2 = move || { 2 };',
      '    // fn fake_line_comment() {}',
      '    /* fn fake_block_comment() {} /* nested fn fake_nested() {} */ */',
      '    let escaped = "\\"fn fake_escaped() {}\\"";',
      '}',
      '',
      'macro_rules! make_fn {',
      '    () => { fn generated() {} };',
      '}',
      'make_fn!();',
      '',
      'extern "C" {',
      '    fn extern_declaration();',
      '}',
      '',
      '#[cfg(test)]',
      'mod tests {',
      '    /// Tests one.',
      '    #[test]',
      '    fn works() {',
      '        // Runs an inner helper.',
      '        fn inner_helper() {}',
      '        // Runs a second helper.',
      '        fn second_helper() {}',
      '        inner_helper();',
      '        second_helper();',
      '    }',
      '}',
      '',
      '// TODO: docs later.',
      '/// Real doc stays.',
      'fn mixed_directives() {}',
    ].join('\n'),
  })
  const result = run(root, ['--write', 'src'])
  assert.equal(result.status, 0, result.stderr)

  const index = read(root, 'src/AGENTS.md')
  assert.match(index, /\| `real` \| 2-15 \| none \| Real function\. \|/u)
  assert.match(index, /\| `tests\.works` \| 30-37 \| none \| Tests one\. \|/u)
  assert.match(index, /\| `tests\.works\.inner_helper` \| 32-32 \| none \| Runs an inner helper\. \|/u)
  assert.match(index, /\| `tests\.works\.second_helper` \| 34-34 \| none \| Runs a second helper\. \|/u)
  assert.match(index, /\| `mixed_directives` \| 42-42 \| none \| Real doc stays\. \|/u)
  assert.doesNotMatch(index, /fake_|generated|extern_declaration|closure|nested/u)
  assert.equal(index.split('\n').filter((line) => /^\| `/.test(line)).length, 5)
})

test('skips Rust target directories in recursive runs', () => {
  const root = fixture({
    'src/a.rs': '/// A.\nfn a() {}\n',
    'src/b.rs': '/// B.\nfn b() {}\n',
    'target/debug/generated.rs': '/// Generated.\nfn generated() {}\n',
  })
  const result = run(root, ['--write', '--recursive', '.'])
  assert.equal(result.status, 0, result.stderr)
  assert.match(read(root, 'src/AGENTS.md'), /\| `a` \| 2-2 \| none \| A\. \|/u)
  assert.match(read(root, 'src/AGENTS.md'), /\| `b` \| 2-2 \| none \| B\. \|/u)
  assert.equal(existsSync(path.join(root, 'target/AGENTS.md')), false)
})

test('keeps existing Rust descriptions and reports drift with --check', () => {
  const root = fixture({
    'src/lib.rs': ['/// Alpha.', 'fn alpha() {}', '', 'fn beta() {}', ''].join('\n'),
  })
  const originalSource = read(root, 'src/lib.rs')
  const filled = run(root, ['--write', '--fill-from-comments', 'src'])
  assert.equal(filled.status, 1)
  assert.equal(read(root, 'src/lib.rs'), originalSource)

  const agentsPath = path.join(root, 'src/AGENTS.md')
  let content = readFileSync(agentsPath, 'utf8')
  content = content.replaceAll('TODO: describe this function.', 'Described in the table.')
  content = `Manual note before.\n\n${content}\nManual note after.\n`
  writeFileSync(agentsPath, content, 'utf8')

  const second = run(root, ['--write', 'src'])
  assert.equal(second.status, 0, second.stderr)
  assert.equal(read(root, 'src/AGENTS.md'), content)
  assert.equal(run(root, ['--check', 'src']).status, 0)

  write(root, 'src/lib.rs', ['const VALUE: i32 = 1;', '', '/// Alpha.', 'fn alpha() {}', '', 'fn beta() {}', ''].join('\n'))
  const drift = run(root, ['--check', 'src'])
  assert.equal(drift.status, 1)
  assert.match(drift.stdout, /out of date: src\/AGENTS\.md/u)
  assert.equal(read(root, 'src/AGENTS.md'), content)
})

test('--fill-from-comments leaves Rust sources untouched in a mixed folder', () => {
  const root = fixture({
    'src/a.rs': 'fn alpha() {}\n',
    'src/b.ts': 'export function beta() {\n  return 1\n}\n',
  })
  const before = read(root, 'src/a.rs')
  const result = run(root, ['--write', '--fill-from-comments', 'src'])
  assert.equal(result.status, 1)
  assert.equal(read(root, 'src/a.rs'), before)
  assert.match(result.stderr, /missing description: a\.rs:alpha/u)
})

test('reports missing Rust descriptions and parse errors without writing an index', () => {
  const missing = fixture({ 'src/plain.rs': 'fn alpha() {}\n' })
  const result = run(missing, ['--write', 'src'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /missing description: plain\.rs:alpha/u)
  assert.match(read(missing, 'src/AGENTS.md'), /TODO: describe this function\./u)

  const cases = [
    { source: 'fn broken() {\n    let x = 1;\n', line: 1 },
    { source: 'fn broken() {\n    let x = (1;\n', line: 2 },
    { source: 'fn broken() {\n    let x = [1, 2;\n}\n', line: 3 },
    { source: 'fn broken() {\n    let s = "oops;\n}\n', line: 2 },
    { source: 'fn broken() {\n    let s = r#"oops;\n}\n', line: 2 },
    { source: 'fn broken() {\n    /* oops\n}\n', line: 2 },
  ]
  for (const item of cases) {
    const broken = fixture({ 'broken/bad.rs': item.source })
    const parse = run(broken, ['--write', 'broken'])
    assert.equal(parse.status, 1)
    assert.match(parse.stderr, new RegExp(`bad\\.rs: parse error at line ${item.line}`, 'u'))
    assert.equal(existsSync(path.join(broken, 'broken/AGENTS.md')), false)
  }
})

test('indexes Rust-only folders without TypeScript and documents the behavior', () => {
  const root = fixture({
    'project/src/a.rs': '/// A.\nfn a() {}\n',
    'project/src/b.rs': '/// B.\nfn b() {}\n',
  })
  const help = run(root, ['--help'], environment())
  assert.equal(help.status, 0)
  assert.match(help.stdout, /Rust files use the bundled dependency-free/u)
  assert.match(help.stdout, /Python-only and Rust-only/u)
  assert.match(help.stdout, /Python and Rust files are not rewritten/u)

  const script = copySkill(root)
  const result = run(path.join(root, 'project'), ['--write', 'src'], environment(), script)
  assert.equal(result.status, 0, result.stderr)
  const index = read(root, 'project/src/AGENTS.md')
  assert.match(index, /\| `a` \| 2-2 \| none \| A\. \|/u)
  assert.match(index, /\| `b` \| 2-2 \| none \| B\. \|/u)
})

test('indexes a mixed Python and Rust folder without TypeScript', () => {
  const root = fixture({
    'project/mixed/a.py': '"""A."""\n\ndef a():\n    """Returns a."""\n    return 1\n',
    'project/mixed/b.rs': '/// B.\nfn b() {}\n',
  })
  const script = copySkill(root)
  const result = run(path.join(root, 'project'), ['--write', 'mixed'], environment(), script)
  assert.equal(result.status, 0, result.stderr)
  const index = read(root, 'project/mixed/AGENTS.md')
  assert.match(index, /### `a\.py`/u)
  assert.match(index, /### `b\.rs`/u)
  assert.match(index, /\| `a` \| 3-5 \| none \| Returns a\. \|/u)
  assert.match(index, /\| `b` \| 2-2 \| none \| B\. \|/u)
})
