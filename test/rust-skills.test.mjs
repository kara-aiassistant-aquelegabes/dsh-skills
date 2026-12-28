import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'skills/rust-skills');
const RULES = path.join(SKILL, 'rules');

function sha256(relative) {
  return createHash('sha256').update(readFileSync(path.join(SKILL, relative))).digest('hex');
}

function ruleNames() {
  return readdirSync(RULES)
    .filter((name) => name.endsWith('.md'))
    .sort();
}

test('UPSTREAM.sha256 matches rules, reference and LICENSE', () => {
  const lines = readFileSync(path.join(SKILL, 'UPSTREAM.sha256'), 'utf8').trim().split('\n');
  const entries = new Map();
  for (const line of lines) {
    const match = line.match(/^([0-9a-f]{64})  (.+)$/);
    assert.ok(match, `malformed manifest line: ${line}`);
    entries.set(match[2], match[1]);
  }

  const expected = new Set(ruleNames().map((name) => `rules/${name}`));
  expected.add('references/pragmatic-rust-guidelines.md');
  expected.add('LICENSE');
  assert.deepEqual([...entries.keys()].sort(), [...expected].sort());
  assert.equal(entries.size, 270);

  for (const [relative, digest] of entries) {
    assert.equal(sha256(relative), digest, relative);
  }
});

test('rules keep the upstream structure and SKILL.md lists every rule', () => {
  const names = ruleNames();
  assert.equal(names.length, 268);

  const skill = readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8');
  const linked = new Set([...skill.matchAll(/\]\(rules\/([a-z0-9-]+)\.md\)/g)].map((match) => match[1]));
  assert.deepEqual([...linked].sort(), names.map((name) => name.slice(0, -3)).sort());

  for (const name of names) {
    const text = readFileSync(path.join(RULES, name), 'utf8');
    const lines = text.split('\n');
    const stem = name.slice(0, -3);
    assert.equal(lines[0].trim(), `# ${stem}`, name);
    assert.ok(lines.slice(0, 6).some((line) => line.startsWith('> ')), `${name}: missing summary`);
    assert.ok(text.includes('## Why It Matters'), `${name}: missing Why It Matters`);
    assert.ok(text.includes('## See Also'), `${name}: missing See Also`);
  }
});

test('SKILL.md carries the house sections and no network fallback', () => {
  const skill = readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8');
  assert.match(skill, /^name: rust-skills$/m);
  assert.match(skill, /^## When this skill fails$/m);
  assert.match(skill, /coding-standards/u);
  assert.match(
    skill,
    /\[references\/pragmatic-rust-guidelines\.md\]\(references\/pragmatic-rust-guidelines\.md\)/u,
  );
  assert.doesNotMatch(skill, /raw\.githubusercontent\.com/u);
});
