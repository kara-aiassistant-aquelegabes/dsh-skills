/**
 * Packaging and repository rules of audit-plugin: package.json files/exports
 * coverage and committed dist freshness.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { walkProjectFiles } from './files.mjs';
import { lineAt } from './text.mjs';

/** Escape a literal string for RegExp construction. */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** 1-based line of the first occurrence of a needle in raw JSON text. */
function lineOf(raw, needle) {
  const index = raw.indexOf(needle);
  return index === -1 ? 1 : lineAt(raw, index);
}

/** Collect every string target from a package.json exports value. */
function collectExportTargets(value, out = []) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectExportTargets(item, out);
  } else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value)) collectExportTargets(item, out);
  }
  return out;
}

/** Whether a path string points into dist. */
function isDistTarget(value) {
  const normalized = value.replace(/^\.\//u, '');
  return normalized === 'dist' || normalized.startsWith('dist/');
}

/**
 * Check package.json files and exports against the files on disk.
 *
 * @param {{pluginDir: string, addProblem: Function}} context
 * @returns {void}
 */
export function checkPackageFiles({ pluginDir, addProblem }) {
  const packagePath = path.join(pluginDir, 'package.json');
  if (!existsSync(packagePath)) {
    addProblem('package-files', 'package.json', 1, 'package.json not found at the plugin root');
    return;
  }
  const raw = readFileSync(packagePath, 'utf8');
  let pkg;
  try {
    pkg = JSON.parse(raw);
  } catch (error) {
    addProblem('package-files', 'package.json', 1, `invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) {
    addProblem('package-files', 'package.json', 1, 'package.json must hold a JSON object');
    return;
  }
  const filesLine = lineOf(raw, '"files"');
  if (pkg.files !== undefined && !Array.isArray(pkg.files)) {
    addProblem('package-files', 'package.json', filesLine, '"files" must be an array');
  }
  const entries = Array.isArray(pkg.files) ? pkg.files.filter((entry) => typeof entry === 'string') : [];
  const normalizedEntries = entries.map((entry) => ({
    entry,
    normalized: entry.replace(/^\.\//u, '').replace(/\/$/u, ''),
  }));
  const hasEntry = (name) => normalizedEntries.some((item) => item.normalized === name);
  const targets = collectExportTargets(pkg.exports);
  const distExists = existsSync(path.join(pluginDir, 'dist'));
  const distReferenced = [pkg.main, ...targets].some((value) => typeof value === 'string' && isDistTarget(value));
  if ((distExists || distReferenced) && !hasEntry('dist')) {
    addProblem(
      'package-files',
      'package.json',
      filesLine,
      'files must include "dist" because dist exists or main/exports reference it',
    );
  }
  if (existsSync(path.join(pluginDir, 'config.json')) && !hasEntry('config.json')) {
    addProblem('package-files', 'package.json', filesLine, 'files must include "config.json" because config.json exists');
  }
  for (const { entry, normalized } of normalizedEntries) {
    if (entry.startsWith('!')) continue;
    if (/[*?[\]{}]/u.test(entry)) continue;
    if (normalized === '') continue;
    if (!existsSync(path.join(pluginDir, normalized))) {
      addProblem('package-files', 'package.json', lineOf(raw, JSON.stringify(entry)), `files entry "${entry}" does not exist`);
    }
  }
  const projectFiles = walkProjectFiles(pluginDir);
  for (const target of targets) {
    if (typeof target !== 'string' || target === '') continue;
    const line = lineOf(raw, JSON.stringify(target));
    if (target.includes('*')) {
      const pattern = target.replace(/^\.\//u, '');
      const regex = new RegExp(`^${pattern.split('*').map(escapeRegex).join('.*')}$`, 'u');
      if (!projectFiles.some((file) => regex.test(file))) {
        addProblem('package-files', 'package.json', line, `exports target "${target}" matches no file`);
      }
      continue;
    }
    const normalized = target.replace(/^\.\//u, '');
    const root = path.resolve(pluginDir);
    const resolved = path.resolve(pluginDir, normalized);
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
      addProblem('package-files', 'package.json', line, `exports target "${target}" escapes the plugin directory`);
      continue;
    }
    if (!existsSync(resolved)) {
      addProblem('package-files', 'package.json', line, `exports target "${target}" does not exist`);
    }
  }
}

/**
 * Check that tracked dist output matches the working tree.
 *
 * @param {{pluginDir: string, addProblem: Function, addWarning: Function}} context
 * @returns {void}
 */
export function checkDistFreshness({ pluginDir, addProblem, addWarning }) {
  const distDir = path.join(pluginDir, 'dist');
  if (!existsSync(distDir)) return;
  /** Run one git command in the plugin directory. */
  function git(args) {
    return spawnSync('git', args, { cwd: pluginDir, encoding: 'utf8' });
  }
  const inside = git(['rev-parse', '--is-inside-work-tree']);
  if (inside.error || inside.status !== 0 || inside.stdout.trim() !== 'true') {
    const reason = inside.error
      ? `cannot run git: ${inside.error.message}; skipped dist freshness check`
      : 'not inside a git worktree; skipped committed dist freshness check';
    addWarning('dist-freshness', 'dist', 1, reason);
    return;
  }
  const tracked = git(['ls-files', '--', 'dist']);
  if (tracked.error || tracked.status !== 0) {
    addWarning('dist-freshness', 'dist', 1, 'git ls-files -- dist failed; skipped committed dist freshness check');
    return;
  }
  if (tracked.stdout.trim() === '') {
    addWarning('dist-freshness', 'dist', 1, 'dist is not tracked by git; skipped committed dist freshness check');
    return;
  }
  const diff = git(['diff', '--exit-code', '--', 'dist']);
  if (diff.error) {
    addWarning('dist-freshness', 'dist', 1, `cannot run git diff: ${diff.error.message}; skipped dist freshness check`);
    return;
  }
  if (diff.status === 0) return;
  if (diff.status !== 1) {
    const detail = (diff.stderr ?? '').trim().split('\n')[0];
    addWarning(
      'dist-freshness',
      'dist',
      1,
      `git diff --exit-code -- dist failed with exit code ${diff.status}${detail ? `: ${detail}` : ''}`,
    );
    return;
  }
  const names = git(['diff', '--name-only', '--relative', '--', 'dist']);
  const dirty = (names.stdout ?? '')
    .split('\n')
    .map((line) => line.trim().replaceAll('\\', '/'))
    .filter(Boolean);
  const message = 'committed dist differs from the working tree; run the build and commit dist (CI runs build and tests before audit)';
  if (dirty.length === 0) {
    addProblem('dist-freshness', 'dist', 1, message);
    return;
  }
  for (const file of dirty) addProblem('dist-freshness', file, 1, message);
}
