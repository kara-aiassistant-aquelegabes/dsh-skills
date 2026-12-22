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
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, writeScaffold } from './init-ts-plugin.mjs';
import { DEFAULT_ENTRY, DEFAULT_OUT, resolvePackageId } from './scaffold/templates.mjs';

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

Options:
  --dry-run               Print the plan and checklist; touch nothing
  --write                 Move files with git mv and write the scaffold;
                          requires a git repo with a clean worktree for the
                          plugin directory when moves are pending
  --package <id>          Package id when package.json has no name
  --entry <path>          Client entry embedded by the scaffold (default ${DEFAULT_ENTRY})
  --out <path>            Client bundle path embedded by the scaffold (default ${DEFAULT_OUT})
  --help                  Show this message

Both modes print a checklist of items automation cannot safely rewrite.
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
 * @returns {{pluginDir: string, dryRun: boolean, write: boolean, packageId: string, entry: string, out: string, help: boolean}}
 */
export function parseArgs(argv) {
  const options = { pluginDir: '', dryRun: false, write: false, packageId: '', entry: DEFAULT_ENTRY, out: DEFAULT_OUT, help: false };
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

function kindOf(relative) { // host, client, test or other
  if (relative.startsWith('src/client/')) return 'client';
  if (relative.startsWith('src/')) return 'host';
  if (relative.startsWith('test/')) return 'test';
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
    // Partly migrated tree: a test still naming lib/ has no move-map entry
    // left, but the dist target is known textually.
    if (kind === 'test') {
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
 * @returns {Array<{file: string, line: number, text: string}>}
 */
export function scanChecklist(pluginDir) {
  const items = [];
  const stale = /(?:^|[^A-Za-z0-9_-])lib(?:\/|['"`])|(?:^|[^A-Za-z0-9_/-])client\.js|client\/src\//u;
  for (const relative of walkFiles(pluginDir)) {
    if (relative === 'package.json' || !TEXT_EXT.test(relative)) continue;
    const lines = readFileSync(path.join(pluginDir, relative), 'utf8').split('\n');
    lines.forEach((line, index) => {
      const stripped = line.replace(new RegExp(SPECIFIER.source, 'gu'), '');
      if (stale.test(stripped)) items.push({ file: relative, line: index + 1, text: line.trim().slice(0, 160) });
    });
  }
  return items;
}

/**
 * Build the migration plan for one plugin directory without touching it.
 * @param {string} pluginDir - absolute plugin directory.
 */
export function buildPlan(pluginDir) {
  if (!statSync(pluginDir).isDirectory()) throw new UsageError(`plugin path is not a directory: ${pluginDir}`);
  const files = walkFiles(pluginDir);
  const moves = [];
  for (const relative of files) {
    if (relative.startsWith('lib/')) moves.push({ from: relative, to: `src/${tsName(relative.slice(4))}` });
    else if (relative.startsWith('client/src/')) {
      const rest = relative.slice('client/src/'.length);
      moves.push({ from: relative, to: /^index\.[cm]?[jt]sx?$/u.test(rest) ? 'src/client/entry.ts' : `src/client/${tsName(rest)}` });
    } else if (relative.startsWith('test/') && /\.(?:[cm]?js|jsx)$/u.test(relative) && !relative.endsWith('.d.ts')) {
      moves.push({ from: relative, to: tsName(relative) });
    }
  }
  const removals = files.includes('client.js') ? ['client.js'] : [];
  const hasOldLayout = moves.some((move) => !move.from.startsWith('test/')) || removals.length > 0
    || files.some((relative) => /^test\/.*\.test\.[cm]?js$/u.test(relative));
  if (!hasOldLayout && !existsSync(path.join(pluginDir, 'src'))) {
    throw new UsageError(`no recognizable JavaScript layout and no src/ in ${pluginDir}: nothing to migrate`);
  }
  for (const move of moves) {
    if (move.from !== move.to && existsSync(path.join(pluginDir, move.to))) {
      throw new UsageError(`move target already exists: ${move.to} (from ${move.from})`);
    }
  }
  const moveMap = new Map(moves.map((move) => [move.from, move.to]));
  const context = { files: new Set(files), moves: moveMap };
  const rewrites = [];
  for (const relative of files) {
    if (!SOURCE_EXT.test(relative)) continue;
    const destination = moveMap.get(relative) ?? relative;
    const result = rewriteContent(readFileSync(path.join(pluginDir, relative), 'utf8'), relative, destination, context);
    if (result.changes.length > 0) rewrites.push({ file: relative, to: destination, changes: result.changes, text: result.text });
  }
  return { pluginDir, files, moves, removals, rewrites, checklist: scanChecklist(pluginDir) };
}

function checklistLines(plan, items) { // shared by both modes
  const lines = [];
  if (items.length > 0) {
    lines.push('checklist: review these by hand (automation does not rewrite them):');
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
  if (plan.moves.length === 0 && plan.removals.length === 0 && plan.rewrites.length === 0) lines.push('migrate-layout: no moves needed (already migrated)');
  const rewritten = plan.rewrites.reduce((total, rewrite) => total + rewrite.changes.length, 0);
  lines.push(`dry-run: would move ${plan.moves.length} file(s), remove ${plan.removals.length}, rewrite ${rewritten} specifier(s); init-ts-plugin --write would then prune package.json and emit starter files`);
  lines.push(...checklistLines(plan, plan.checklist));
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
 * @returns {{moved: number, rewrote: number, removed: string[], scaffold: object}}
 */
export function applyPlan(plan, options) {
  const { pluginDir } = plan;
  const pending = plan.moves.length + plan.removals.length + plan.rewrites.length;
  if (git(pluginDir, ['rev-parse', '--show-toplevel']).status !== 0) {
    throw new UsageError(`--write requires the plugin directory to be inside a git repository: ${pluginDir}`);
  }
  if (pending > 0) {
    const status = git(pluginDir, ['status', '--porcelain', '--', '.']);
    if (status.status !== 0) throw new UsageError(`cannot read git status in ${pluginDir}: ${(status.stderr ?? '').trim()}`);
    if ((status.stdout ?? '').trim() !== '') {
      const first = (status.stdout ?? '').trim().split('\n').slice(0, 3).join('; ');
      throw new UsageError(`git worktree is not clean for ${pluginDir}; commit or stash before --write (first changes: ${first})`);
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
  const scaffold = writeScaffold({ pluginDir, packageId: options.packageId, entry: options.entry, out: options.out });
  return { moved: plan.moves.length, rewrote, removed, scaffold };
}

/** Run the CLI and return the process exit code. */
export function main(argv = process.argv.slice(2)) {
  try {
    const options = parseArgs(argv);
    if (options.help) { process.stdout.write(`${USAGE}\n`); return 0; }
    if (!existsSync(options.pluginDir) || !statSync(options.pluginDir).isDirectory()) {
      throw new UsageError(`plugin directory not found: ${options.pluginDir}`);
    }
    const plan = buildPlan(options.pluginDir);
    if (options.dryRun) { process.stdout.write(`${formatPlan(plan).join('\n')}\n`); return 0; }
    const result = applyPlan(plan, options);
    process.stdout.write(`migrate-layout: moved ${result.moved} file(s)\n`);
    process.stdout.write(`migrate-layout: rewrote ${result.rewrote} import specifier(s)\n`);
    for (const removal of result.removed) process.stdout.write(`migrate-layout: removed ${removal} (regenerated as dist/client.js by the client build)\n`);
    process.stdout.write(`scaffold: wrote ${result.scaffold.written.length} files for ${result.scaffold.packageId}\n`);
    for (const entry of result.scaffold.pruned) process.stdout.write(`scaffold: pruned package.json ${entry.field} entry "${entry.entry}": ${entry.reason}\n`);
    for (const entry of result.scaffold.warnings) process.stdout.write(`scaffold: warning package.json ${entry.field} "${entry.entry}": ${entry.reason}\n`);
    for (const line of checklistLines(plan, scanChecklist(options.pluginDir))) process.stdout.write(`${line}\n`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`migrate-layout: ${message}\n`);
    if (error instanceof UsageError) process.stderr.write('Run with --help for usage.\n');
    return 2;
  }
}

if (isMain()) process.exitCode = main();
