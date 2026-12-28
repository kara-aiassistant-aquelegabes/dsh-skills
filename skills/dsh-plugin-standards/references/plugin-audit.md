# Plugin audit

`scripts/audit-plugin.mjs` runs the mechanical checks of this skill and
`coding-standards` in one pass over a DSH plugin. It reads source, metadata and
the git worktree; nothing in the plugin is executed and no file is modified.
`scripts/check-plugin.mjs` runs the full compliance suite in one command: the
audit plus the form schema, client bundle and TypeScript scaffold checks.

## Usage

```sh
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir>
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir> --json
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir> \
  --agents-index /path/to/dsh-skills/skills/coding-standards/scripts/agents-index.mjs
```

Options:

- `--json`: print `{ ok, problems, warnings, distFreshness, summary }`.
- `--agents-index <path>`: override the `agents-index.mjs` script path. The
  default is the sibling `coding-standards/scripts/agents-index.mjs` next to
  this skill.
- `--help`: usage and exit codes.

Problem lines use the format `file:line: rule (source-skill) message`:

```text
src/long.ts:401: source-file-length (coding-standards) file has 405 lines, above the 400-line ceiling
src/client/page.ts:5: client-controls (dsh-plugin-standards) raw <select> control; use native primitives from @deepseek-ai/dsh-client-ui-primitives/client
```

Warnings use the same shape on stderr with a `warning: ` prefix. `--json`
puts both lists in the object. Exit codes: `0` clean (warnings allowed), `1`
problems found, `2` usage error.

When there are no problems the text summary prints
`ok: no problems found (N source files)`, followed by `; dist freshness
verified` or `; dist freshness skipped` when a `dist/` directory exists and
the check ran or was skipped.

```json
{
  "ok": false,
  "problems": [
    {
      "file": "src/types.ts",
      "line": 2,
      "rule": "no-any",
      "skill": "coding-standards",
      "message": "uses any type (\": any\")"
    }
  ],
  "warnings": [],
  "distFreshness": {
    "status": "skipped",
    "message": "not inside a git worktree; skipped committed dist freshness check"
  },
  "summary": { "problems": 1, "files": 6 }
}
```

`summary.files` is the number of hand-written source and test files inspected.
`distFreshness.status` is `verified`, `dirty`, `skipped` or `absent`; `message`
explains a `dirty` or `skipped` result.

## Rules

| Rule | Source skill | Checks |
| --- | --- | --- |
| `source-file-length` | `coding-standards` | Hand-written source and test files above 400 physical lines. Includes `src`, `test`, `scripts` and client source; excludes `dist`, `build`, `coverage`, `vendor`, `node_modules`, `.git`, `.d.ts`, minified files, fixtures, snapshots and data files. A file is also excluded from this rule alone (it still counts in `summary.files`) when its leading comment block, within the first 10 lines and before the first code line, carries `@generated` or both a generated marker and a do-not-edit instruction, or when a plugin-local `scripts/build-client.mjs` names it as the literal `out` value of `EMBEDDED_DEFAULTS`. |
| `no-any` | `coding-standards` | `any` type usage in `src/` and `test/` (`: any`, `<any>`, `as any`, `any[]`, generic and union positions) after stripping comments, strings and template literals. |
| `agents-index` | `coding-standards` | Runs `agents-index.mjs --check --recursive` and reports its stdout/stderr; the threshold and drift live only in `agents-index.mjs`. A folder below the threshold is not reported. A missing `AGENTS.md` is `missing AGENTS.md; run agents-index.mjs --write --recursive`; a stale index is `AGENTS.md index is out of date; run agents-index.mjs --write --recursive`; missing descriptions and environment failures, including a missing TypeScript compiler, become actionable problems. |
| `locale-ids` | `dsh-plugin-standards` | Dictionaries from the built client bundle or `locale/*.json`: exact `en`, `pt`, `es`, `zh` ids (rejecting `pt-BR`, `zh-CN` and others), equal flattened key sets. When `locale/` exists its files are validated even if the client bundle also carries dictionaries. A client UI with no dictionaries anywhere is reported. |
| `client-controls` | `dsh-plugin-standards` | Client source has no raw `<select>`, `<button>` or `<input>` element or `h`/`create`/`createElement` factory for them, imports `@deepseek-ai/dsh-client-ui-primitives/client`, and uses the required native atoms when form metadata is available: `Switch` for boolean fields, `SegmentedTabs` plus `role="tabpanel"` and `aria-labelledby` wiring for two or more tabs, `createSearchableSelect` or `SearchableSelect` plus `Menu` for model fields, and `Input` or `SettingsValueField` for non-boolean fields. Missing metadata is a warning, not a problem. |
| `config-split` | `coding-standards` | When `config.json` exists, exactly one non-test source file reads or imports it. A `config.ts`/`config.js` module exporting `Config` is accepted at any depth. Without that export, a canonical module (plugin root or `src/config.*`) or a nested module declaring a schemastery-shaped schema under another name (imports schemastery, assigns `Schema.*`, or exports a schema-shaped object) is reported; another nested feature store module named `config.*` is silent. A registered settings slot (`plugins.bundle.config`, `plugins.row.config`, `settings.section`) with no module exporting `Config` anywhere is reported. |
| `config-duplication` | `coding-standards` | Warning, not a problem. Passes the discovered hand-written source files to the sibling `coding-standards/scripts/config-duplication/scan.mjs` scanner, which skips tests, fixtures, generated banners, declarations and minified files. A constant whose value appears in two or more different files is reported at each file and line with the value, the other `file:line` entries and a reminder to move shared limits or defaults to `config.json`. When the sibling scanner is not installed the rule adds one warning at `.` line 1 and the audit continues. |
| `detached-method-cast` | `dsh-plugin-standards` | Warning, not a problem. In non-test hand-written source files after stripping comments and literals, finds `const`/`let`/`var name = object.method as <function type>` where the cast is visibly a function type (`(...) => ...`, a parenthesized arrow type or `Function`) and the variable is invoked bare as `name(...)` in the same file. Optional chains on the object (`svc?.method`) count. A variable only called through `name.call(...)` or `name.bind(...)`, or never invoked bare, is ignored. The warning names the method chain, the variable and the cast declaration line. |
| `package-files` | `dsh-plugin-standards` | `package.json` `files` includes `dist` when `dist` exists or `main`/`exports` reference it, includes `config.json` when present, every exact `files` entry exists, and every `exports` target path exists or matches at least one file for wildcard targets. In prepare mode (non-empty `scripts.prepare` and a `.gitignore` that ignores `dist`), generated targets under `dist/` may be absent from disk: the `files` entry `dist`, exact `files` entries under `dist/`, exact `exports` targets under `dist/` and wildcard targets under `dist/` skip the existence check. The `files` requirement for `dist`, path escape checks, `config.json`, invalid JSON and all non-dist entries and targets are still checked. |
| `lockfile-links` | `dsh-plugin-standards` | `package-lock.json`, when present, must parse as JSON and must not contain local link entries (`"link": true`) or `resolved` paths with `..` segments under `packages` or `dependencies`. Each finding points at the lockfile line and tells how to regenerate the lockfile from clean `node_modules`. A missing lockfile is silent. |
| `dist-freshness` | `dsh-plugin-standards` | When `dist` exists and `package.json` references it through `main`, `types`, `exports` or `files`, every `dist` file must be tracked by git and match the working tree. Untracked or ignored files are problems with `dist file is not tracked by git; commit the build output`; modified, deleted, staged or added tracked files are problems with `committed dist differs from the working tree; run the build and commit dist (CI runs build and tests before audit)`. An untracked `dist` that the package does not reference, a missing git worktree and a failed git command are skipped with a warning. In prepare mode the check returns `{ status: "skipped", message: "dist is generated by prepare; skipped committed dist freshness check" }`; untracked dist files are not reported, and tracked files under `dist` become a warning at `dist` line 1 (`dist is tracked by git in prepare mode; run "git rm -r --cached dist" and commit the .gitignore change`), never a problem. |

## Limits

- All checks are static and lexical. `no-any` and `client-controls` use a
  comment and literal scanner, not a full TypeScript parser; a rare literal
  edge case can be misclassified.
- No browser render, visual check, typecheck or runtime behavior is validated.
  Use the client tests and the form parity check for runtime behavior.
- Mobile layout and tab wrapping are not checked mechanically: no rule renders
  a page at 360 CSS px, counts wrapped tab columns or measures touch targets.
  Verify them against the manual acceptance criteria in
  [mobile-and-narrow-panels.md](mobile-and-narrow-panels.md).
- `client-controls` native atom checks run only when a built client bundle
  provides `FIELDS`/`TABS` metadata. Without a bundle they become a warning.
  The settings panel metadata rules (`tabs-missing`, `tab-shape`,
  `tab-unused`, `field-category`) live in `check-form-schema.mjs` and fail
  the required `form-schema` check for any plugin with a browser client.
- `agents-index` needs the TypeScript compiler API resolvable from the plugin,
  the working directory or a dsh-skills checkout; when it is missing, the
  audit reports one actionable problem instead of crashing.
- `dist-freshness` proves the committed output matches the working tree only
  after the build and tests have run. Run the build first, for example
  `npm test` or `npm run build`, then run the audit in CI before committing or
  diffing. It reports tracked changes and, when `package.json` references
  `dist`, untracked or ignored files. A missing worktree or failed git command
  leaves `distFreshness.status` at `skipped` with a warning. In prepare mode
  the rule skips the committed freshness check entirely and only warns when
  `dist` is still tracked; it does not verify generated output. Run
  `npm run build` or `npm test` before `scripts/check-plugin.mjs` in that
  mode, because `form-schema` and `client-bundle` still read `dist/`.
- `lockfile-links` parses the lockfile as JSON and uses a raw text search for
  the approximate line. It does not validate registry versions or integrity
  hashes.
- `config-split` recognizes imports, `require`, `new URL('...config.json')` and
  `readFileSync`/`readFile` calls. A loader that builds the path indirectly is
  not detected.
- `detached-method-cast` is lexical: it matches `const`/`let`/`var`
  declarations cast to a visibly function type and a bare `name(...)` call in
  the same non-test source file. It does not catch inline
  `(svc.method as ...)(...)` casts, type aliases that hide the function shape,
  or a bare call in another file.
- `config-duplication` is warning-only and heuristic. It relies on a tunable
  name vocabulary to tell limits from domain constants, evaluates arithmetic
  equivalence only for pure numeric literals (for example `512 * 1024` equals
  `524288`), and skips trivial values, messages and domain constants. A
  missing sibling scanner becomes a warning and never fails the audit.
- The audit and the compliance suite do not check GitHub branch protection
  required status checks. After changing a workflow job name or matrix, run
  `scripts/check-required-checks.mjs <owner>/<repo>` and follow the Protected
  branches and check-context migration section in
  [build-and-ci.md](build-and-ci.md).

## One-command compliance suite

`scripts/check-plugin.mjs` runs the suite over one plugin directory:

```sh
node <skill-dir>/scripts/check-plugin.mjs <plugin-dir>
node <skill-dir>/scripts/check-plugin.mjs <plugin-dir> --json
node <skill-dir>/scripts/check-plugin.mjs <plugin-dir> \
  --config dist/config.js --fields test/metadata.mjs --locales test/locales.mjs
```

Checks run in this order: `audit`, `form-schema`, `client-bundle`, `scaffold`.
The audit check runs the full audit in process, so `agents-index` and
`lockfile-links` are part of it. The other checks invoke their sibling CLI with
`--json` and parse the result. `build-client --check` builds in memory and
compares bytes; it never writes to `dist/` or anywhere else in the plugin.

Options:

- `--json`: print `{ ok, checks, problems, warnings, summary }`.
- `--agents-index <path>`: override the `agents-index.mjs` script path for the
  audit.
- `--config <path>`, `--client <path>`, `--fields <module>`, `--locales <module>`:
  pass through to `check-form-schema.mjs`; relative paths resolve against the
  plugin directory.
- `--entry <file>`, `--out <file>`, `--id <package-id>`: pass through to the
  client bundle check. Defaults are `src/client/entry.ts`, `dist/client.js` and
  the `package.json` name; relative paths resolve against the plugin directory.
- `--help`: usage and exit codes.

Required-check matrix:

| Check | Required when | Command | Failure behavior |
| --- | --- | --- | --- |
| `audit` | Always | in-process `auditPlugin()` | Problems fail the check; includes `agents-index` and `lockfile-links`. |
| `form-schema` | `package.json` declares `dsh.client` or `exports["./client"]`, or `dist/client.js`/`client.js` exists | `check-form-schema.mjs --json` with the forwarded options | Exit `1` problems fail the check. Exit `2` becomes a `required-check-skipped` problem on a required check; on an optional check it is a skip with the reason. |
| `client-bundle` | `src/client/entry.ts` exists or `--entry` is given | `build-client.mjs --check` with resolved entry, out and id | Exit `1` fails with `client-bundle-stale` at the output path. Exit `2` is an environment error and makes the suite exit `2`. A declared client with no entry and no `dist/client.js` bundle fails with `required-check-skipped`. Hand-written `client.js` or pre-built `dist/client.js` without an entry skips as optional. |
| `scaffold` | Any root `tsconfig*.json` exists, `src/client/entry.ts` exists, or `package.json` declares a client (`dsh.client` or `exports["./client"]`) | `init-ts-plugin.mjs <plugin-dir> --check --json`, adding `--host-only` when the package declares no client and no client entry exists | Exit `1` problems fail the check. Exit `2` is an environment error and makes the suite exit `2`. A missing helper is a failed required check with `required-check-skipped`. |

Optional checks that do not apply are skipped with a reason. A required check
that cannot run (required skip or load error) produces a
`{ rule: "required-check-skipped", message }` problem in that check and in the
flattened problems list; the suite reports `ok: false`.

For a Host-only plugin (no `dsh.client`, no `exports["./client"]`, no
`src/client/entry.ts`) the scaffold check runs in Host-only mode and passes
when the three root tsconfig files, the workflow and the Host-only
`package.json` fields match. A clean Host-only run reports `audit` passed,
`form-schema` skipped (`package declares no browser client and no client
bundle exists`), `client-bundle` skipped (`no client entry or bundle`) and
`scaffold` passed.

For a prepare-built plugin (`init-ts-plugin.mjs --no-committed-dist`, alone
or with `--host-only`) the scaffold check validates `scripts.prepare`
`npm run build`, `.gitignore` ignoring `dist` and the no-dist workflow without
an extra flag: `init-ts-plugin.mjs --check` auto-detects prepare mode when
`scripts.prepare` and the dist ignore are both present, and reports the
missing piece when only one signal exists. The audit accepts generated dist
targets that are absent from disk and returns `distFreshness.status`
`skipped` with `dist is generated by prepare; skipped committed dist
freshness check`; tracked `dist` files add a warning, not a problem.
`form-schema` and `client-bundle` still need a built `dist/`, so run
`npm run build` or `npm test` (whose `pretest` builds) before
`scripts/check-plugin.mjs`. The audit alone does not fail `package-files` for
missing generated dist targets on a fresh checkout.

JSON shape:

```json
{
  "ok": false,
  "checks": [
    {
      "name": "audit",
      "required": true,
      "status": "failed",
      "problems": [
        {
          "file": "dist/index.js",
          "line": 1,
          "rule": "dist-freshness",
          "skill": "dsh-plugin-standards",
          "message": "dist file is not tracked by git; commit the build output"
        }
      ],
      "warnings": [],
      "distFreshness": { "status": "dirty", "message": "dist is not tracked by git" },
      "summary": { "problems": 1, "files": 5 }
    },
    { "name": "form-schema", "required": true, "status": "passed", "problems": [], "warnings": [] },
    {
      "name": "client-bundle",
      "required": false,
      "status": "skipped",
      "reason": "pre-built dist/client.js without a TypeScript entry; client bundle check not applicable",
      "problems": [],
      "warnings": []
    },
    {
      "name": "scaffold",
      "required": false,
      "status": "skipped",
      "reason": "no tsconfig*.json and no TypeScript client entry",
      "problems": [],
      "warnings": []
    }
  ],
  "problems": [
    {
      "check": "audit",
      "file": "dist/index.js",
      "line": 1,
      "rule": "dist-freshness",
      "skill": "dsh-plugin-standards",
      "message": "dist file is not tracked by git; commit the build output"
    }
  ],
  "warnings": [],
  "summary": { "checks": 4, "passed": 1, "failed": 1, "skipped": 2, "problems": 1, "warnings": 0 }
}
```

Each check carries `name`, `required`, `status` (`passed`, `failed` or
`skipped`), `reason` when skipped, `problems` and `warnings`. The audit check
also carries `distFreshness` and `summary`. The top-level `problems` and
`warnings` flatten every check finding with a `check` field plus its native
fields. `ok` is `false` when any check fails or a required check is skipped.

Text output prints one line per check (`audit: ok (N source files); dist
freshness verified`, skipped lines with their reason), one detail line per
problem, warnings on stderr with a `warning:` prefix, and a final summary:

```text
audit: failed (1 problem(s))
form-schema: ok
client-bundle: skipped (pre-built dist/client.js without a TypeScript entry; client bundle check not applicable)
scaffold: skipped (no tsconfig*.json and no TypeScript client entry)
audit: dist/index.js:1: dist-freshness (dsh-plugin-standards) dist file is not tracked by git; commit the build output
1 problem(s) found; 1 check(s) failed
```

Exit codes: `0` clean, `1` problems found or a required check skipped, `2`
usage or environment error (for example missing esbuild for the client bundle
or an `init-ts-plugin` environment error).

## Running from both skills

`dsh-plugin-standards` owns the browser UI and packaging rules; it layers on
`coding-standards`. The audit reports both source skills in every line so one
run covers the mechanical checks of both:

```sh
# From a dsh-skills checkout, against any plugin directory
node skills/dsh-plugin-standards/scripts/audit-plugin.mjs /path/to/plugin

# The full compliance suite in one command
node skills/dsh-plugin-standards/scripts/check-plugin.mjs /path/to/plugin

# The agents-index step it calls, runnable on its own
node skills/coding-standards/scripts/agents-index.mjs /path/to/plugin --check --recursive
```

Start from `dsh-plugin-standards` for plugin browser work and load
`coding-standards` as the baseline. The audit complements those guides; it
does not replace the reading pass for panel visibility, layout or product
choices.

## Files

- `scripts/audit-plugin.mjs`: CLI and option parsing.
- `scripts/audit/check.mjs`: orchestrator, source length, `any`, and
  `agents-index` rules.
- `scripts/audit/files.mjs`: source discovery and finders for config readers
  and settings slots.
- `scripts/audit/text.mjs`: line counting and lexical scanners that strip
  comments, strings, template literals and regex literals for `any` and raw
  control detection.
- `scripts/audit/content.mjs`: locale ids, client controls and config split
  rules.
- `scripts/audit/warnings.mjs`: detached method cast and config duplication
  warning rules.
- `scripts/audit/package.mjs`: package files/exports, lockfile links and dist
  freshness rules.
- `scripts/check-plugin.mjs`: CLI and option parsing for the one-command
  compliance suite.
- `scripts/check-plugin/run.mjs`: required-check matrix, check execution and
  aggregation of problems, warnings and summary.
- `scripts/check-plugin/invoke.mjs`: child process execution, environment
  error and JSON parsing helpers.
- `scripts/check-plugin/format.mjs`: text output formatting for check lines,
  findings and summaries.
- `scripts/check-required-checks.mjs`: read-only CLI, option parsing and usage
  for the workflow context and branch protection check.
- `scripts/check-required-checks/workflow.mjs`: workflow YAML job and node
  matrix parser that derives expected status check contexts.
- `scripts/check-required-checks/protection.mjs`: required-context fixture
  parsing, read-only `gh api` GET, context comparison and PATCH command
  formatting.
- `scripts/form-schema/load.mjs`: bundle evaluation and locale loading shared
  with [form-schema.md](form-schema.md).
- `scripts/form-schema/panels.mjs`: category panel rules for `TABS` and the
  `tab`/`category` mapping on every field descriptor.
- `scripts/scaffold/templates.mjs`: canonical tsconfig, workflow and package
  constants used by the scaffold.
- `scripts/scaffold/package.mjs`: pure `package.json` merge and validation
  helpers shared by the scaffold and audit.
- `scripts/scaffold/client-test.mjs`: client entry detection and starter
  client test rendering for the scaffold.
- `scripts/scaffold/write.mjs`: scaffold write and check implementation.
- `scripts/migrate/plan.mjs`: migration planning, tracked-file and rewrite
  helpers for `migrate-layout.mjs`.
