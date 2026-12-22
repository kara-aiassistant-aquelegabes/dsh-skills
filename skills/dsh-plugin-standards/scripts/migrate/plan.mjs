/**
 * Planning, rewrite and tracked-file helpers for migrate-layout.
 *
 * Builds the migration plan from tracked files or the tree walk, rewrites
 * relative import specifiers and package script commands, and scans the
 * old-layout checklist. migrate-layout.mjs owns the CLI, formatting and apply.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '../scaffold/package.mjs';
import { UsageError } from '../scaffold/write.mjs';

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist']);
const SOURCE_EXT = /\.(?:[cm]?js|jsx|tsx?)$/u;
const TEXT_EXT = /\.(?:[cm]?js|jsx|tsx?)$/u;
const SPECIFIER = /(\bimport\s*(?:[^'";]*?\bfrom\s*)?|\bexport\s+[^'";]*?\bfrom\s*|\bimport\s*\(\s*)(['"])(\.\.?\/[^'"]+)\2/gu;

/** Convert a source filename to its TypeScript name, keeping data files. */
function tsName(name) {
  if (name.endsWith('.d.ts')) return name;
  if (/\.jsx$/u.test(name)) return `${name.slice(0, -4)}.tsx`;
  if (/\.[cm]?js$/u.test(name)) return name.replace(/\.[cm]?js$/u, '.ts');
  return name;
}

/** List plugin-relative POSIX file paths, skipping generated and VCS trees. */
export function walkFiles(pluginDir) {
  const out = [];
  const walk = (absolute, relative) => {
    for (const entry of readdirSync(absolute).sort()) {
      if (IGNORED_DIRS.has(entry)) continue;
      const child = relative === '' ? entry : `${relative}/${entry}`;
      const full = path.join(absolute, entry);
      if (statSync(full).isDirectory()) walk(full, child);
      else out.push(child);
    }
  };
  walk(pluginDir, '');
  return out.sort();
}

function kindOf(relative) { // host, client, test, script or other
  if (relative.startsWith('src/client/')) return 'client';
  if (relative.startsWith('src/')) return 'host';
  if (relative.startsWith('test/')) return 'test';
  if (relative.startsWith('scripts/')) return 'script';
  return 'other';
}

function swapExtension(relative, extension) { // convert or append an extension
  const slash = relative.lastIndexOf('/');
  const dot = relative.lastIndexOf('.');
  return dot > slash ? `${relative.slice(0, dot)}.${extension}` : `${relative}.${extension}`;
}

function relativeSpecifier(fromDir, target) { // POSIX specifier between plugin dirs
  const relative = path.posix.relative(fromDir === '.' ? '' : fromDir, target);
  const out = relative === '' ? '.' : relative;
  return out.startsWith('.') ? out : `./${out}`;
}

function stripExtension(relative) { // drop the extension, when there is one
  const slash = relative.lastIndexOf('/');
  const dot = relative.lastIndexOf('.');
  return dot > slash ? relative.slice(0, dot) : relative;
}

function specifierStyle(out, clean, kind, destKind, destination) { // extension style by importer/target kind
  const original = clean.match(/\.([A-Za-z]+)$/u)?.[1];
  if (kind === 'client' || destKind === 'client') {
    if (original === undefined) return stripExtension(out);
    return swapExtension(out, original === 'mjs' || original === 'cjs' ? 'js' : original);
  }
  // Moved scripts are run through Node 24 type stripping, which maps neither
  // .js back to .ts nor extensionless imports; the move map already carries
  // the .ts destination in `out`.
  if (kind === 'script' || destKind === 'script') return out;
  if (destKind === 'host') {
    return out.endsWith('.json') || out.endsWith('.d.ts') ? out : swapExtension(out, 'js');
  }
  if (destKind === 'test') {
    if (original === undefined) return stripExtension(out);
    if (original === 'jsx') return swapExtension(out, 'tsx');
    return swapExtension(out, original === 'js' || original === 'mjs' || original === 'cjs' ? 'ts' : original);
  }
  if (destination.startsWith('dist/') && (original === 'mjs' || original === 'cjs')) return swapExtension(out, 'js');
  return out;
}

/**
 * New specifier for one relative import, or the original when its target is
 * not part of the move. Host targets gain .js (NodeNext), lib targets land
 * in dist/*.js, test targets gain .ts, client targets keep house style.
 */
function newSpecifier(specifier, oldRelative, newRelative, context) {
  const clean = specifier.split(/[?#]/u)[0];
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(oldRelative), clean));
  const candidates = [base, `${base}.js`, `${base}.mjs`, `${base}.ts`, `${base}.tsx`, `${base}.jsx`, `${base}.json`,
    `${base}/index.js`, `${base}/index.mjs`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.jsx`];
  const candidate = candidates.find((entry) => context.files.has(entry));
  const kind = kindOf(newRelative);
  if (candidate === undefined) {
    // Partly migrated tree: a test or script still naming lib/ has no
    // move-map entry left, but the dist target is known textually.
    if (kind === 'test' || kind === 'script') {
      const match = clean.match(/^((?:\.\.\/)+)lib\/(.+)$/u) ?? clean.match(/^(\.\/)lib\/(.+)$/u);
      if (match) return `${match[1]}dist/${swapExtension(match[2], 'js')}`;
    }
    return specifier;
  }
  // lib/ lands in dist/ only for importers outside the moved sources.
  if (candidate.startsWith('lib/') && !newRelative.startsWith('src/')) {
    return relativeSpecifier(path.posix.dirname(newRelative), `dist/${swapExtension(candidate.slice(4), 'js')}`);
  }
  const destination = context.moves.get(candidate) ?? candidate;
  const destKind = kindOf(destination);
  let target = destination;
  if (candidate !== base && (kind === 'client' || (kind === 'test' && destKind === 'client'))) {
    target = path.posix.dirname(destination);
  }
  const out = relativeSpecifier(path.posix.dirname(newRelative), target);
  return specifierStyle(out, clean, kind, destKind, destination);
}

/**
 * Rewrite relative specifiers in import, export-from and dynamic import
 * positions only; everything else stays byte-identical.
 * @returns {{text: string, changes: Array<{from: string, to: string}>}}
 */
export function rewriteContent(text, oldRelative, newRelative, context) {
  const changes = [];
  const rewritten = text.replace(new RegExp(SPECIFIER.source, 'gu'), (whole, prefix, quote, specifier) => {
    const next = newSpecifier(specifier, oldRelative, newRelative, context);
    if (next === specifier) return whole;
    changes.push({ from: specifier, to: next });
    return `${prefix}${quote}${next}${quote}`;
  });
  return { text: rewritten, changes };
}

/**
 * Scan sources, scripts and tests for old-layout references automation
 * cannot safely rewrite. Import specifiers are stripped first: those are
 * rewritten mechanically. package.json is excluded (the scaffold prunes it).
 * Textual references to scripts/*.mjs or scripts/*.js are reported too,
 * except the scaffold-owned scripts/build-client.mjs.
 *
 * @param {string} pluginDir - plugin root directory.
 * @param {string[]} [files] - plugin-relative files to scan.
 * @returns {Array<{file: string, line: number, text: string}>}
 */
export function scanChecklist(pluginDir, files = walkFiles(pluginDir)) {
  const items = [];
  const stale = /(?:^|[^A-Za-z0-9_-])lib(?:\/|['"`])|(?:^|[^A-Za-z0-9_/-])client\.js|client\/src\//u;
  const scriptStale = /(?:^|[^A-Za-z0-9_./-])(?:\.\/)?scripts\/(?!build-client\.mjs)[A-Za-z0-9][A-Za-z0-9._/-]*\.(?:mjs|js)(?![A-Za-z0-9_.-])/u;
  for (const relative of files) {
    if (relative === 'package.json' || !TEXT_EXT.test(relative)) continue;
    const target = path.join(pluginDir, relative);
    if (!existsSync(target)) continue;
    const lines = readFileSync(target, 'utf8').split('\n');
    lines.forEach((line, index) => {
      const stripped = line.replace(new RegExp(SPECIFIER.source, 'gu'), '');
      if (stale.test(stripped) || scriptStale.test(stripped)) {
        items.push({ file: relative, line: index + 1, text: line.trim().slice(0, 160) });
      }
    });
  }
  return items;
}

/**
 * Whether a plugin-relative path lives in a tree the migration never reads.
 * @param {string} relative - plugin-relative POSIX path.
 * @returns {boolean}
 */
function isIgnoredPath(relative) {
  return relative.split('/').some((part) => IGNORED_DIRS.has(part));
}

/** Run git in the plugin directory. */
export function git(pluginDir, args) {
  return spawnSync('git', ['-C', pluginDir, ...args], { encoding: 'utf8' });
}

/** Split NUL-separated git output into plugin-relative POSIX paths, or null on failure. */
function gitPaths(pluginDir, args) {
  const result = git(pluginDir, args);
  if (result.status !== 0) return null;
  return (result.stdout ?? '')
    .split('\0')
    .filter((entry) => entry !== '')
    .map((entry) => entry.replaceAll('\\', '/'));
}

/**
 * Tracked and untracked plugin-relative files from git, or null outside a worktree.
 * @param {string} pluginDir - plugin root directory.
 * @returns {{files: string[], untracked: string[]}|null}
 */
export function migrationFileLists(pluginDir) {
  const inside = git(pluginDir, ['rev-parse', '--is-inside-work-tree']);
  if (inside.status !== 0 || (inside.stdout ?? '').trim() !== 'true') return null;
  const tracked = gitPaths(pluginDir, ['ls-files', '-z']);
  const others = gitPaths(pluginDir, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (tracked === null || others === null) return null;
  return {
    files: tracked
      .filter((relative) => !isIgnoredPath(relative) && existsSync(path.join(pluginDir, relative)))
      .sort(),
    untracked: others.filter((relative) => !isIgnoredPath(relative)).sort(),
  };
}

/** Tracked modifications, deletions and staged changes under the plugin directory. */
export function trackedDirtyFiles(pluginDir) {
  const changed = new Set();
  for (const args of [
    ['diff', '--name-only', '-z', '--relative', '--', '.'],
    ['diff', '--cached', '--name-only', '-z', '--relative', '--', '.'],
  ]) {
    const paths = gitPaths(pluginDir, args);
    if (paths === null) throw new UsageError(`cannot read git status in ${pluginDir}`);
    for (const relative of paths) changed.add(relative);
  }
  return [...changed].sort();
}

/** Whether a tracked script is converted to .ts by --include-scripts. */
function isConvertibleScript(relative) {
  return relative.startsWith('scripts/')
    && relative !== 'scripts/build-client.mjs'
    && /\.(?:mjs|js)$/u.test(relative)
    && !relative.endsWith('.d.ts');
}

/** Whether an untracked file sits in a path the migration owns or rewrites. */
export function untrackedBlocksMigration(relative, options) {
  const hostOnly = options.hostOnly === true;
  if (relative.startsWith('lib/')) return true;
  if (!hostOnly && (relative.startsWith('client/') || relative === 'client.js')) return true;
  if (relative.startsWith('test/') && /\.(?:[cm]?js|jsx)$/u.test(relative) && !relative.endsWith('.d.ts')) return true;
  if (options.includeScripts === true && isConvertibleScript(relative)) return true;
  return false;
}

/** Escape a literal string for RegExp construction. */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** Rewrite every command occurrence of a converted script path, keeping ./ and arguments. */
function rewriteScriptCommand(value, scriptMoves) {
  let text = value;
  for (const move of scriptMoves) {
    const pattern = new RegExp(`(^|[^A-Za-z0-9_./-])(\\.\\/)?${escapeRegExp(move.from)}(?![A-Za-z0-9_.-])`, 'gu');
    text = text.replace(pattern, (_whole, prefix, dotSlash) => `${prefix}${dotSlash ?? ''}${move.to}`);
  }
  return text;
}

/** Package.json script commands that reference converted scripts. */
function packageScriptRewrites(pluginDir, moves) {
  const scriptMoves = moves.filter((move) => move.from.startsWith('scripts/') && move.from !== move.to);
  if (scriptMoves.length === 0) return [];
  const packagePath = path.join(pluginDir, 'package.json');
  if (!existsSync(packagePath)) return [];
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  } catch {
    return [];
  }
  if (!isRecord(pkg) || !isRecord(pkg.scripts)) return [];
  const rewrites = [];
  for (const [key, value] of Object.entries(pkg.scripts)) {
    if (typeof value !== 'string') continue;
    const next = rewriteScriptCommand(value, scriptMoves);
    if (next !== value) rewrites.push({ key, from: value, to: next });
  }
  return rewrites;
}

/** Apply planned package.json script rewrites in place before the scaffold merge. */
export function applyPackageScriptRewrites(pluginDir, rewrites) {
  if (rewrites.length === 0) return 0;
  const packagePath = path.join(pluginDir, 'package.json');
  if (!existsSync(packagePath)) return 0;
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
  } catch (error) {
    throw new UsageError(`cannot read ${packagePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(pkg) || !isRecord(pkg.scripts)) return 0;
  let count = 0;
  for (const rewrite of rewrites) {
    if (pkg.scripts[rewrite.key] !== rewrite.from) continue;
    pkg.scripts[rewrite.key] = rewrite.to;
    count += 1;
  }
  if (count > 0) writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  return count;
}

/**
 * Build the migration plan for one plugin directory without touching it.
 * @param {string} pluginDir - absolute plugin directory.
 * @param {{hostOnly?: boolean, noCommittedDist?: boolean, includeScripts?: boolean}} [options]
 */
export function buildPlan(pluginDir, options = {}) {
  if (!statSync(pluginDir).isDirectory()) throw new UsageError(`plugin path is not a directory: ${pluginDir}`);
  const hostOnly = options.hostOnly === true;
  const noCommittedDist = options.noCommittedDist === true;
  const includeScripts = options.includeScripts === true;
  if (hostOnly) {
    const clientPaths = ['client/src', 'client.js'].filter((relative) => existsSync(path.join(pluginDir, relative)));
    if (clientPaths.length > 0) {
      throw new UsageError(`host-only migration does not accept a client tree (found ${clientPaths.join(', ')}); remove it or drop --host-only`);
    }
  }
  const tracked = migrationFileLists(pluginDir);
  const isGit = tracked !== null;
  const files = isGit ? tracked.files : walkFiles(pluginDir);
  const untracked = isGit ? tracked.untracked : [];
  const moves = [];
  for (const relative of files) {
    if (relative.startsWith('lib/')) moves.push({ from: relative, to: `src/${tsName(relative.slice(4))}` });
    else if (!hostOnly && relative.startsWith('client/src/')) {
      const rest = relative.slice('client/src/'.length);
      moves.push({ from: relative, to: /^index\.[cm]?[jt]sx?$/u.test(rest) ? 'src/client/entry.ts' : `src/client/${tsName(rest)}` });
    } else if (relative.startsWith('test/') && /\.(?:[cm]?js|jsx)$/u.test(relative) && !relative.endsWith('.d.ts')) {
      moves.push({ from: relative, to: tsName(relative) });
    } else if (includeScripts && isConvertibleScript(relative)) {
      moves.push({ from: relative, to: tsName(relative) });
    }
  }
  const removals = !hostOnly && files.includes('client.js') ? ['client.js'] : [];
  const hasOldLayout = moves.some((move) => !move.from.startsWith('test/')) || removals.length > 0
    || files.some((relative) => /^test\/.*\.test\.[cm]?js$/u.test(relative));
  if (!hasOldLayout && !existsSync(path.join(pluginDir, 'src'))) {
    throw new UsageError(`no recognizable JavaScript layout and no src/ in ${pluginDir}: nothing to migrate`);
  }
  const untrackedSet = new Set(untracked);
  for (const move of moves) {
    if (move.from !== move.to && existsSync(path.join(pluginDir, move.to)) && !untrackedSet.has(move.to)) {
      throw new UsageError(`move target already exists: ${move.to} (from ${move.from})`);
    }
  }
  const moveMap = new Map(moves.map((move) => [move.from, move.to]));
  const context = { files: new Set(files), moves: moveMap };
  const rewrites = [];
  for (const relative of files) {
    if (!SOURCE_EXT.test(relative) || removals.includes(relative)) continue;
    // Tracked scripts outside the migrated tree are never rewritten by
    // default; --include-scripts puts them in the move map, and the
    // scaffold-owned build script is never touched.
    if (relative.startsWith('scripts/') && !moveMap.has(relative)) continue;
    const destination = moveMap.get(relative) ?? relative;
    const result = rewriteContent(readFileSync(path.join(pluginDir, relative), 'utf8'), relative, destination, context);
    if (result.changes.length > 0) rewrites.push({ file: relative, to: destination, changes: result.changes, text: result.text });
  }
  const scripts = includeScripts ? [] : files.filter((relative) => isConvertibleScript(relative));
  const packageRewrites = packageScriptRewrites(pluginDir, moves);
  const trackedDist = noCommittedDist && isGit && (gitPaths(pluginDir, ['ls-files', '-z', '--', 'dist']) ?? []).length > 0;
  return {
    pluginDir,
    files,
    moves,
    removals,
    rewrites,
    packageRewrites,
    scripts,
    untracked,
    isGit,
    hostOnly,
    noCommittedDist,
    trackedDist,
    includeScripts,
    checklist: scanChecklist(pluginDir, files),
  };
}
