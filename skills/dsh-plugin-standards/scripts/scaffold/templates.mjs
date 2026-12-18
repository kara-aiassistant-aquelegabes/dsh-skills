/**
 * Canonical scaffold files for a TypeScript DSH plugin.
 *
 * init-ts-plugin.mjs writes these templates and uses the package helpers to
 * merge and validate package.json. scripts/build-client.mjs is rendered from
 * build-client.mjs with embedded defaults and is not stored here.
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

/** Canonical files relative to the plugin root, before the generated script. */
export const CANONICAL_FILES = [
  { path: 'tsconfig.base.json', content: TSCONFIG_BASE },
  { path: 'tsconfig.build.json', content: TSCONFIG_BUILD },
  { path: 'tsconfig.client.json', content: TSCONFIG_CLIENT },
  { path: 'tsconfig.test.json', content: TSCONFIG_TEST },
  { path: '.github/workflows/test.yml', content: WORKFLOW_TEST },
];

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

/** Exact toolchain versions pinned in devDependencies. */
export const TOOLCHAIN_PINS = {
  '@types/node': '24.9.2',
  '@types/react': '19.3.4',
  esbuild: '0.28.2',
  typescript: '5.9.3',
};

/** Canonical package scripts owned by the scaffold. */
export const CANONICAL_SCRIPTS = {
  build: 'tsc -p tsconfig.build.json && node scripts/build-client.mjs',
  typecheck: 'tsc -p tsconfig.client.json --noEmit && tsc -p tsconfig.test.json --noEmit',
  pretest: 'npm run build',
  test: 'npm run typecheck && node --test test/*.test.ts',
};

const TEST_RUNNER = /(?:^|\s)(?:node\s+--test|node\s+\S+\.(?:m?js|ts|mts)|vitest|jest|mocha)(?:\s|$)/u;
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
const PACKAGE_ID = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/u;

/** Check whether a value is a plain object record. */
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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
function mergeExports(current) {
  const extras = {};
  if (isRecord(current)) {
    for (const [key, value] of Object.entries(current)) {
      if (key !== '.' && key !== './client' && key !== './package.json') extras[key] = value;
    }
  }
  return {
    '.': { types: './dist/index.d.ts', default: './dist/index.js' },
    './client': './dist/client.js',
    './package.json': './package.json',
    ...extras,
  };
}

/** Ensure the files list contains dist, keeping existing entries. */
function mergeFiles(current) {
  const files = Array.isArray(current) ? current.filter((entry) => typeof entry === 'string') : [];
  if (!files.includes('dist')) files.unshift('dist');
  return files;
}

/** Set the Node engine floor while preserving other engine entries. */
function mergeEngines(current) {
  return { ...(isRecord(current) ? current : {}), node: PACKAGE_ENGINE_NODE };
}

/** Return whether a test script runs typecheck before a recognized runner. */
function isValidTestScript(value) {
  return typeof value === 'string' && value.includes('npm run typecheck') && TEST_RUNNER.test(value);
}

/** Merge the canonical scripts while preserving unrelated entries. */
function mergeScripts(current) {
  const scripts = { ...(isRecord(current) ? current : {}) };
  scripts.build = CANONICAL_SCRIPTS.build;
  scripts.typecheck = CANONICAL_SCRIPTS.typecheck;
  scripts.pretest = CANONICAL_SCRIPTS.pretest;
  if (!isValidTestScript(scripts.test)) scripts.test = CANONICAL_SCRIPTS.test;
  return scripts;
}

/** Pin the four toolchain devDependencies and leave other entries untouched. */
function mergeDevDependencies(current) {
  const devDependencies = { ...(isRecord(current) ? current : {}) };
  for (const [name, version] of Object.entries(TOOLCHAIN_PINS)) devDependencies[name] = version;
  return devDependencies;
}

/**
 * Merge the canonical scaffold fields into an existing manifest.
 *
 * @param {object|undefined} current - parsed package.json, when present.
 * @param {{id: string}} options - resolved package id.
 * @returns {object}
 */
export function mergePackage(current, { id }) {
  const next = { ...(isRecord(current) ? current : {}) };
  if (typeof next.name !== 'string' || next.name === '') next.name = id;
  if (next.version === undefined) next.version = '0.1.0';
  if (next.type === undefined) next.type = 'module';
  next.main = PACKAGE_MAIN;
  next.types = PACKAGE_TYPES;
  next.exports = mergeExports(next.exports);
  next.files = mergeFiles(next.files);
  next.engines = mergeEngines(next.engines);
  next.scripts = mergeScripts(next.scripts);
  next.devDependencies = mergeDevDependencies(next.devDependencies);
  return next;
}

/** Add one package problem to the list. */
function addProblem(problems, rule, message) {
  problems.push({ rule, file: 'package.json', message });
}

/** Validate the exports map shape and canonical entries. */
function checkExports(problems, exportsField) {
  if (!isRecord(exportsField)) {
    addProblem(problems, 'package-exports', 'exports must be an object with ".", "./client" and "./package.json" entries');
    return;
  }
  const root = exportsField['.'];
  if (!isRecord(root) || root.types !== './dist/index.d.ts' || root.default !== './dist/index.js') {
    addProblem(problems, 'package-exports', 'exports["."] must map types "./dist/index.d.ts" and default "./dist/index.js"');
  } else if (Object.keys(root).indexOf('types') > Object.keys(root).indexOf('default')) {
    addProblem(problems, 'package-exports', 'exports["."] must list types before default');
  }
  if (exportsField['./client'] !== './dist/client.js') {
    addProblem(problems, 'package-exports', 'exports["./client"] must be "./dist/client.js"');
  }
  if (exportsField['./package.json'] !== './package.json') {
    addProblem(problems, 'package-exports', 'exports["./package.json"] must be "./package.json"');
  }
}

/**
 * Check the package.json fields owned by the scaffold.
 *
 * @param {object} pkg - parsed package.json.
 * @returns {Array<{rule: string, file: string, message: string}>}
 */
export function validatePackage(pkg) {
  const problems = [];
  if (pkg.main !== PACKAGE_MAIN) addProblem(problems, 'package-main', `main must be "${PACKAGE_MAIN}"`);
  if (pkg.types !== PACKAGE_TYPES) addProblem(problems, 'package-types', `types must be "${PACKAGE_TYPES}"`);
  checkExports(problems, pkg.exports);
  if (!Array.isArray(pkg.files) || !pkg.files.includes('dist')) {
    addProblem(problems, 'package-files', 'files must include "dist"');
  }
  if (!isRecord(pkg.engines) || pkg.engines.node !== PACKAGE_ENGINE_NODE) {
    addProblem(problems, 'package-engines', `engines.node must be "${PACKAGE_ENGINE_NODE}"`);
  }
  const scripts = isRecord(pkg.scripts) ? pkg.scripts : {};
  if (scripts.build !== CANONICAL_SCRIPTS.build) {
    addProblem(problems, 'package-scripts', `scripts.build must be "${CANONICAL_SCRIPTS.build}"`);
  }
  if (scripts.typecheck !== CANONICAL_SCRIPTS.typecheck) {
    addProblem(problems, 'package-scripts', `scripts.typecheck must be "${CANONICAL_SCRIPTS.typecheck}"`);
  }
  if (scripts.pretest !== CANONICAL_SCRIPTS.pretest) {
    addProblem(problems, 'package-scripts', `scripts.pretest must be "${CANONICAL_SCRIPTS.pretest}"`);
  }
  if (!isValidTestScript(scripts.test)) {
    addProblem(
      problems,
      'package-scripts',
      `scripts.test must run npm run typecheck before a test runner, or be "${CANONICAL_SCRIPTS.test}"`,
    );
  }
  const devDependencies = isRecord(pkg.devDependencies) ? pkg.devDependencies : {};
  for (const [name, version] of Object.entries(TOOLCHAIN_PINS)) {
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
