# Client bundling

A DSH plugin ships its browser half either as a hand-written lazy-CJS module
or as a built bundle wrapped in the same registration. This guide covers the
built form and the `scripts/build-client.mjs` helper that produces it.

## Registration contract

The DSH module table loads a client through `window.__ModuleLoader__.load`:

```js
window.__ModuleLoader__.load({
  id: '@scope/plugin',
  factory(require) {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
      // esbuild CommonJS output
    })(module, exports, require);
    return { ...module.exports };
  },
});
```

- `id` is the package id, matching the `name` field of `package.json`. The
  loader keys the module table by this id, so a mismatch leaves the client
  unreachable.
- `factory(require)` runs lazily when the client is needed and returns the
  module exports synchronously. `require` is resolved by the host module table,
  not by Node.
- The inner function gives esbuild's CommonJS output a local `module`,
  `exports` and `require`. The wrapper returns a shallow copy of
  `module.exports`, which is the object DSH reads for `apply`, `inject` and
  `helpers`.
- `inject` names the host services the client needs (for example
  `['slots', 'locale']`); `apply(ctx)` registers locale dictionaries and slot
  components from the exported module.

## Keep react and the primitives external

`react` and `@deepseek-ai/dsh-client-ui-primitives/client` are provided by the
host at runtime and stay external by default:

- A second React copy breaks hooks and creates two reconcilers in one page.
- The primitives package owns the theme tokens, native atoms and shared
  behavior. Bundling a copy would diverge from the host controls and skip the
  standard component contracts.
- The externals are peer dependencies in the plugin manifest; the plugin does
  not ship them.

`scripts/build-client.mjs` leaves both specifiers external, builds in memory,
and checks the esbuild metafile before writing. It fails when the registration
id differs from `--id`, when a configured external appears as a non-external
import, or when a configured external package was bundled from `node_modules`.

## CLI

```sh
node <skill-dir>/scripts/build-client.mjs \
  --entry src/client/entry.ts \
  --out dist/client.js \
  --id @scope/plugin
```

- `--entry <file>`: TypeScript or JavaScript client entry.
- `--out <file>`: generated bundle path; parent directories are created.
- `--id <package-id>`: id registered with `window.__ModuleLoader__`.
- `--external <specifier>`: extra external import, repeatable, added to the
  default list (`react`, `@deepseek-ai/dsh-client-ui-primitives/client`).
- `--emit-script <file>`: write a self-contained copy of the script with
  `entry`, `out` and `id` embedded as defaults, and do not build. Requires
  `--id`; `--entry` and `--out` default to `src/client/entry.ts` and
  `dist/client.js`.
- `--check`: build in memory and compare exact bytes with `--out`; never writes.
- `--help`: usage and exit codes.

A vendored copy written by `--emit-script` applies its embedded defaults when
flags are absent, so `node scripts/build-client.mjs` builds with no arguments
and `node scripts/build-client.mjs --check` verifies the committed file. The
skill copy keeps no embedded defaults and still requires all three flags.

The script builds with esbuild `bundle: true`, `format: 'cjs'`,
`platform: 'browser'`, `target: 'es2022'`, `write: false`, `metafile: true`
and `logLevel: 'silent'`, then wraps the output in the registration above.

Relative paths resolve against the current directory. Exit codes: `0` built or
up to date, `1` check failed (missing or stale output) or build/verification
failure, `2` usage or environment error such as a missing entry or esbuild.

### esbuild resolution

The helper resolves `esbuild` through Node's `createRequire` from, in order:

1. the nearest package root above the entry file (the target project);
2. the nearest package root above the working directory, then the working
   directory itself;
3. the dsh-skills checkout that owns the script;
4. a sibling `dsh-skills` checkout next to the working directory or the script
   checkout;
5. `DSH_SKILLS_ROOT`, when set.

Install esbuild in the plugin with `npm install --save-dev esbuild@0.28.2`, or
in the dsh-skills checkout with `npm install`. A missing esbuild is an exit `2`
with those options named.

### `--check` in CI

The generated `dist/client.js` is committed so tag installs need no build
step. The helper also verifies that the wrapped registration carries the
requested `--id` before comparing or writing. CI should build or test first and
then prove the committed file matches:

```sh
node scripts/build-client.mjs --check
```

Exit `0` means the file is current, `1` means missing or out of date. `--check`
never writes, so a stale file stays untouched for the diff. Pair it with the
`dist-freshness` rule from [plugin-audit.md](plugin-audit.md). The plugin runs
its vendored copy with embedded defaults, so CI needs no `dsh-skills`
checkout; the skill helper prints the same result when called with the three
flags.

## package.json when the client is a built bundle

```json
{
  "main": "dist/index.js",
  "exports": {
    ".": "./dist/index.js",
    "./client": "./dist/client.js"
  },
  "files": ["dist", "config.json", "cordis.patch.yml", "README.md", "LICENSE"],
  "dsh": {
    "client": { "platform": "web", "immediately": true }
  },
  "scripts": {
    "build": "tsc -p tsconfig.build.json && node scripts/build-client.mjs",
    "pretest": "npm run build"
  }
}
```

- `exports['./client']` points at the wrapped bundle.
- `files` includes `dist` when `dist` exists or `main`/`exports` reference it,
  and includes `config.json` when the plugin ships one.
- The build script runs the plugin's vendored `scripts/build-client.mjs`,
  generated by `init-ts-plugin.mjs --write` or
  `build-client.mjs --emit-script scripts/build-client.mjs --id @scope/plugin`.
  The vendored copy embeds the entry, output and package id, so CI needs no
  `dsh-skills` checkout. Rerun the generator after upgrading the skill to sync
  the committed copy with the template.
- Keep `src/` out of `files`; the shipped artifact is `dist/`.

## Built bundle versus hand-written lazy-CJS

With a bundler, the browser source lives in TypeScript under `src/client/`,
one entry exports `apply`, `inject` and `helpers`, and the build produces the
single wrapped `dist/client.js`. React, JSX and imports between client modules
are normal; only the externals stay `require` calls.

Without a bundler, the client is hand-written JavaScript loaded through
`window.__ModuleLoader__.load` with the same factory shape. That form is the
concrete blocker to a TypeScript port: TypeScript under `src/client/` needs a
bundler to produce the single browser file DSH loads, so stay in JavaScript
until the build path exists.

The components under `assets/` stay plain ES modules with no imports and no
JSX, in JavaScript. They are copied into a plugin or adapted locally; do not
route them through the client bundler or turn them into JSX components.

## Client test harness

`assets/client-test-harness.ts` evaluates the built bundle offline in Node and
renders components as plain trees. Copy it into the plugin as
`test/client-harness.ts` and import it from the client tests.

Scaffolding emits the pair for you: `init-ts-plugin.mjs --write` writes
`test/client-harness.ts` (a byte copy of the asset) plus a starter
`test/client.test.ts`, on every run but only when each file is absent, so
local edits to either file survive a rerun. The starter derives its
`primitiveNames` from the entry's imports of
`@deepseek-ai/dsh-client-ui-primitives/client` when the entry exists at
scaffold time, falling back to the harness defaults with a comment showing
where to extend the list. It asserts the registration id, the inject list and
the detected slot registrations, keyed by the option field each slot uses
(`id` or `key`). Because both files are user-edited after generation,
`init-ts-plugin.mjs --check` verifies their existence only, never their bytes.
Plugins that do not adopt the scaffold keep copying the harness by hand. The
canonical scaffold test script runs `test/*.test.ts`; a preserved custom
`scripts.test` may not run the starter until its glob matches it.

The contract it checks is the registration above. The bundle calls
`window.__ModuleLoader__.load({ id, factory(require) })`; `factory(require)`
returns the module exports with `apply(ctx)`, and `require` answers only the
two externals the bundle keeps external, `react` and
`@deepseek-ai/dsh-client-ui-primitives/client`, throwing on any other
specifier. `loadClient` asserts the registration id and the exported `apply`,
records the requested specifiers, and returns the module, a React stub with
`createElement`, `useState`, `useEffect`, `useRef`, `useCallback`, `useMemo`
and `useId`, plus the primitive stubs. `applyClient(module)` runs `apply`
against a context double and captures slot, locale, inject and effect
registrations. The other helpers render a component, walk and query the tree,
read props and build translators from a dictionary. The asset is erasable
TypeScript, so Node 24 type stripping runs it without a compile step.

The harness follows the 400-line ceiling like any other test file. When it
approaches the limit, keep the split described in `coding-standards`:
`client-harness.ts` for setup and helpers, `client-harness.types.ts` for shared
types, scenario modules such as `client-cases.ts` with one export per case
group, and a thin `client.test.ts` entry that only registers the cases.

```ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyClient, findByType, listProp, loadClient, renderComponent } from './client-harness.ts';

test('renders the settings page with the stored model', () => {
  const client = loadClient();
  const applied = applyClient(client.module);
  const page = applied.registrations[0].component;
  const rendered = renderComponent(client, page, { t: (key: string) => key });
  const tabs = findByType(rendered, client.primitives.SegmentedTabs);
  assert.ok(tabs);
  assert.equal(listProp(tabs, 'items').length, 2);
});
```

## Related references

- [settings-pages.md](settings-pages.md): slot registration and fields the
  client exports.
- [form-schema.md](form-schema.md): checks that `FIELDS` matches the Host
  `Config` schema and the locale dictionaries.
- [plugin-audit.md](plugin-audit.md): package, locale and dist checks run on
  the built output.
