# Plugin audit

`scripts/audit-plugin.mjs` runs the mechanical checks of this skill and
`coding-standards` in one pass over a DSH plugin. It reads source, metadata and
the git worktree; nothing in the plugin is executed and no file is modified.

## Usage

```sh
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir>
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir> --json
node <skill-dir>/scripts/audit-plugin.mjs <plugin-dir> \
  --agents-index /path/to/dsh-skills/skills/coding-standards/scripts/agents-index.mjs
```

Options:

- `--json`: print `{ ok, problems, warnings, summary }`.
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
  "summary": { "problems": 1, "files": 6 }
}
```

`summary.files` is the number of hand-written source and test files inspected.

## Rules

| Rule | Source skill | Checks |
| --- | --- | --- |
| `source-file-length` | `coding-standards` | Hand-written source and test files above 400 physical lines. Includes `src`, `test`, `scripts` and client source; excludes `dist`, `build`, `coverage`, `vendor`, `node_modules`, `.git`, `.d.ts`, minified files, fixtures, snapshots and data files. |
| `no-any` | `coding-standards` | `any` type usage in `src/` and `test/` (`: any`, `<any>`, `as any`, `any[]`, generic and union positions) after stripping comments, strings and template literals. |
| `agents-index` | `coding-standards` | Runs `agents-index.mjs --check --recursive` and reports its stdout/stderr; the threshold and drift live only in `agents-index.mjs`. A folder below the threshold is not reported. A missing `AGENTS.md` is `missing AGENTS.md; run agents-index.mjs --write --recursive`; a stale index is `AGENTS.md index is out of date; run agents-index.mjs --write --recursive`; missing descriptions and environment failures, including a missing TypeScript compiler, become actionable problems. |
| `locale-ids` | `dsh-plugin-standards` | Dictionaries from the built client bundle or `locale/*.json`: exact `en`, `pt`, `es`, `zh` ids (rejecting `pt-BR`, `zh-CN` and others), equal flattened key sets. When `locale/` exists its files are validated even if the client bundle also carries dictionaries. A client UI with no dictionaries anywhere is reported. |
| `client-controls` | `dsh-plugin-standards` | Client source has no raw `<select>`, `<button>` or `<input>` element or `h`/`create`/`createElement` factory for them, imports `@deepseek-ai/dsh-client-ui-primitives/client`, and uses the required native atoms when form metadata is available: `Switch` for boolean fields, `SegmentedTabs` for two or more tabs, `createSearchableSelect` or `SearchableSelect` plus `Menu` for model fields, and `Input` or `SettingsValueField` for non-boolean fields. Missing metadata is a warning, not a problem. |
| `config-split` | `coding-standards` | When `config.json` exists, exactly one non-test source file reads or imports it; `config.ts`/`config.js` exports `Config` as a named export; a registered settings slot (`plugins.bundle.config`, `plugins.row.config`, `settings.section`) without a Config module is reported. |
| `package-files` | `dsh-plugin-standards` | `package.json` `files` includes `dist` when `dist` exists or `main`/`exports` reference it, includes `config.json` when present, every exact `files` entry exists, and every `exports` target path exists or matches at least one file for wildcard targets. |
| `dist-freshness` | `dsh-plugin-standards` | When `dist` exists and is tracked by git, `git diff --exit-code -- dist` must be clean; dirty files are reported. Outside a git worktree, or when `dist` is untracked, the rule is skipped with a warning. |

## Limits

- All checks are static and lexical. `no-any` and `client-controls` use a
  comment and literal scanner, not a full TypeScript parser; a rare literal
  edge case can be misclassified.
- No browser render, visual check, typecheck or runtime behavior is validated.
  Use the client tests and the form parity check for runtime behavior.
- `client-controls` native atom checks run only when a built client bundle
  provides `FIELDS`/`TABS` metadata. Without a bundle they become a warning.
- `agents-index` needs the TypeScript compiler API resolvable from the plugin,
  the working directory or a dsh-skills checkout; when it is missing, the
  audit reports one actionable problem instead of crashing.
- `dist-freshness` proves the committed output matches the working tree only
  after the build and tests have run. Run the build first, for example
  `npm test` or `npm run build`, then run the audit in CI before committing or
  diffing. The git diff covers tracked files; add new `dist` files to git
  before relying on it.
- `config-split` recognizes imports, `require`, `new URL('...config.json')` and
  `readFileSync`/`readFile` calls. A loader that builds the path indirectly is
  not detected.

## Running from both skills

`dsh-plugin-standards` owns the browser UI and packaging rules; it layers on
`coding-standards`. The audit reports both source skills in every line so one
run covers the mechanical checks of both:

```sh
# From a dsh-skills checkout, against any plugin directory
node skills/dsh-plugin-standards/scripts/audit-plugin.mjs /path/to/plugin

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
- `scripts/audit/package.mjs`: package files/exports and dist freshness rules.
- `scripts/form-schema/load.mjs`: bundle evaluation and locale loading shared
  with [form-schema.md](form-schema.md).
