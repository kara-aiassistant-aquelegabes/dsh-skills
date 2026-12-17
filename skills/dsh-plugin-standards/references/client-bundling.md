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
- `--check`: build in memory and compare exact bytes with `--out`; never writes.
- `--help`: usage and exit codes.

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
node <skill-dir>/scripts/build-client.mjs \
  --entry src/client/entry.ts --out dist/client.js --id @scope/plugin --check
```

Exit `0` means the file is current, `1` means missing or out of date. `--check`
never writes, so a stale file stays untouched for the diff. Pair it with the
`dist-freshness` rule from [plugin-audit.md](plugin-audit.md).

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
- `package.json` references the helper in the build script; the plugin does
  not need to vendor it.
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

## Related references

- [settings-pages.md](settings-pages.md): slot registration and fields the
  client exports.
- [form-schema.md](form-schema.md): checks that `FIELDS` matches the Host
  `Config` schema and the locale dictionaries.
- [plugin-audit.md](plugin-audit.md): package, locale and dist checks run on
  the built output.
