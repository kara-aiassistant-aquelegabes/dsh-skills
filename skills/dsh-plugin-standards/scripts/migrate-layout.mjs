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
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyPackageScriptRewrites,
  buildPlan,
  git,
  migrationFileLists,
  rewriteContent,
  scanChecklist,
  trackedDirtyFiles,
  untrackedBlocksMigration,
  walkFiles,
} from './migrate/plan.mjs';
import { resolvePackageId } from './scaffold/package.mjs';
import { DEFAULT_ENTRY, DEFAULT_OUT } from './scaffold/templates.mjs';
import { UsageError, scaffoldWarningLine, writeScaffold } from './scaffold/write.mjs';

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
export { buildPlan, migrationFileLists, rewriteContent, scanChecklist, walkFiles };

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

/** Format a path list for an error message, bounding long lists with a count. */
function formatFileList(paths, limit = 10) {
  if (paths.length <= limit) return paths.join(', ');
  return `${paths.slice(0, limit).join(', ')} (+${paths.length - limit} more)`;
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
