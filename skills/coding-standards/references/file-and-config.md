# File structure and configuration

## File length

A hand-written source file has a ceiling of 400 physical lines and a target
of 200 to 350 lines. A file that reaches the ceiling is split by
responsibility, not by cutting the code into arbitrary pieces.

Signs that the split is overdue:

- the file has two or more reasons to change;
- one function or class owns most of the file;
- constants or types at the top are used by only part of the file;
- tests for the file are hard to name because it does too much.

Split by extracting a module that owns one concern: a validator, a client,
a type module, a formatter, a hook. Keep the public exports used by callers
in the original file when that avoids touching every import, or update the
imports in the same change. Never count lines by joining statements or
moving code into a long one-liner; the count is `wc -l` on the final file.

Hand-written test code counts as source code: test files, harnesses, helpers
and scenario modules are subject to the same ceiling. The ceiling does not
apply to fixture data (JSON, JSONL, snapshots), generated code, vendored
third-party code, minified assets, lockfiles, or data and configuration JSON.

## config.json

`config.json` holds immutable configuration that users do not manage at
runtime: defaults, limits, mapping tables and other values fixed by the build
or deployment. When a source file holds five or more tunable constants, a
value set by the deployment environment, or a value duplicated in another
file, move the values into a `config.json` at the project or module root.

```json
{
  "retryLimit": 3,
  "apiTimeoutMs": 5000,
  "maxBatch": 100
}
```

Put a single typed loader next to it. The loader validates the values once
at startup, so every caller receives the typed object and a bad edit fails
fast instead of surfacing halfway through a request.

```typescript
// config-loader.ts
import raw from './config.json' with { type: 'json' }

export interface AppConfig {
  readonly retryLimit: number
  readonly apiTimeoutMs: number
  readonly maxBatch: number
}

function parseConfig(value: unknown): AppConfig {
  if (typeof value !== 'object' || value === null) {
    throw new Error('config.json must be an object')
  }

  const record = value as Record<string, unknown>
  const retryLimit = Number(record.retryLimit)
  const apiTimeoutMs = Number(record.apiTimeoutMs)
  const maxBatch = Number(record.maxBatch)

  if (!Number.isInteger(retryLimit) || retryLimit < 1) {
    throw new Error('config.json: retryLimit must be a positive integer')
  }
  if (!Number.isFinite(apiTimeoutMs) || apiTimeoutMs < 0) {
    throw new Error('config.json: apiTimeoutMs must be a non-negative number')
  }
  if (!Number.isInteger(maxBatch) || maxBatch < 1) {
    throw new Error('config.json: maxBatch must be a positive integer')
  }

  return { retryLimit, apiTimeoutMs, maxBatch }
}

export const config: AppConfig = parseConfig(raw)
```

Import `config` from the loader; do not read `config.json` directly in the
modules. A browser project that cannot use import attributes can build the
same object from a validated default export.

Keep secrets and credentials out of `config.json`. They belong in
environment variables or a vault. Keep constants tied to an algorithm or
domain in the code, such as `const DEGREES_TO_RADIANS = Math.PI / 180`.

One config file per project is the default. A module that has values only
it uses may have its own `config.json` next to it, read through the same
kind of typed loader.

### Detecting duplicated constants

Run the duplication scan before moving values into `config.json` or while
reviewing hand-written modules:

```sh
node <skill-dir>/scripts/config-duplication.mjs <project-dir>
node <skill-dir>/scripts/config-duplication.mjs <project-dir> --json
```

The CLI walks `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs`
files, skipping dependencies, build output, fixtures, tests, declaration
files, minified bundles and generated banners. It reports numeric and string
constants with the same value in two or more different files, including
arithmetic forms: `512 * 1024` and `524288` are the same value. Each finding
names the location, the duplicate it matches and a suggested lowerCamelCase
config key. The pure scanner and expression evaluator live in
`scripts/config-duplication/scan.mjs`, do not execute project code and never
double-report the same source span. The same check is surfaced as the
`config-duplication` audit warning in `dsh-plugin-standards`.

A finding is a warning, not a failure: the command exits `0` when the scan
completes, even with findings, and the rule does not fail on domain
constants. Values tied to an algorithm or domain, such as
`DEGREES_TO_RADIANS = Math.PI / 180`, error messages, text labels and trivial
values are ignored.

When a finding is real, move the shared limit or default into `config.json`,
keep a single typed loader, and leave algorithm and domain constants and
error messages in the code.

## config.ts and config.js

For configuration the user manages at runtime, use a typed configuration
module: `config.ts` in TypeScript or `config.js` in JavaScript. The module
declares the schema, defaults, validation and types. The host's settings,
profile or configuration layer supplies the user's values, validated once
before use. The user changes settings through that layer, never by editing
the module, and the module is not a second store.

In DSH plugins this pattern is supported and already used: plugins export the
`Config` schema from their `config.ts` or `config.js` module, the Host settings
service renders those fields and supplies the values, and volatile fields
apply without remounting the plugin. `dsh-plugin-standards` owns the settings
page and volatile-field rules. A nested feature `config.*` module that stores
that feature's own settings file is not the Host schema candidate and does
not need to export `Config`. A DSH plugin config module looks like this:

```typescript
// config.ts
import Schema from '@deepseek-ai/schemastery'

export const Config = Schema.object({
  refreshSeconds: Schema.number()
    .min(10)
    .max(3600)
    .default(60)
    .description('Panel refresh interval in seconds.')
    .volatile(),
})
```

On a schemastery number, `.step()` is resolve-time validation (a multiple-of
check), not just form metadata for rendering a control. Prefer a permissive
step where the value space is continuous: 1 for integer counts and for
millisecond timeouts. Before adding or tightening `.step()` on an existing
schema, audit the live profile values for off-step entries, because a
tightened step rejects previously valid hand-edited configs at resolve time.
Tightening an existing schema with a step therefore belongs in the changelog.

A project outside DSH uses the same split with its own schema validator and
settings layer: code declares and validates the shape, user values come from
the settings store, and `config.json` keeps only values that are not user
settings.

## Project layout

Group code by what it does. A small front-end project usually starts like
this:

```text
src/
  app/             # Routes and pages
  components/      # Reusable components
    ui/            # Generic interface pieces
    forms/         # Form components
    layouts/       # Page layouts
  hooks/           # Custom hooks
  lib/             # Utilities and clients
    api/           # API clients
    utils/         # Pure helpers
  types/           # Shared types
  styles/          # Global styles
```

The names follow the role of the file:

```text
components/Button.tsx        # PascalCase for components
hooks/useAuth.ts             # camelCase with the use prefix
lib/formatDate.ts            # camelCase for utilities
types/market.types.ts        # camelCase with the .types suffix
config.json                  # immutable, non-user-managed configuration
config.ts                    # user-managed configuration schema (or config.js)
AGENTS.md                    # folder function index
```

Match the project's existing layout when it differs. Do not create a second
convention inside the same repository.
