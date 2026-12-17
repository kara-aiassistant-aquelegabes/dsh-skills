# Build and CI

A DSH plugin that ships TypeScript needs a build path that works on a clean
checkout and on a GitHub tag install. This reference covers the source and
`dist/` layout, the compiler configuration, committed output, dependency
declarations, and lockfile hygiene. The decision to port a JavaScript plugin
belongs to `coding-standards`; the browser bundle contract is covered by
[client-bundling.md](client-bundling.md).

## Layout

```text
src/                  hand-written Host TypeScript
src/client/           hand-written browser TypeScript
src/config.ts         Host Config schema (user-managed settings)
config.json           immutable internal constants, read through a typed loader
dist/                 generated and committed: tsc output plus dist/client.js
test/                 TypeScript tests run directly by Node 24
tsconfig.base.json    shared compiler options
tsconfig.build.json   Host emit
tsconfig.client.json  browser typecheck
tsconfig.test.json    test typecheck
```

- `src/` is the source of truth. Never edit `dist/` by hand: change `src/`,
  run `npm run build`, and commit the regenerated `dist/` in the same change.
- Host modules use `.js` in relative imports (`./config.js`) because `NodeNext`
  resolves the emitted files. Client modules are bundled and can omit the
  extension. Tests import `.ts` modules directly.
- Keep the four tsconfig files at the repository root. Each one has a single
  job so the Host build, the browser bundle, and the tests do not inherit
  settings meant for another target.

## The four tsconfig roles

`tsconfig.base.json` carries the strict options shared by every target and
turns on `skipLibCheck` (see below):

```json
{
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
```

`tsconfig.build.json` compiles the Host to `dist/` with declarations:

```json
{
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
```

`tsconfig.client.json` typechecks `src/client/` with DOM and React types and
emits nothing (the bundler writes `dist/client.js`):

```json
{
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
```

`tsconfig.test.json` typechecks the `.ts` tests and allows their `.ts import`
specifiers:

```json
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["test/**/*.ts"]
}
```

## Host compile and client bundle

The `build` script runs both paths:

```json
"scripts": {
  "build": "tsc -p tsconfig.build.json && node scripts/build-client.mjs",
  "typecheck": "tsc -p tsconfig.client.json --noEmit && tsc -p tsconfig.test.json --noEmit",
  "pretest": "npm run build",
  "test": "npm run typecheck && node test/selftest.ts && node --test test/client.test.ts"
}
```

- `tsc -p tsconfig.build.json` emits ESM JavaScript and `.d.ts` declarations to
  `dist/`, for example `src/index.ts` becomes `dist/index.js` and
  `dist/index.d.ts`. `src/client/**` is excluded from this pass.
- The browser client is bundled separately by `scripts/build-client.mjs` into
  one generated `dist/client.js`: `esbuild` compiles `src/client/entry.ts` to
  CommonJS for the browser, keeps `react` and the shared client primitives
  external, and wraps the output in the lazy-CJS
  `window.__ModuleLoader__.load` registration. See
  [client-bundling.md](client-bundling.md) for the wrapper, the externals and
  the `--check` verification.
- `typecheck` covers the client and the tests, which the Host build does not
  include. Run it in `npm test` so a client type error fails the suite even
  though esbuild strips types without checking them.
- `pretest` runs the build before every `npm test`. Tests therefore never read
  a stale `dist/`; the Host self-test imports the built `../dist/index.js`.

## Node 24 type stripping for tests

Tests stay in TypeScript under `test/` and run without `ts-node`, `tsx`, or a
separate compile step:

```sh
node test/selftest.ts
node --test test/client.test.ts
```

Node 24 strips erasable type syntax when it loads a `.ts` file. Keep the tests
inside what stripping supports: `import type` for type-only imports (the base
config enforces this with `verbatimModuleSyntax`), no runtime `enum`, no
namespaces that emit code, and no constructor parameter properties. Set
`"engines": { "node": ">=24" }` and use Node 24 in CI. This is why the test
script can invoke `.ts` entry points directly and why `tsconfig.test.json`
sets `allowImportingTsExtensions`.

## Committed dist versus prepare and allowBuilds

Profile pins resolve as `github:<owner>/<repo>#v<version>`. A GitHub tag
install is a git dependency: pnpm copies its source and does not run its build
scripts unless the profile allows them through `allowBuilds`. Without that
permission a `prepare` script is skipped, so a plugin that gitignores `dist/`
installs with no entry file and fails at import. For git sources pnpm 11.21+
matches an `allowBuilds` key shaped like
`<package>@git+https://github.com/<owner>/<repo>.git`; a bare package name does
not authorize the build.

| Approach | Install behavior | Trade-off |
|---|---|---|
| Commit `dist/` | The tag ships ready Host output and browser bundle; install only fetches it | Generated files in history, kept honest by CI |
| Gitignore `dist/` with `prepare` | Build runs at install only when build scripts are allowed | Needs `allowBuilds` in every profile, the toolchain and dependencies at install time, and a working build on the user machine |

Recommendation for a GitHub tag-pinned DSH plugin: commit `dist/` and do not
rely on `prepare`. Run `npm run build` after editing `src/`, commit the updated
`dist/`, and let CI prove that the committed output matches the source. A
manual release flow runs the build before creating the annotated tag and the
GitHub Release.

## package.json

Entry points, exports, shipped files, runtime declarations and toolchain pins
for a tag-installed plugin:

```json
{
  "name": "@kara/dsh-systemone-tools",
  "version": "1.9.2",
  "type": "module",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    },
    "./client": "./dist/client.js",
    "./package.json": "./package.json",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": [
    "dist",
    "config.json",
    "cordis.patch.yml",
    "locale/*.json",
    "icon.svg",
    "README.md",
    "CHANGELOG.md",
    "LICENSE"
  ],
  "engines": { "node": ">=24" },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web", "immediately": true }
  },
  "peerDependencies": {
    "@deepseek-ai/dsh-tools": "*",
    "@deepseek-ai/schemastery": "*"
  },
  "devDependencies": {
    "@deepseek-ai/dsh-tools": "0.3.0-rc.1",
    "@deepseek-ai/schemastery": "3.20.0",
    "@types/node": "24.9.2",
    "@types/react": "19.3.4",
    "esbuild": "0.28.2",
    "typescript": "5.9.3"
  }
}
```

- `main` and `exports["."]` both point at the compiled Host entry. Keep
  `exports` conditions ordered with `types` before `default`.
- Expose `./client` because the Host references the browser bundle through the
  package entry; `dsh.client` declares the web client half. A plugin with a
  settings page follows [settings-pages.md](settings-pages.md).
- `files` must include `dist` and every runtime resource loaded by path:
  `config.json`, `cordis.patch.yml`, locale JSON, the icon, and the repository
  docs you want shipped. `package.json` itself is always included as package
  metadata, so generated code may read it with
  `new URL('../package.json', import.meta.url)` for the version string.
- Declare the DSH packages the Host supplies in `peerDependencies` (the real
  plugin uses `"*"`) and also list exact, pinned copies in `devDependencies`.
  The dev copies supply types and modules for standalone `tsc` and tests; the
  peers state the runtime contract. Update both when moving the host runtime,
  and pin the dev copies without `^` or `~` so the lockfile is reproducible.
- Set `skipLibCheck: true` in the base config. The published declarations of
  the DSH peers reach imports such as `@deepseek-ai/dsh-attachment` and
  `@deepseek-ai/dsh-package-manifest`, which this plugin does not install.
  Without `skipLibCheck`, `tsc` fails inside those peer `.d.ts` files with
  TS2307 even when the project source is correct. `strict` stays on for the
  plugin's own files.

## CI

The plugin workflow runs on Node 24, installs from the lockfile, tests, and
checks that the committed build matches the source:

```yaml
name: test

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
      - name: Install dependencies
        run: npm ci
      - name: Test
        run: npm test
      - name: Check committed dist is current
        run: git diff --exit-code -- dist
```

- `npm ci` installs exactly what `package-lock.json` records and fails when
  the manifest and lockfile disagree. It runs no resolution of missing peers,
  so the peers must already be in `devDependencies` (see the lockfile section).
- `npm test` triggers `pretest` and builds `dist/` before the typecheck and
  the suites run.
- `git diff --exit-code -- dist` fails if the build changed or deleted a
  tracked file in `dist/`. When the build can also add new files, fail on
  untracked output as well, for example with `git status --porcelain -- dist`.
- An optional lockfile guard catches local links before the install:

```yaml
      - name: Check lockfile has no local links
        run: |
          if grep -nE '"link": *true|\.\./\.\.' package-lock.json; then
            echo 'package-lock.json contains a local link' >&2
            exit 1
          fi
```

## Lockfile hygiene

A local `node_modules/` often contains symlinks for the DSH peers, for
example `node_modules/@deepseek-ai/dsh-tools` pointing into the running DSH
installation. If `package-lock.json` is generated while those symlinks are
present, npm records them as local links:

```json
"node_modules/@deepseek-ai/dsh-tools": {
  "resolved": "../../../../usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-tools",
  "link": true
}
```

Local `npm test` still passes because the symlink exists. CI runs `npm ci` on
a fresh checkout, installs only what the lockfile describes without the host
peers, and the build fails in seconds:

```text
src/config.ts(10,15): error TS2307: Cannot find module '@deepseek-ai/schemastery' or its corresponding type declarations.
src/tool-definitions.ts(9,28): error TS2307: Cannot find module '@deepseek-ai/dsh-tools' or its corresponding type declarations.
```

A suite that passes only through host symlinks proves nothing about the
lockfile. Generate and verify it from a clean tree:

1. Move `node_modules` out of the repository. Moving the whole directory is
   safer than deleting only the `@deepseek-ai` symlinks, because a stale
   `node_modules` can also hide missing devDependencies.
2. Delete `package-lock.json` and run `npm install` so npm resolves every
   pinned devDependency from the registry, not from a local path.
3. Inspect the generated lockfile for local links and parent-relative paths:

```sh
grep -nE '"link": *true|\.\./\.\.' package-lock.json
```

   No output is the expected result. Every `node_modules/@deepseek-ai/*`
   entry needed by the build must carry a `registry.npmjs.org` URL and an
   integrity hash.
4. Prove the lockfile with a clean install and the real test command before
   pushing:

```sh
npm ci
npm test
```

`npm ci` removes `node_modules` and installs only from the lockfile, so it
reproduces the CI state. Passing it tells you the peers, build toolchain and
tests are all recorded. The first run after the TypeScript port installed nine
packages without the DSH peers and failed the build; after regenerating from
the clean tree, `npm ci` installed 27 packages and the suite passed.

- Declare a DSH peer as a devDependency as well as a peerDependency whenever
  it is needed for typechecking or standalone tests, and pin the dev copy to
  an exact version. A `peerDependencies` entry alone gives npm nothing to
  install in the plugin repository.
- Never commit `package-lock.json` generated over symlinked host peers, and
  never "fix" a CI TS2307 by copying peer packages into the checkout during
  the build. Regenerate the lockfile from clean `node_modules` and commit the
  manifest, lockfile and rebuilt `dist/` together.
- Changing the entry paths (`main` or `exports`) in the same release affects a
  live upgrade; follow [live-reload.md](live-reload.md).
