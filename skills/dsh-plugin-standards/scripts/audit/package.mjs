/**
 * Packaging and repository rules of audit-plugin: package.json files/exports
 * coverage, lockfile hygiene and committed dist freshness.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDistIgnored, packageUsesPrepare } from '../scaffold/templates.mjs';
import { walkProjectFiles } from './files.mjs';
import { lineAt } from './text.mjs';

export { isDistIgnored, packageUsesPrepare };

/** Escape a literal string for RegExp construction. */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** 1-based line of the first occurrence of a needle in raw JSON text. */
function lineOf(raw, needle) {
  const index = raw.indexOf(needle);
  return index === -1 ? 1 : lineAt(raw, index);
}

/** 1-based line of a needle at or after an offset, falling back to lineOf. */
function lineOfFrom(raw, needle, start = 0) {
  const index = raw.indexOf(needle, Math.max(0, start));
  return index === -1 ? lineOf(raw, needle) : lineAt(raw, index);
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
 * Whether package.json points at dist through main, types, exports or files.
 *
 * @param {unknown} pkg - parsed package.json object.
 * @returns {boolean}
 */
export function packageReferencesDist(pkg) {
  if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) return false;
  if ([pkg.main, pkg.types].some((value) => typeof value === 'string' && isDistTarget(value))) return true;
  if (collectExportTargets(pkg.exports).some((value) => typeof value === 'string' && isDistTarget(value))) {
    return true;
  }
  if (!Array.isArray(pkg.files)) return false;
  return pkg.files.some((entry) => {
    if (typeof entry !== 'string' || entry.startsWith('!')) return false;
    const normalized = entry.replace(/^\.\//u, '');
    return normalized === 'dist' || normalized.startsWith('dist/');
  });
}

/**
 * Whether a plugin builds dist through prepare and ignores dist in git.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {unknown} [pkg] - parsed package.json; read from disk when absent.
 * @returns {boolean}
 */
export function isPrepareMode(pluginDir, pkg) {
  let manifest = pkg;
  if (manifest === undefined) {
    try {
      manifest = JSON.parse(readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));
    } catch {
      return false;
    }
  }
  if (!packageUsesPrepare(manifest)) return false;
  try {
    return isDistIgnored(readFileSync(path.join(pluginDir, '.gitignore'), 'utf8'));
  } catch {
    return false;
  }
}

/**
 * Check package.json files and exports against the files on disk.
 *
 * @param {{pluginDir: string, addProblem: Function, prepareMode?: boolean}} context
 * @returns {void}
 */
export function checkPackageFiles({ pluginDir, addProblem, prepareMode = false }) {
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
    if (prepareMode && (normalized === 'dist' || normalized.startsWith('dist/'))) continue;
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
      if (prepareMode && (pattern === 'dist' || pattern.startsWith('dist/'))) continue;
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
    if (prepareMode && isDistTarget(target)) continue;
    if (!existsSync(resolved)) {
      addProblem('package-files', 'package.json', line, `exports target "${target}" does not exist`);
    }
  }
}

/**
 * Check package-lock.json for local links and parent-relative resolved paths.
 *
 * @param {{pluginDir: string, addProblem: Function}} context
 * @returns {void}
 */
export function checkLockfile({ pluginDir, addProblem }) {
  const lockPath = path.join(pluginDir, 'package-lock.json');
  if (!existsSync(lockPath)) return;
  const raw = readFileSync(lockPath, 'utf8');
  const advice =
    'regenerate the lockfile from a clean node_modules tree ' +
    '(move node_modules aside, delete package-lock.json, run npm install, then commit the lockfile)';
  let lock;
  try {
    lock = JSON.parse(raw);
  } catch (error) {
    addProblem(
      'lockfile-links',
      'package-lock.json',
      1,
      `invalid JSON: ${error instanceof Error ? error.message : String(error)}; ${advice}`,
    );
    return;
  }
  if (lock === null || typeof lock !== 'object' || Array.isArray(lock)) {
    addProblem('lockfile-links', 'package-lock.json', 1, `package-lock.json must hold a JSON object; ${advice}`);
    return;
  }
  /** Walk entries under packages/dependencies trees and their nested children. */
  function walk(node, label) {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, label);
      return;
    }
    const labelNeedle = label === undefined ? '' : JSON.stringify(label);
    const labelIndex = labelNeedle === '' ? -1 : raw.indexOf(labelNeedle);
    const name = label === undefined ? 'a package entry' : `"${label}"`;
    if (node.link === true) {
      const line = lineOfFrom(raw, labelNeedle || '"link"', labelIndex >= 0 ? labelIndex : 0);
      addProblem('lockfile-links', 'package-lock.json', line, `local link entry for ${name}; ${advice}`);
    }
    if (typeof node.resolved === 'string' && node.resolved.split(/[\\/]/u).includes('..')) {
      const line = lineOfFrom(raw, JSON.stringify(node.resolved), labelIndex >= 0 ? labelIndex : 0);
      addProblem(
        'lockfile-links',
        'package-lock.json',
        line,
        `resolved path ${JSON.stringify(node.resolved)} for ${name} is relative to the parent directory; ${advice}`,
      );
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === 'resolved' || key === 'link') continue;
      if (key === 'packages' || key === 'dependencies') {
        if (child === null || typeof child !== 'object' || Array.isArray(child)) continue;
        for (const [entryKey, entryNode] of Object.entries(child)) walk(entryNode, entryKey);
        continue;
      }
      if (child !== null && typeof child === 'object') walk(child, label);
    }
  }
  walk(lock, undefined);
}

/**
 * Check that dist output is tracked by git and matches the working tree.
 *
 * @param {{pluginDir: string, addProblem: Function, addWarning: Function, prepareMode?: boolean}} context
 * @returns {{status: 'verified'|'dirty'|'skipped'|'absent', message?: string}}
 */
export function checkDistFreshness({ pluginDir, addProblem, addWarning, prepareMode = false }) {
  if (prepareMode) {
    const message = 'dist is generated by prepare; skipped committed dist freshness check';
    const tracked = spawnSync('git', ['ls-files', '--', 'dist'], { cwd: pluginDir, encoding: 'utf8' });
    if (!tracked.error && tracked.status === 0 && (tracked.stdout ?? '').trim() !== '') {
      addWarning(
        'dist-freshness',
        'dist',
        1,
        'dist is tracked by git in prepare mode; run "git rm -r --cached dist" and commit the .gitignore change',
      );
    }
    return { status: 'skipped', message };
  }
  const distDir = path.join(pluginDir, 'dist');
  if (!existsSync(distDir)) return { status: 'absent' };
  /** Run one git command in the plugin directory. */
  function git(args) {
    return spawnSync('git', args, { cwd: pluginDir, encoding: 'utf8' });
  }
  /** Skip the check with a warning and a skipped status. */
  function skip(message) {
    addWarning('dist-freshness', 'dist', 1, message);
    return { status: 'skipped', message };
  }
  const inside = git(['rev-parse', '--is-inside-work-tree']);
  if (inside.error || inside.status !== 0 || inside.stdout.trim() !== 'true') {
    const reason = inside.error
      ? `cannot run git: ${inside.error.message}; skipped dist freshness check`
      : 'not inside a git worktree; skipped committed dist freshness check';
    return skip(reason);
  }
  const packagePath = path.join(pluginDir, 'package.json');
  let pkg;
  if (existsSync(packagePath)) {
    try {
      pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
    } catch {
      pkg = undefined;
    }
  }
  const referencesDist = packageReferencesDist(pkg);
  const tracked = git(['ls-files', '--', 'dist']);
  if (tracked.error || tracked.status !== 0) {
    return skip('git ls-files -- dist failed; skipped committed dist freshness check');
  }
  const untrackedMessage = 'dist file is not tracked by git; commit the build output';
  const dirtyMessage =
    'committed dist differs from the working tree; run the build and commit dist (CI runs build and tests before audit)';
  if (tracked.stdout.trim() === '') {
    if (!referencesDist) {
      return skip('dist is not tracked by git; skipped committed dist freshness check');
    }
    const others = git(['ls-files', '--others', '--', 'dist']);
    if (others.error || others.status !== 0) {
      return skip('git ls-files --others -- dist failed; skipped committed dist freshness check');
    }
    const files = (others.stdout ?? '')
      .split('\n')
      .map((line) => line.trim().replaceAll('\\', '/'))
      .filter(Boolean);
    if (files.length === 0) {
      addProblem('dist-freshness', 'dist', 1, 'dist directory is not tracked by git; commit the build output');
    } else {
      for (const file of files) addProblem('dist-freshness', file, 1, untrackedMessage);
    }
    return { status: 'dirty', message: 'dist is not tracked by git' };
  }
  const status = git(['status', '--porcelain', '--untracked-files=all', '--', 'dist']);
  if (status.error || status.status !== 0) {
    const detail = (status.stderr ?? '').trim().split('\n')[0];
    return skip(
      `git status --porcelain -- dist failed${detail ? `: ${detail}` : ''}; skipped dist freshness check`,
    );
  }
  const prefixResult = git(['rev-parse', '--show-prefix']);
  const prefix = prefixResult.error || prefixResult.status !== 0 ? '' : prefixResult.stdout.trim();
  /** Normalize a git-reported path to be relative to the plugin root. */
  function pluginRelative(rawPath) {
    let file = rawPath.trim().replaceAll('\\', '/');
    if (file.startsWith('"') && file.endsWith('"')) file = file.slice(1, -1);
    if (prefix !== '' && file.startsWith(prefix)) file = file.slice(prefix.length);
    return file;
  }
  const untracked = new Set();
  const dirty = new Set();
  for (const line of (status.stdout ?? '').split('\n')) {
    if (line.trim() === '') continue;
    const code = line.slice(0, 2);
    let rawFile = line.slice(3);
    if (rawFile.includes(' -> ')) rawFile = rawFile.split(' -> ').pop() ?? rawFile;
    const file = pluginRelative(rawFile);
    if (file === '') continue;
    if (code === '??') untracked.add(file);
    else dirty.add(file);
  }
  const others = git(['ls-files', '--others', '--', 'dist']);
  if (!others.error && others.status === 0) {
    for (const line of (others.stdout ?? '').split('\n')) {
      const file = line.trim().replaceAll('\\', '/');
      if (file !== '') untracked.add(file);
    }
  }
  for (const file of untracked) addProblem('dist-freshness', file, 1, untrackedMessage);
  for (const file of dirty) addProblem('dist-freshness', file, 1, dirtyMessage);
  if (untracked.size === 0 && dirty.size === 0) return { status: 'verified' };
  return { status: 'dirty', message: 'dist has untracked files or uncommitted changes' };
}
