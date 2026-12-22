#!/usr/bin/env node
/**
 * Move a JavaScript plugin into the TypeScript scaffold layout: lib/ to
 * src/, client/src/ to src/client/ with index.* renamed to entry.ts, JS
 * sources to .ts, the root client.js bundle removed, relative import
 * specifiers rewritten, then init-ts-plugin --write delegated in-process
 * for the canonical files, package prune and starter client test. --write
 * needs a git repo with a clean worktree for the plugin dir when moves are
 * pending. Old-layout references automation cannot rewrite safely are
 * reported as a checklist, never edited.
 *
 * In a git worktree the plan, checklist and rewrites use tracked files only;
 * untracked files are listed separately by --dry-run and never rewritten.
 * --host-only migrates a Host-only plugin and delegates the Host-only scaffold
 * without accepting a client tree. --include-scripts converts tracked
 * scripts/*.mjs and scripts/*.js to .ts and rewrites package.json script
 * commands that name them.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, scaffoldWarningLine, writeScaffold } from './init-ts-plugin.mjs';
import { DEFAULT_ENTRY, DEFAULT_OUT, isRecord, resolvePackageId } from './scaffold/templates.mjs';

const SELF = fileURLToPath(import.meta.url);

/** Whether this script is the process entry point, following symlinks. */
function isMain() {
  if (process.argv[1] === undefined) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(SELF);
  } catch {
    return false;
  }
}

const USAGE = `Usage: node migrate-layout.mjs <plugin-dir> --dry-run|--write [options]

Move an existing JavaScript plugin into the TypeScript scaffold layout:
lib/ to src/, client/src/ to src/client/ (index.* becomes entry.ts), every
.js/.mjs source under those trees and every test file to .ts, the root
client.js bundle removed (regenerated as dist/client.js by the build),
relative import specifiers rewritten, then init-ts-plugin --write delegated
programmatically for the canonical files, package prune and starter tests.
With --host-only the client tree is rejected and the Host-only scaffold is
delegated instead. In a git worktree only tracked files are migrated;
untracked files are reported separately by --dry-run and never rewritten.

Options:
  --dry-run               Print the plan and checklist; touch nothing
  --write                 Move files with git mv and write the scaffold;
                          requires a git repo with a clean worktree for the
                          plugin directory when moves are pending
  --host-only             Host-only plugin: move lib/ and test/ only, reject
                          client/src/ and client.js; delegate the Host-only
                          scaffold (no client files, exports or pins)
  --no-committed-dist     Delegate the prepare-built scaffold (scripts.prepare,
                          .gitignore dist, workflow without the committed dist
                          check); combines with --host-only
  --include-scripts       Convert tracked scripts/*.mjs and scripts/*.js to
                          .ts and rewrite package.json script commands that
                          name them (scripts/build-client.mjs stays .mjs)
  --package <id>          Package id when package.json has no name
  --entry <path>          Client entry embedded by the scaffold (default ${DEFAULT_ENTRY})
  --out <path>            Client bundle path embedded by the scaffold (default ${DEFAULT_OUT})
  --help                  Show this message

Both modes print a checklist of items automation cannot safely rewrite,
including tracked scripts left out of the migration.
Exit codes: 0 ok, 2 usage or environment error.`;
export { UsageError };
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

/**
 * Parse the command line arguments.
 * @param {string[]} argv - arguments after the script name.
 * @returns {{pluginDir: string, dryRun: boolean, write: boolean, hostOnly: boolean, noCommittedDist: boolean, includeScripts: boolean, packageId: string, entry: string, out: string, help: boolean}}
 */
export function parseArgs(argv) {
  const options = {
    pluginDir: '',
    dryRun: false,
    write: false,
    hostOnly: false,
    noCommittedDist: false,
    includeScripts: false,
    packageId: '',
    entry: DEFAULT_ENTRY,
    out: DEFAULT_OUT,
    help: false,
  };
  const applyValue = (name, value) => {
    if (name === '--package') options.packageId = value;
    else if (name === '--entry') options.entry = value;
    else options.out = value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') { options.help = true; continue; }
    if (argument === '--dry-run') { options.dryRun = true; continue; }
    if (argument === '--write') { options.write = true; continue; }
    if (argument === '--host-only') { options.hostOnly = true; continue; }
    if (argument === '--no-committed-dist') { options.noCommittedDist = true; continue; }
    if (argument === '--include-scripts') { options.includeScripts = true; continue; }
    if (['--package', '--entry', '--out'].includes(argument)) {
      const value = argv[index + 1];
      if (value === undefined || value === '' || value.startsWith('--')) throw new UsageError(`missing value for ${argument}`);
      index += 1;
      applyValue(argument, value);
      continue;
    }
    const equals = argument.match(/^(--package|--entry|--out)=(.*)$/u);
    if (equals) {
      if (equals[2] === '') throw new UsageError(`missing value for ${equals[1]}`);
      applyValue(equals[1], equals[2]);
      continue;
    }
    if (argument.startsWith('-')) throw new UsageError(`unknown option ${argument}`);
    if (options.pluginDir !== '') throw new UsageError(`unexpected argument ${argument}`);
    options.pluginDir = argument;
  }
  if (options.help) return options;
  if (options.pluginDir === '') throw new UsageError('missing <plugin-dir>');
  if (options.dryRun && options.write) throw new UsageError('choose one of --dry-run or --write');
  if (!options.dryRun && !options.write) throw new UsageError('missing --dry-run or --write');
  options.pluginDir = path.resolve(process.cwd(), options.pluginDir);
  return options;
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
function trackedDirtyFiles(pluginDir) {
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

/** Format a path list for an error message, bounding long lists with a count. */
function formatFileList(paths, limit = 10) {
  if (paths.length <= limit) return paths.join(', ');
  return `${paths.slice(0, limit).join(', ')} (+${paths.length - limit} more)`;
}

/** Whether a tracked script is converted to .ts by --include-scripts. */
function isConvertibleScript(relative) {
  return relative.startsWith('scripts/')
    && relative !== 'scripts/build-client.mjs'
    && /\.(?:mjs|js)$/u.test(relative)
    && !relative.endsWith('.d.ts');
}

/** Whether an untracked file sits in a path the migration owns or rewrites. */
function untrackedBlocksMigration(relative, options) {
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
function applyPackageScriptRewrites(pluginDir, rewrites) {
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

function checklistLines(plan, items) { // shared by both modes
  const lines = [];
  const trackedDist = plan.noCommittedDist === true && plan.trackedDist === true;
  if (items.length > 0 || plan.scripts.length > 0 || trackedDist) {
    lines.push('checklist: review these by hand (automation does not rewrite them):');
    if (trackedDist) {
      lines.push('checklist: dist is tracked by git; run "git rm -r --cached dist" and commit the .gitignore change');
    }
    for (const script of plan.scripts) {
      lines.push(`checklist: ${script}: tracked script outside the migrated tree; port it by hand or pass --include-scripts`);
    }
    for (const item of items) lines.push(`checklist: ${item.file}:${item.line}: ${item.text}`);
  }
  if (plan.files.some((r) => r.startsWith('client/src/') || r.startsWith('src/client/'))) {
    lines.push('checklist: client-internal import specifiers are left minimal (bundled, extensionless is ok); a test importing a client module directly needs .js specifiers.');
  }
  return lines;
}

/** Format a dry-run plan as text lines. */
export function formatPlan(plan) {
  const lines = [];
  for (const move of plan.moves) lines.push(`move: ${move.from} -> ${move.to}`);
  for (const removal of plan.removals) lines.push(`remove: ${removal} (regenerated as dist/client.js by the client build)`);
  for (const rewrite of plan.rewrites) for (const change of rewrite.changes) lines.push(`rewrite: ${rewrite.to}: ${change.from} -> ${change.to}`);
  for (const rewrite of plan.packageRewrites ?? []) {
    lines.push(`rewrite: package.json scripts.${rewrite.key}: ${rewrite.from} -> ${rewrite.to}`);
  }
  if (plan.moves.length === 0 && plan.removals.length === 0 && plan.rewrites.length === 0) lines.push('migrate-layout: no moves needed (already migrated)');
  const rewritten = plan.rewrites.reduce((total, rewrite) => total + rewrite.changes.length, 0);
  let scaffoldNote;
  if (plan.hostOnly) {
    scaffoldNote = plan.noCommittedDist
      ? 'init-ts-plugin --host-only --write --no-committed-dist would then prune package.json and emit the Host-only prepare-built scaffold'
      : 'init-ts-plugin --host-only --write would then prune package.json and emit the Host-only scaffold';
  } else {
    scaffoldNote = plan.noCommittedDist
      ? 'init-ts-plugin --write --no-committed-dist would then prune package.json and emit starter files with a prepare-built dist'
      : 'init-ts-plugin --write would then prune package.json and emit starter files';
  }
  lines.push(`dry-run: would move ${plan.moves.length} file(s), remove ${plan.removals.length}, rewrite ${rewritten} specifier(s); ${scaffoldNote}`);
  lines.push(...checklistLines(plan, plan.checklist));
  const destinations = new Set(plan.moves.map((move) => move.to));
  for (const relative of plan.untracked ?? []) {
    const blocks = untrackedBlocksMigration(relative, plan) || destinations.has(relative);
    lines.push(`untracked: ${relative} (${blocks ? 'blocks --write' : 'ignored; outside the migration'})`);
  }
  if (plan.isGit === false) {
    lines.push('tracking: not a git worktree; file tracking cannot be determined, scanning files on disk');
  }
  return lines;
}

function git(pluginDir, args) { // git in the plugin directory
  return spawnSync('git', ['-C', pluginDir, ...args], { encoding: 'utf8' });
}

/** Fail before any move when the scaffold package id cannot be derived. */
function preflightPackage(pluginDir, packageId) {
  let current;
  const packagePath = path.join(pluginDir, 'package.json');
  if (existsSync(packagePath)) {
    try { current = JSON.parse(readFileSync(packagePath, 'utf8')); } catch (error) {
      throw new UsageError(`cannot read ${packagePath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  try { resolvePackageId(current, packageId); } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

/** Remove directories left empty by the moves. */
function pruneEmptyDirs(pluginDir) {
  const walkDirs = (absolute) => {
    for (const entry of readdirSync(absolute)) {
      const full = path.join(absolute, entry);
      if (statSync(full).isDirectory()) walkDirs(full);
    }
    try { rmdirSync(absolute); } catch { /* not empty, keep */ }
  };
  for (const tree of ['lib', 'client']) {
    const target = path.join(pluginDir, tree);
    if (existsSync(target)) walkDirs(target);
  }
}

/**
 * Apply a plan: git mv each file, remove the root bundle, rewrite
 * specifiers, then delegate to writeScaffold.
 * @returns {{moved: number, rewrote: number, removed: string[], packageScripts: number, scaffold: object}}
 */
export function applyPlan(plan, options) {
  const { pluginDir } = plan;
  const pending = plan.moves.length + plan.removals.length + plan.rewrites.length;
  if (git(pluginDir, ['rev-parse', '--show-toplevel']).status !== 0) {
    throw new UsageError(`--write requires the plugin directory to be inside a git repository: ${pluginDir}`);
  }
  if (pending > 0) {
    const dirty = trackedDirtyFiles(pluginDir);
    if (dirty.length > 0) {
      throw new UsageError(`git worktree is not clean for ${pluginDir}; commit or stash before --write (changed files: ${formatFileList(dirty)})`);
    }
    const destinations = new Set(plan.moves.map((move) => move.to));
    const blocking = plan.untracked.filter((relative) => untrackedBlocksMigration(relative, options) || destinations.has(relative));
    if (blocking.length > 0) {
      throw new UsageError(
        `git worktree has uncommitted changes blocking migration: ${formatFileList(blocking)}; commit or stash them (git stash -u) before --write`,
      );
    }
  }
  preflightPackage(pluginDir, options.packageId);
  for (const move of plan.moves) {
    const destination = path.join(pluginDir, move.to);
    mkdirSync(path.dirname(destination), { recursive: true });
    const moved = git(pluginDir, ['mv', '--', move.from, move.to]);
    if (moved.status !== 0) {
      if (!existsSync(path.join(pluginDir, move.from))) throw new UsageError(`git mv ${move.from} -> ${move.to} failed: ${(moved.stderr ?? '').trim()}`);
      renameSync(path.join(pluginDir, move.from), destination);
    }
  }
  const removed = [];
  for (const removal of plan.removals) {
    if (git(pluginDir, ['ls-files', '--error-unmatch', '--', removal]).status === 0) {
      const result = git(pluginDir, ['rm', '-q', '--', removal]);
      if (result.status !== 0) throw new UsageError(`git rm ${removal} failed: ${(result.stderr ?? '').trim()}`);
    } else rmSync(path.join(pluginDir, removal), { force: true });
    removed.push(removal);
  }
  pruneEmptyDirs(pluginDir);
  let rewrote = 0;
  for (const rewrite of plan.rewrites) {
    writeFileSync(path.join(pluginDir, rewrite.to), rewrite.text, 'utf8');
    rewrote += rewrite.changes.length;
  }
  const packageScripts = applyPackageScriptRewrites(pluginDir, plan.packageRewrites ?? []);
  const scaffold = writeScaffold({
    pluginDir,
    packageId: options.packageId,
    entry: options.entry,
    out: options.out,
    hostOnly: options.hostOnly === true,
    noCommittedDist: plan.noCommittedDist === true,
  });
  return { moved: plan.moves.length, rewrote, removed, packageScripts, scaffold };
}

/** Files to scan after --write: tracked files when git knows them, else the tree walk. */
function currentScanFiles(pluginDir) {
  const lists = migrationFileLists(pluginDir);
  return lists === null ? walkFiles(pluginDir) : lists.files;
}

/** Run the CLI and return the process exit code. */
export function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv);
    if (options.help) { process.stdout.write(`${USAGE}\n`); return 0; }
    if (!existsSync(options.pluginDir) || !statSync(options.pluginDir).isDirectory()) {
      throw new UsageError(`plugin directory not found: ${options.pluginDir}`);
    }
    const plan = buildPlan(options.pluginDir, {
      hostOnly: options.hostOnly,
      noCommittedDist: options.noCommittedDist,
      includeScripts: options.includeScripts,
    });
    if (options.dryRun) { process.stdout.write(`${formatPlan(plan).join('\n')}\n`); return 0; }
    const result = applyPlan(plan, options);
    process.stdout.write(`migrate-layout: moved ${result.moved} file(s)\n`);
    process.stdout.write(`migrate-layout: rewrote ${result.rewrote} import specifier(s)\n`);
    if (result.packageScripts > 0) process.stdout.write(`migrate-layout: rewrote ${result.packageScripts} package script(s)\n`);
    for (const removal of result.removed) process.stdout.write(`migrate-layout: removed ${removal} (regenerated as dist/client.js by the client build)\n`);
    const modeLabel = options.hostOnly ? ' (host-only)' : '';
    process.stdout.write(`scaffold: wrote ${result.scaffold.written.length} files for ${result.scaffold.packageId}${modeLabel}\n`);
    for (const entry of result.scaffold.pruned) process.stdout.write(`scaffold: pruned package.json ${entry.field} entry "${entry.entry}": ${entry.reason}\n`);
    for (const entry of result.scaffold.warnings) process.stdout.write(`${scaffoldWarningLine(entry)}\n`);
    for (const line of checklistLines(plan, scanChecklist(options.pluginDir, currentScanFiles(options.pluginDir)))) {
      process.stdout.write(`${line}\n`);
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`migrate-layout: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (isMain()) process.exitCode = main();
