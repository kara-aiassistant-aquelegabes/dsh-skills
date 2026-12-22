/**
 * Canonical scaffold files for a TypeScript DSH plugin.
 *
 * init-ts-plugin.mjs writes these templates and uses the package helpers to
 * merge and validate package.json. scripts/build-client.mjs is rendered from
 * build-client.mjs with embedded defaults and is not stored here. Client mode
 * (the default) owns the four tsconfig files, the vendored client bundler and
 * the client package fields; Host-only mode owns three tsconfig files and no
 * client files, exports or toolchain pins. The package helpers live in
 * package.mjs and are re-exported here for existing imports.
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

/** Exact `files` entries from the pre-scaffold layout that `dist` supersedes. */
export const STALE_FILE_ENTRIES = ['lib', 'client.js'];

// Package merge and validation helpers live in package.mjs; re-export them so
// existing imports from templates.mjs keep working.
export {
  isRecord,
  isDistIgnored,
  packageUsesPrepare,
  packageDeclaresClient,
  resolvePackageId,
  stalePackageEntries,
  mergePackage,
  validatePackage,
} from './package.mjs';
