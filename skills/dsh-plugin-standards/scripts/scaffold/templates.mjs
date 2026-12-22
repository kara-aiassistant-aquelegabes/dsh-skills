/**
 * Canonical scaffold files for a TypeScript DSH plugin.
 *
 * init-ts-plugin.mjs writes these templates and uses the package helpers to
 * merge and validate package.json. scripts/build-client.mjs is rendered from
 * build-client.mjs with embedded defaults and is not stored here. Client mode
 * (the default) owns the four tsconfig files, the vendored client bundler and
 * the client package fields; Host-only mode owns three tsconfig files and no
 * client files, exports or toolchain pins.
 */

/** Canonical tsconfig.base.json text. */
export const TSCONFIG_BASE = `{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true
  }
}
`;

/** Canonical tsconfig.build.json text. */
export const TSCONFIG_BUILD = `{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist",
    "declaration": true,
    "types": ["node"],
    "lib": ["ES2022"]
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/client/**"]
}
`;

/** Canonical tsconfig.client.json text. */
export const TSCONFIG_CLIENT = `{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM"],
    "types": ["react"],
    "noEmit": true
  },
  "include": ["src/client/**/*.ts"]
}
`;

/** Canonical tsconfig.test.json text. */
export const TSCONFIG_TEST = `{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["test/**/*.ts"]
}
`;

/** Canonical .github/workflows/test.yml text. */
export const WORKFLOW_TEST = `name: test

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - name: Check lockfile has no local links
        run: |
          if grep -nE '"link": *true|\\.\\./\\.\\.' package-lock.json; then
            echo 'package-lock.json contains a local link' >&2
            exit 1
          fi
      - name: Install dependencies
        run: npm ci
      - name: Test
        run: npm test
      - name: Check committed dist is current
        run: |
          git diff --exit-code -- dist
          test -z "$(git status --porcelain -- dist)"
`;

/** Canonical .github/workflows/test.yml text for a prepare-built plugin. */
export const WORKFLOW_TEST_NO_DIST = `name: test

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - name: Check lockfile has no local links
        run: |
          if grep -nE '"link": *true|\\.\\./\\.\\.' package-lock.json; then
            echo 'package-lock.json contains a local link' >&2
            exit 1
          fi
      - name: Install dependencies
        run: npm ci
      - name: Test
        run: npm test
`;

/** Canonical files relative to the plugin root, before the generated script. */
export const CANONICAL_FILES = [
  { path: 'tsconfig.base.json', content: TSCONFIG_BASE },
  { path: 'tsconfig.build.json', content: TSCONFIG_BUILD },
  { path: 'tsconfig.client.json', content: TSCONFIG_CLIENT },
  { path: 'tsconfig.test.json', content: TSCONFIG_TEST },
  { path: '.github/workflows/test.yml', content: WORKFLOW_TEST },
];

/** Canonical files relative to the plugin root for a Host-only plugin. */
export const CANONICAL_FILES_HOST_ONLY = CANONICAL_FILES.filter((file) => file.path !== 'tsconfig.client.json');

/** Default client entry path embedded in the generated build script. */
export const DEFAULT_ENTRY = 'src/client/entry.ts';

/** Default client bundle path embedded in the generated build script. */
export const DEFAULT_OUT = 'dist/client.js';

/** Relative path of the vendored client build script. */
export const SCRIPT_PATH = 'scripts/build-client.mjs';

/** Canonical Host entry in package.json. */
export const PACKAGE_MAIN = 'dist/index.js';

/** Canonical declaration entry in package.json. */
export const PACKAGE_TYPES = 'dist/index.d.ts';

/** Node engine floor required by type stripping and the build. */
export const PACKAGE_ENGINE_NODE = '>=24';

/** Canonical DSH engine range declared in package.json. */
export const DSH_ENGINE_RANGE = '>=0.3.0-rc.1';

/** Exact toolchain versions pinned in devDependencies. */
export const TOOLCHAIN_PINS = {
  '@types/node': '24.9.2',
  '@types/react': '19.3.4',
  esbuild: '0.28.2',
  typescript: '5.9.3',
};

/** Exact toolchain versions pinned for a Host-only plugin (no client pins). */
export const HOST_ONLY_TOOLCHAIN_PINS = {
  '@types/node': TOOLCHAIN_PINS['@types/node'],
  typescript: TOOLCHAIN_PINS.typescript,
};

/** Canonical package scripts owned by the scaffold. */
export const CANONICAL_SCRIPTS = {
  build: 'tsc -p tsconfig.build.json && node scripts/build-client.mjs',
  typecheck: 'tsc -p tsconfig.client.json --noEmit && tsc -p tsconfig.test.json --noEmit',
  pretest: 'npm run build',
  test: 'npm run typecheck && node --test test/*.test.ts',
};

/** Canonical package scripts owned by the scaffold for a Host-only plugin. */
export const HOST_ONLY_SCRIPTS = {
  build: 'tsc -p tsconfig.build.json',
  typecheck: 'tsc -p tsconfig.test.json --noEmit',
  pretest: 'npm run build',
  test: 'npm run typecheck && node --test test/*.test.ts',
};

const TEST_RUNNER = /(?:^|\s)(?:node\s+--test|node\s+\S+\.(?:m?js|ts|mts)|vitest|jest|mocha)(?:\s|$)/u;
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const DSH_ENGINE_PATTERN = /^>=\s*v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;
const PACKAGE_ID = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;
const SCRIPT_LITERAL = /scripts\/[A-Za-z0-9][A-Za-z0-9._/-]*\.mjs/gu;
const TEST_MJS_GLOB = /[^\s"']*\*\.test\.mjs/gu;

/** Exact `files` entries from the pre-scaffold layout that `dist` supersedes. */
export const STALE_FILE_ENTRIES = ['lib', 'client.js'];

const CANONICAL_SCRIPT_KEYS = new Set(Object.keys(CANONICAL_SCRIPTS));

/** Check whether a value is a plain object record. */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Whether a .gitignore text already ignores dist.
 *
 * Matches a bare dist line with an optional leading or trailing slash and an
 * optional trailing comment, honoring later negations.
 *
 * @param {string} text - .gitignore content.
 * @returns {boolean}
 */
export function isDistIgnored(text) {
  if (typeof text !== 'string') return false;
  let ignored = false;
  for (const rawLine of text.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const line = trimmed.replace(/\s+#.*$/u, '').trim();
    const negated = line.startsWith('!');
    const pattern = negated ? line.slice(1).trim() : line;
    if (!/^\/?dist\/?$/u.test(pattern)) continue;
    ignored = !negated;
  }
  return ignored;
}

/**
 * Whether package.json declares a non-empty scripts.prepare.
 *
 * @param {object|undefined} pkg - parsed package.json.
 * @returns {boolean}
 */
export function packageUsesPrepare(pkg) {
  if (!isRecord(pkg) || !isRecord(pkg.scripts)) return false;
  return typeof pkg.scripts.prepare === 'string' && pkg.scripts.prepare.trim() !== '';
}

/**
 * Whether package.json declares a browser client half.
 *
 * @param {object|undefined} pkg - parsed package.json.
 * @returns {boolean}
 */
export function packageDeclaresClient(pkg) {
  if (!isRecord(pkg)) return false;
  if (isRecord(pkg.dsh) && Boolean(pkg.dsh.client)) return true;
  return isRecord(pkg.exports) && Object.prototype.hasOwnProperty.call(pkg.exports, './client');
}

/**
 * Derive the package id from the manifest name or the --package flag.
 *
 * @param {object|undefined} current - parsed package.json, when present.
 * @param {string} flag - --package value, possibly empty.
 * @returns {string}
 */
export function resolvePackageId(current, flag) {
  const name = isRecord(current) && typeof current.name === 'string' ? current.name.trim() : '';
  const requested = flag.trim();
  if (name !== '' && requested !== '' && name !== requested) {
    throw new Error(`--package ${requested} does not match package.json name ${name}`);
  }
  const id = name !== '' ? name : requested;
  if (id === '') throw new Error('cannot derive package id: package.json has no name and --package was not given');
  if (!PACKAGE_ID.test(id)) throw new Error(`invalid package id: ${id}`);
  return id;
}

/** Build the canonical exports map, preserving extra top-level exports. */
function mergeExports(current, mode) {
  const extras = {};
  if (isRecord(current)) {
    for (const [key, value] of Object.entries(current)) {
      if (key !== '.' && key !== './client' && key !== './package.json') extras[key] = value;
    }
  }
  return {
    '.': { types: './dist/index.d.ts', default: './dist/index.js' },
    ...(mode === 'host-only' ? {} : { './client': './dist/client.js' }),
    './package.json': './package.json',
    ...extras,
  };
}

/**
 * Detect known-stale package.json entries from the pre-scaffold layout.
 *
 * Pure: it never touches the filesystem. The caller decides whether a
 * script target exists by passing `scriptTargetExists` (a predicate over a
 * plugin-relative `scripts/*.mjs` path); without it, missing-target warnings
 * are skipped. `files` entries `lib` and `client.js` are reported as pruned
 * because the canonical `dist` entry supersedes them. Non-canonical scripts
 * are only warned about, never pruned: a missing literal `scripts/*.mjs`
 * target or a `*.test.mjs` glob. Canonical script keys are exempt, so a
 * preserved valid `scripts.test` (including one globbing `.mjs` tests) is
 * left untouched and unmentioned. Unknown entries are never reported.
 *
 * @param {object|undefined} current - parsed package.json, when present.
 * @param {{scriptTargetExists?: (path: string) => boolean}} [options]
 * @returns {Array<{field: string, entry: string, action: 'pruned'|'warned', reason: string}>}
 */
export function stalePackageEntries(current, options = {}) {
  const entries = [];
  if (!isRecord(current)) return entries;
  if (Array.isArray(current.files)) {
    for (const entry of current.files) {
      if (typeof entry === 'string' && STALE_FILE_ENTRIES.includes(entry)) {
        entries.push({
          field: 'files',
          entry,
          action: 'pruned',
          reason: 'stale pre-scaffold entry superseded by "dist"',
        });
      }
    }
  }
  if (isRecord(current.scripts)) {
    const targetExists = typeof options.scriptTargetExists === 'function' ? options.scriptTargetExists : null;
    for (const [key, value] of Object.entries(current.scripts)) {
      if (CANONICAL_SCRIPT_KEYS.has(key) || typeof value !== 'string') continue;
      for (const match of value.matchAll(TEST_MJS_GLOB)) {
        entries.push({
          field: `scripts.${key}`,
          entry: match[0],
          action: 'warned',
          reason: 'references a *.test.mjs glob from the old layout; left in place for review',
        });
      }
      if (targetExists !== null) {
        for (const match of value.matchAll(SCRIPT_LITERAL)) {
          if (!targetExists(match[0])) {
            entries.push({
              field: `scripts.${key}`,
              entry: match[0],
              action: 'warned',
              reason: 'referenced script file does not exist; left in place for review',
            });
          }
        }
      }
    }
  }
  return entries;
}

/** Ensure the files list contains dist, pruning known-stale entries and keeping the rest. */
function mergeFiles(current) {
  const files = Array.isArray(current)
    ? current.filter((entry) => typeof entry === 'string' && !STALE_FILE_ENTRIES.includes(entry))
    : [];
  if (!files.includes('dist')) files.unshift('dist');
  return files;
}

/** Set the Node engine floor and add the DSH range when absent. */
function mergeEngines(current) {
  const engines = isRecord(current) ? { ...current } : {};
  engines.node = PACKAGE_ENGINE_NODE;
  if (engines.dsh === undefined) engines.dsh = DSH_ENGINE_RANGE;
  return engines;
}

/** Return whether a test script runs typecheck before a recognized runner. */
function isValidTestScript(value) {
  return typeof value === 'string' && value.includes('npm run typecheck') && TEST_RUNNER.test(value);
}

/** Merge the canonical scripts while preserving unrelated entries. */
function mergeScripts(current, mode, noCommittedDist = false) {
  const canonical = mode === 'host-only' ? HOST_ONLY_SCRIPTS : CANONICAL_SCRIPTS;
  const scripts = { ...(isRecord(current) ? current : {}) };
  scripts.build = canonical.build;
  scripts.typecheck = canonical.typecheck;
  scripts.pretest = canonical.pretest;
  if (!isValidTestScript(scripts.test)) scripts.test = canonical.test;
  if (noCommittedDist) scripts.prepare = 'npm run build';
  return scripts;
}

/** Pin the mode's toolchain devDependencies and leave other entries untouched. */
function mergeDevDependencies(current, mode) {
  const pins = mode === 'host-only' ? HOST_ONLY_TOOLCHAIN_PINS : TOOLCHAIN_PINS;
  const devDependencies = { ...(isRecord(current) ? current : {}) };
  for (const [name, version] of Object.entries(pins)) devDependencies[name] = version;
  return devDependencies;
}

/**
 * Merge the canonical scaffold fields into an existing manifest.
 *
 * Known-stale `files` entries are pruned (see stalePackageEntries); when
 * `options.staleCollector` is an array, the detected stale entries are
 * pushed onto it so the caller can report them. `options.scriptTargetExists`
 * is forwarded to that detection and stays the caller's filesystem concern.
 *
 * In Host-only mode the merge removes `dsh.client` and `exports["./client"]`,
 * keeps the other `dsh` fields, and pins only the Host-only toolchain.
 *
 * @param {object|undefined} current - parsed package.json, when present.
 * @param {{id: string, mode?: 'client'|'host-only', noCommittedDist?: boolean, staleCollector?: Array<object>, scriptTargetExists?: (path: string) => boolean}} options
 * @returns {object}
 */
export function mergePackage(current, { id, mode = 'client', noCommittedDist = false, staleCollector, scriptTargetExists } = {}) {
  const resolvedMode = mode === 'host-only' ? 'host-only' : 'client';
  if (Array.isArray(staleCollector)) {
    staleCollector.push(...stalePackageEntries(current, { scriptTargetExists }));
  }
  const next = { ...(isRecord(current) ? current : {}) };
  if (typeof next.name !== 'string' || next.name === '') next.name = id;
  if (next.version === undefined) next.version = '0.1.0';
  if (next.type === undefined) next.type = 'module';
  next.main = PACKAGE_MAIN;
  next.types = PACKAGE_TYPES;
  next.exports = mergeExports(next.exports, resolvedMode);
  if (resolvedMode === 'host-only' && isRecord(next.dsh) && Object.prototype.hasOwnProperty.call(next.dsh, 'client')) {
    const dsh = { ...next.dsh };
    delete dsh.client;
    if (Object.keys(dsh).length === 0) delete next.dsh;
    else next.dsh = dsh;
  }
  next.files = mergeFiles(next.files);
  next.engines = mergeEngines(next.engines);
  next.scripts = mergeScripts(next.scripts, resolvedMode, noCommittedDist);
  next.devDependencies = mergeDevDependencies(next.devDependencies, resolvedMode);
  return next;
}

/** Add one package problem to the list. */
function addProblem(problems, rule, message) {
  problems.push({ rule, file: 'package.json', message });
}

/** Validate the exports map shape and canonical entries. */
function checkExports(problems, exportsField, mode) {
  if (!isRecord(exportsField)) {
    addProblem(
      problems,
      'package-exports',
      mode === 'host-only'
        ? 'exports must be an object with "." and "./package.json" entries'
        : 'exports must be an object with ".", "./client" and "./package.json" entries',
    );
    return;
  }
  const root = exportsField['.'];
  if (!isRecord(root) || root.types !== './dist/index.d.ts' || root.default !== './dist/index.js') {
    addProblem(problems, 'package-exports', 'exports["."] must map types "./dist/index.d.ts" and default "./dist/index.js"');
  } else if (Object.keys(root).indexOf('types') > Object.keys(root).indexOf('default')) {
    addProblem(problems, 'package-exports', 'exports["."] must list types before default');
  }
  if (mode === 'host-only') {
    if (Object.prototype.hasOwnProperty.call(exportsField, './client')) {
      addProblem(
        problems,
        'package-exports',
        'host-only package must not declare exports["./client"]; run init-ts-plugin --host-only --write to remove it',
      );
    }
  } else if (exportsField['./client'] !== './dist/client.js') {
    addProblem(problems, 'package-exports', 'exports["./client"] must be "./dist/client.js"');
  }
  if (exportsField['./package.json'] !== './package.json') {
    addProblem(problems, 'package-exports', 'exports["./package.json"] must be "./package.json"');
  }
}

/**
 * Check the package.json fields owned by the scaffold.
 *
 * Also flags known-stale entries (see stalePackageEntries): `files` entries
 * `lib` and `client.js`, and non-canonical scripts referencing a missing
 * literal `scripts/*.mjs` target or a `*.test.mjs` glob. The missing-target
 * check needs the plugin directory, so it runs only when the caller passes
 * `options.scriptTargetExists`; the other stale rules are pure.
 *
 * Without an explicit `mode`, the package is validated as client when it
 * declares `dsh.client` or `exports["./client"]`, and as Host-only otherwise.
 * A Host-only package must not declare either client signal.
 *
 * @param {object} pkg - parsed package.json.
 * @param {{mode?: 'client'|'host-only', prepareMode?: boolean, scriptTargetExists?: (path: string) => boolean}} [options]
 * @returns {Array<{rule: string, file: string, message: string}>}
 */
export function validatePackage(pkg, options = {}) {
  const problems = [];
  const mode = options.mode === 'host-only' || options.mode === 'client'
    ? options.mode
    : packageDeclaresClient(pkg) ? 'client' : 'host-only';
  const hostOnly = mode === 'host-only';
  const prepareMode = options.prepareMode === true;
  const canonical = hostOnly ? HOST_ONLY_SCRIPTS : CANONICAL_SCRIPTS;
  const pins = hostOnly ? HOST_ONLY_TOOLCHAIN_PINS : TOOLCHAIN_PINS;
  if (pkg.main !== PACKAGE_MAIN) addProblem(problems, 'package-main', `main must be "${PACKAGE_MAIN}"`);
  if (pkg.types !== PACKAGE_TYPES) addProblem(problems, 'package-types', `types must be "${PACKAGE_TYPES}"`);
  checkExports(problems, pkg.exports, mode);
  if (hostOnly && isRecord(pkg.dsh) && Boolean(pkg.dsh.client)) {
    addProblem(
      problems,
      'package-client',
      'host-only package must not declare dsh.client; run init-ts-plugin --host-only --write to remove it',
    );
  }
  if (!Array.isArray(pkg.files) || !pkg.files.includes('dist')) {
    addProblem(problems, 'package-files', 'files must include "dist"');
  }
  for (const stale of stalePackageEntries(pkg, options)) {
    if (stale.action === 'pruned') {
      addProblem(problems, 'package-files', `files entry "${stale.entry}" is stale: ${stale.reason}`);
    } else {
      addProblem(problems, 'package-scripts', `${stale.field} "${stale.entry}" is stale: ${stale.reason}`);
    }
  }
  const engines = isRecord(pkg.engines) ? pkg.engines : {};
  if (engines.node !== PACKAGE_ENGINE_NODE) {
    addProblem(problems, 'package-engines', `engines.node must be "${PACKAGE_ENGINE_NODE}"`);
  }
  if (typeof engines.dsh !== 'string' || engines.dsh === '') {
    addProblem(problems, 'package-engines', `engines.dsh is missing; set an ">=" range such as "${DSH_ENGINE_RANGE}"`);
  } else if (!DSH_ENGINE_PATTERN.test(engines.dsh)) {
    addProblem(
      problems,
      'package-engines',
      `engines.dsh must be an ">=" range such as "${DSH_ENGINE_RANGE}", not "${engines.dsh}"`,
    );
  }
  const scripts = isRecord(pkg.scripts) ? pkg.scripts : {};
  if (prepareMode && (typeof scripts.prepare !== 'string' || scripts.prepare === '')) {
    addProblem(
      problems,
      'package-scripts',
      'scripts.prepare is missing; add "prepare": "npm run build" or remove the dist ignore',
    );
  } else if (prepareMode && scripts.prepare !== 'npm run build') {
    addProblem(problems, 'package-scripts', 'scripts.prepare must be "npm run build"');
  }
  if (scripts.build !== canonical.build) {
    addProblem(problems, 'package-scripts', `scripts.build must be "${canonical.build}"`);
  }
  if (scripts.typecheck !== canonical.typecheck) {
    addProblem(problems, 'package-scripts', `scripts.typecheck must be "${canonical.typecheck}"`);
  }
  if (scripts.pretest !== canonical.pretest) {
    addProblem(problems, 'package-scripts', `scripts.pretest must be "${canonical.pretest}"`);
  }
  if (!isValidTestScript(scripts.test)) {
    addProblem(
      problems,
      'package-scripts',
      `scripts.test must run npm run typecheck before a test runner, or be "${canonical.test}"`,
    );
  }
  const devDependencies = isRecord(pkg.devDependencies) ? pkg.devDependencies : {};
  for (const [name, version] of Object.entries(pins)) {
    if (devDependencies[name] !== version) {
      addProblem(problems, 'package-pins', `devDependencies["${name}"] must be pinned to "${version}"`);
    }
  }
  for (const [name, version] of Object.entries(devDependencies)) {
    if (!name.startsWith('@deepseek-ai/')) continue;
    if (typeof version !== 'string' || !EXACT_VERSION.test(version)) {
      addProblem(problems, 'package-pins', `devDependencies["${name}"] must be an exact version, not "${String(version)}"`);
    }
  }
  return problems;
}
