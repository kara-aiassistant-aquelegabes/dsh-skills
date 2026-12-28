import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { checkRepository } from '../scripts/check-skills.mjs';

const roots = [];

function write(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'dsh-skills-'));
  roots.push(root);
  write(root, 'CONTRIBUTING.md', '# Contributing\n');
  write(
    root,
    'AGENTS.md',
    [
      '# Index',
      '',
      '- skills/demo/SKILL.md',
      '- skills/demo/references/guide.md',
      '- skills/demo/assets/helper.js',
      '- scripts/shared.mjs',
      '',
    ].join('\n'),
  );
  write(root, 'README.md', 'See [demo](skills/demo/SKILL.md).\n');
  write(root, 'scripts/shared.mjs', 'export {};\n');
  write(
    root,
    'skills/demo/SKILL.md',
    [
      '---',
      'name: demo',
      'description: Use when testing the validator.',
      '---',
      '',
      '# Demo',
      '',
      'Read [the guide](references/guide.md).',
      '',
      '## When this skill fails',
      '',
      'Record the lesson.',
      '',
    ].join('\n'),
  );
  write(root, 'skills/demo/references/guide.md', 'Uses assets/helper.js.\n');
  write(root, 'skills/demo/assets/helper.js', 'export const helper = 1;\n');
  write(root, '.github/ISSUE_TEMPLATE/skill-feedback.yml', 'options:\n  - demo\n');
  return root;
}

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

test('accepts a valid repository', () => {
  assert.deepEqual(checkRepository(fixture()), []);
});

test('rejects a skill without the failure section', () => {
  const root = fixture();
  const file = path.join(root, 'skills/demo/SKILL.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('## When this skill fails', '## Notes'));
  assert.match(checkRepository(root).join('\n'), /When this skill fails/);
});

test('rejects a tool file that no skill markdown references', () => {
  const root = fixture();
  write(root, 'skills/demo/assets/orphan.js', 'export {};\n');
  const problems = checkRepository(root).join('\n');
  assert.match(problems, /orphan\.js is not referenced/);
  assert.match(problems, /orphan\.js is not indexed/);
});

test('rejects a missing index entry in AGENTS.md', () => {
  const root = fixture();
  const file = path.join(root, 'AGENTS.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('- skills/demo/assets/helper.js\n', ''));
  assert.match(checkRepository(root).join('\n'), /helper\.js is not indexed/);
});

test('rejects a broken relative link', () => {
  const root = fixture();
  const file = path.join(root, 'skills/demo/SKILL.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('references/guide.md', 'references/missing.md'));
  assert.match(checkRepository(root).join('\n'), /broken link/);
});

test('ignores links inside fenced blocks and inline code', () => {
  const root = fixture();
  write(
    root,
    'skills/demo/references/guide.md',
    [
      'Uses assets/helper.js.',
      '',
      'Inline `[broken](missing-inline.md)` stays text.',
      '',
      '```markdown',
      '[broken](missing-fence.md)',
      '```',
      '',
      '~~~markdown',
      '[broken](missing-tilde.md)',
      '~~~',
      '',
    ].join('\n'),
  );
  assert.deepEqual(checkRepository(root), []);
});

test('rejects a frontmatter name that differs from the directory', () => {
  const root = fixture();
  const file = path.join(root, 'skills/demo/SKILL.md');
  writeFileSync(file, readFileSync(file, 'utf8').replace('name: demo', 'name: other'));
  assert.match(checkRepository(root).join('\n'), /does not match directory/);
});

test('rejects an unquoted colon-space in a frontmatter value', () => {
  const root = fixture();
  const file = path.join(root, 'skills/demo/SKILL.md');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      'description: Use when testing the validator.',
      'description: Use when testing the validator: it rejects bad YAML.',
    ),
  );
  assert.match(checkRepository(root).join('\n'), /unquoted ": "/);
});

test('accepts a quoted colon-space in a frontmatter value', () => {
  const root = fixture();
  const file = path.join(root, 'skills/demo/SKILL.md');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace(
      'description: Use when testing the validator.',
      'description: "Use when testing: the validator."',
    ),
  );
  assert.deepEqual(checkRepository(root), []);
});
