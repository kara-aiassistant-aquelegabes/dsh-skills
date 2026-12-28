#!/usr/bin/env node
// Validate the skill repository layout and its mechanical invariants.
//
//   node scripts/check-skills.mjs
//
// Exit codes: 0 clean, 1 problems found, 2 bad usage.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const DEFAULT_ROOT = path.resolve(HERE, '..');

/** Whether this script is the process entry point, following symlinks. */
function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF);
  } catch {
    return false;
  }
}

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REQUIRED_ROOT_FILES = [
  'AGENTS.md',
  'README.md',
  'CONTRIBUTING.md',
  '.github/ISSUE_TEMPLATE/skill-feedback.yml',
];
const TOOL_DIRS = ['references', 'scripts', 'assets'];

function toPosix(relative) {
  return relative.split(path.sep).join('/');
}

function walkFiles(directory) {
  if (!existsSync(directory) || !statSync(directory).isDirectory()) return [];
  const out = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walkFiles(full));
    else if (stat.isFile()) out.push(full);
  }
  return out;
}

function readFrontmatter(file) {
  const text = readFileSync(file, 'utf8');
  if (!text.startsWith('---')) return { ok: false, reason: 'missing frontmatter start' };
  const end = text.indexOf('\n---', 3);
  if (end === -1) return { ok: false, reason: 'frontmatter is not closed' };
  const fields = new Map();
  for (const line of text.slice(3, end).replace(/^\n/, '').split('\n')) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const match = line.match(/^([A-Za-z0-9_.-]+):\s*(.*)$/);
    if (!match) continue;
    const raw = match[2].trim();
    const quoted = (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"));
    if (!quoted && /:(\s|$)/.test(raw)) {
      return {
        ok: false,
        reason: `frontmatter value for "${match[1]}" contains an unquoted ": "; quote the value or remove the colon`,
      };
    }
    fields.set(match[1], quoted ? raw.slice(1, -1) : raw);
  }
  return { ok: true, fields, body: text.slice(end + 4) };
}

function stripCode(text) {
  const lines = [];
  let fence = null;
  for (const line of text.split('\n')) {
    const opening = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence === null) {
      if (opening !== null) {
        fence = opening[1];
        continue;
      }
      lines.push(line.replace(/`+[^`]*`+/g, ''));
      continue;
    }
    const closing = line.match(/^\s*([`~]{3,})\s*$/);
    if (closing !== null && closing[1][0] === fence[0] && closing[1].length >= fence.length) {
      fence = null;
    }
  }
  return lines.join('\n');
}

function markdownLinks(text) {
  const links = [];
  const pattern = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const visible = stripCode(text);
  let match;
  while ((match = pattern.exec(visible)) !== null) {
    let target = match[1].trim();
    if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
    links.push(target);
  }
  return links;
}

function isExternalLink(target) {
  return target.startsWith('#') || target.startsWith('/') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(target);
}

export function checkRepository(root) {
  const problems = [];
  const add = (message) => problems.push(message);
  const text = (relative) => {
    try {
      return readFileSync(path.join(root, relative), 'utf8');
    } catch {
      return undefined;
    }
  };

  for (const file of REQUIRED_ROOT_FILES) {
    if (!existsSync(path.join(root, file))) add(`missing root file ${file}`);
  }
  const agents = text('AGENTS.md') ?? '';
  const readme = text('README.md') ?? '';
  const issueTemplate = text('.github/ISSUE_TEMPLATE/skill-feedback.yml') ?? '';

  for (const relative of ['AGENTS.md', 'README.md']) {
    const body = text(relative);
    if (body === undefined) continue;
    for (const link of markdownLinks(body)) {
      if (isExternalLink(link)) continue;
      const cleaned = decodeURIComponent(link.split('#')[0].split('?')[0]);
      if (cleaned === '') continue;
      if (!existsSync(path.resolve(root, cleaned))) add(`${relative}: broken link ${link}`);
    }
  }

  const sharedScripts = walkFiles(path.join(root, 'scripts'));
  for (const file of sharedScripts) {
    const relative = toPosix(path.relative(root, file));
    if (!agents.includes(relative)) add(`AGENTS.md: shared tool ${relative} is not indexed`);
  }

  const skillsDir = path.join(root, 'skills');
  if (!existsSync(skillsDir) || !statSync(skillsDir).isDirectory()) {
    add('missing skills/ directory');
    return problems;
  }

  const skills = [];
  for (const entry of readdirSync(skillsDir).sort()) {
    const directory = path.join(skillsDir, entry);
    if (!statSync(directory).isDirectory()) continue;
    const skillFile = path.join(directory, 'SKILL.md');
    if (!existsSync(skillFile)) {
      add(`skills/${entry}: missing SKILL.md`);
      continue;
    }
    skills.push(entry);

    const frontmatter = readFrontmatter(skillFile);
    if (!frontmatter.ok) {
      add(`skills/${entry}/SKILL.md: ${frontmatter.reason}`);
    } else {
      const name = frontmatter.fields.get('name') ?? '';
      const description = frontmatter.fields.get('description') ?? '';
      if (!KEBAB.test(name)) add(`skills/${entry}/SKILL.md: name must be kebab-case`);
      if (name !== entry) add(`skills/${entry}/SKILL.md: name "${name}" does not match directory`);
      if (description === '') add(`skills/${entry}/SKILL.md: description is required`);
    }

    const markdownFiles = walkFiles(directory).filter((file) => file.endsWith('.md'));
    let skillMarkdown = '';
    for (const file of markdownFiles) {
      const body = readFileSync(file, 'utf8');
      skillMarkdown += `${body}\n`;
      const relativeFile = toPosix(path.relative(directory, file));
      if (relativeFile === 'SKILL.md' && !/^## When this skill fails\s*$/m.test(body)) {
        add(`skills/${entry}/SKILL.md: missing section "## When this skill fails"`);
      }
      for (const link of markdownLinks(body)) {
        if (isExternalLink(link)) continue;
        const cleaned = decodeURIComponent(link.split('#')[0].split('?')[0]);
        if (cleaned === '') continue;
        if (!existsSync(path.resolve(path.dirname(file), cleaned))) {
          add(`skills/${entry}/${relativeFile}: broken link ${link}`);
        }
      }
    }

    for (const toolDirectory of TOOL_DIRS) {
      for (const file of walkFiles(path.join(directory, toolDirectory))) {
        const relativeWithinSkill = toPosix(path.relative(directory, file));
        const indexed = `skills/${entry}/${relativeWithinSkill}`;
        if (!skillMarkdown.includes(relativeWithinSkill)) {
          add(`skills/${entry}: tool ${relativeWithinSkill} is not referenced by the skill markdown`);
        }
        if (!agents.includes(indexed)) add(`AGENTS.md: tool ${indexed} is not indexed`);
      }
    }

    if (!agents.includes(`skills/${entry}/SKILL.md`)) add(`AGENTS.md: skill ${entry} is not indexed`);
    if (!readme.includes(`skills/${entry}/SKILL.md`)) add(`README.md: skill ${entry} is not listed`);
    if (!issueTemplate.includes(entry)) add(`skill-feedback.yml: skill ${entry} is not listed`);
  }

  if (skills.length === 0) add('skills/: no skills found');
  return problems;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length > 0) {
    process.stderr.write('usage: node scripts/check-skills.mjs\n');
    process.exit(2);
  }
  const problems = checkRepository(DEFAULT_ROOT);
  if (problems.length > 0) {
    for (const problem of problems) process.stdout.write(`PROBLEM: ${problem}\n`);
    process.stdout.write(`\n${problems.length} problem(s) found\n`);
    process.exit(1);
  }
  process.stdout.write('ok: skills repository passes validation\n');
}

if (isMain()) {
  main();
}
