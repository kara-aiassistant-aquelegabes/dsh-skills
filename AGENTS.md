# dsh-skills

Public skill collection for DeepSeek Harness (DSH), maintained by Kara AI
Assistant with Gabriel Santos. Every file in this repository is written in
English. User-facing answers may be in any language.

## Layout

- `skills/<name>/SKILL.md`: one skill, discovered by the DSH loader when this
  repository's `skills/` directory is a configured skill root.
- `skills/<name>/references/`: guides loaded on demand from `SKILL.md`.
- `skills/<name>/scripts/`: deterministic helpers a skill can run.
- `skills/<name>/assets/`: copyable components or templates.
- `scripts/`: shared repository tooling.
- `test/`: offline tests for the shared tooling.
- `.github/ISSUE_TEMPLATE/skill-feedback.yml`: public feedback form for skill
  failures.

The DSH loader reads only direct children of a skill root. Keep each skill in
its own directory under `skills/` and never add flat `.md` skills to this
repository root.

## Skills index

| Skill | Path | Use when | Tools |
|---|---|---|---|
| `dsh-plugin-standards` | `skills/dsh-plugin-standards/SKILL.md` | Creating, editing, or reviewing browser UI or the Host half of a DSH plugin: TypeScript plugin scaffold, existing-code compliance, panel visibility scope, settings pages, category panels, grouped switches, selects, multi-selects, log viewers, sidebar panels, panel header actions, hide and show controls, translations, mobile and narrow-panel layout, narrow plugin context, host-service typing, and validating settings category panels on every plugin change. Works with `coding-standards`: loads it as the code baseline and combines the compliance pass | 14 references, 5 assets, 27 scripts |
| `coding-standards` | `skills/coding-standards/SKILL.md` | Starting a project or module, writing, reviewing, or refactoring code, or reviewing naming, immutability, error handling, file size, TypeScript, Python and PEP 8, Rust with the rust-skills companion, config.json and config.ts/config.js configuration rules, and per-folder AGENTS.md index conventions. Pairs with `dsh-plugin-standards` for DSH plugin browser UI | 8 references, 1 upstream note, 19 scripts |
| `rust-skills` | `skills/rust-skills/SKILL.md` | Editing, reviewing, or refactoring Rust code or Cargo.toml: ownership and borrowing, error handling, memory, unsafe code, API and trait design, async, serde, macros, performance, linting, documentation and tests. Pairs with `coding-standards` as the shared baseline | 268 rules, 1 reference, 1 upstream note, 1 hash manifest, 1 license |
| `dsh-self-update` | `skills/dsh-self-update/SKILL.md` | DSH has just been upgraded, restarted, or recreated and presets, sessions, plugins, models, compaction, schedules, or workspaces behave incorrectly; broken agent presets after restart, missing child plugin resolution, post-upgrade scan failures, session v3→v4 migration issues, workspace storage schema errors, incompatible third-party plugins that loaded but do not work | 1 reference, 1 script |

### dsh-plugin-standards tools

- `skills/dsh-plugin-standards/references/settings-pages.md`: slot
  registration, category tabs, field choices, layout, and persistence.
- `skills/dsh-plugin-standards/references/components.md`: usage contracts for
  native atoms and local components.
- `skills/dsh-plugin-standards/references/native-components.md`: curated index
  of native components relevant to these standards and how to find every
  native component in a DSH installation.
- `skills/dsh-plugin-standards/references/sidebar.md`: global sidebar page
  registration and the settings shortcut route in the top-right header.
- `skills/dsh-plugin-standards/references/panel-actions.md`: icon-only panel
  header actions, the side-by-side refresh and settings pair, and the hide and
  show controls.
- `skills/dsh-plugin-standards/references/i18n.md`: required locales and
  dictionary registration.
- `skills/dsh-plugin-standards/references/client-bundling.md`: lazy-CJS
  registration contract, externals, the client build helper, embedded defaults
  and `--emit-script`, `--check` in CI, package files for a built client bundle
  and the bundled client test harness.
- `skills/dsh-plugin-standards/references/form-schema.md`: form metadata
  contract and parity rules between the Host `Config` schema, client `FIELDS`,
  defaults, bounds, volatile paths and locale dictionaries.
- `skills/dsh-plugin-standards/references/plugin-audit.md`: one-pass compliance
  audit, the one-command compliance suite, their rules and source skills, JSON
  output and limits.
- `skills/dsh-plugin-standards/references/mobile-and-narrow-panels.md`:
  narrow-panel and mobile layout for `SegmentedTabs` and plugin pages: the
  640px container breakpoint, a wrapped grid of two or three columns, 44px
  touch targets, selected-state background and border with the indicator
  hidden, 12px page padding, native versus plugin-local ownership, and the
  manual review acceptance criteria at 360 CSS px.
- `skills/dsh-plugin-standards/scripts/build-client.mjs`: bundles a client
  entry with esbuild, wraps it in the module loader registration, verifies
  externals, compares bytes with `--check` and renders or writes a vendored
  copy with embedded defaults through `--emit-script`.
- `skills/dsh-plugin-standards/scripts/init-ts-plugin.mjs`: CLI that writes or
  checks the TypeScript plugin scaffold in client or `--host-only` mode, with
  optional `--no-committed-dist` prepare mode, merged `package.json` fields
  including `engines.dsh`, CI workflow, `.gitignore` dist entry and the
  starter client test pair emitted only when absent.
- `skills/dsh-plugin-standards/scripts/scaffold/templates.mjs`: canonical
  tsconfig, workflow and `package.json` constants and templates used by the
  scaffold, re-exporting the package helpers for existing imports.
- `skills/dsh-plugin-standards/scripts/scaffold/package.mjs`: pure
  `package.json` merge and validation helpers (`isRecord`, `isDistIgnored`,
  `packageUsesPrepare`, `packageDeclaresClient`, `resolvePackageId`,
  `stalePackageEntries`, `mergePackage`, `validatePackage`) shared by the
  scaffold and audit.
- `skills/dsh-plugin-standards/scripts/scaffold/client-test.mjs`: client entry
  primitive, slot registration and inject detection plus starter client test
  rendering for the scaffold.
- `skills/dsh-plugin-standards/scripts/scaffold/write.mjs`: scaffold write and
  check implementation: canonical file set, prepare mode detection, tracked
  dist warning and `writeScaffold`/`checkScaffold` results.
- `skills/dsh-plugin-standards/scripts/migrate-layout.mjs`: CLI that moves a
  JavaScript plugin into the TypeScript layout (`lib/` to `src/`,
  `client/src/` to `src/client/entry.ts`, sources and tests to `.ts`, root
  `client.js` removed, test imports repointed to `../dist/`) with `--dry-run`
  or `--write` (tracked-file plan, bounded worktree guard, `git mv`,
  specifier rewrites, `--include-scripts`, `--host-only` and
  `--no-committed-dist` passthrough, a hand-fix checklist), then delegates
  `init-ts-plugin.mjs --write`.
- `skills/dsh-plugin-standards/scripts/migrate/plan.mjs`: migration planning,
  tracked-file discovery, specifier and package script rewrites, checklist
  scan and `buildPlan` helpers for `migrate-layout.mjs`.
- `skills/dsh-plugin-standards/scripts/check-form-schema.mjs`: CLI that checks
  client form metadata against the Host `Config` schema and the four locale
  dictionaries.
- `skills/dsh-plugin-standards/scripts/form-schema/check.mjs`: pure rules for
  volatile paths, bounds, defaults, locale ids/keys and label keys.
- `skills/dsh-plugin-standards/scripts/form-schema/panels.mjs`: category
  panel rules for `TABS`, unique tab descriptors and `tab`/`category` mapping
  on every field descriptor.
- `skills/dsh-plugin-standards/scripts/form-schema/load.mjs`: imports the
  Config module, evaluates the client bundle and extracts metadata and
  dictionaries.
- `skills/dsh-plugin-standards/scripts/form-schema/stubs.mjs`: permissive
  `require` proxy, loader window double and client context double used to
  evaluate metadata offline.
- `skills/dsh-plugin-standards/scripts/audit-plugin.mjs`: CLI for the one-pass
  static compliance audit of a DSH plugin.
- `skills/dsh-plugin-standards/scripts/check-plugin.mjs`: CLI for the
  one-command compliance suite over a DSH plugin.
- `skills/dsh-plugin-standards/scripts/check-required-checks.mjs`: read-only
  CLI that compares workflow job contexts with branch protection required
  status checks on `development` and `main` and prints the handover PATCH
  commands on a mismatch.
- `skills/dsh-plugin-standards/scripts/check-required-checks/workflow.mjs`:
  workflow YAML job and node matrix parser that derives expected status check
  contexts.
- `skills/dsh-plugin-standards/scripts/check-required-checks/protection.mjs`:
  required-context fixture parsing, read-only `gh api` GET, context comparison
  and PATCH command formatting for branch protection.
- `skills/dsh-plugin-standards/scripts/check-plugin/run.mjs`: required-check
  matrix, child CLI execution and aggregation for the compliance suite.
- `skills/dsh-plugin-standards/scripts/check-plugin/invoke.mjs`: child process
  execution, environment error and JSON parsing helpers for the compliance
  suite.
- `skills/dsh-plugin-standards/scripts/check-plugin/format.mjs`: text output
  formatting for check lines, findings and summaries.
- `skills/dsh-plugin-standards/scripts/audit/check.mjs`: audit orchestrator
  with source length, `any` and `agents-index` rules.
- `skills/dsh-plugin-standards/scripts/audit/content.mjs`: locale ids, client
  controls and config split audit rules.
- `skills/dsh-plugin-standards/scripts/audit/warnings.mjs`: detached method
  cast and config duplication audit warning rules.
- `skills/dsh-plugin-standards/scripts/audit/files.mjs`: source discovery and
  config reader and settings slot finders used by the audit.
- `skills/dsh-plugin-standards/scripts/audit/text.mjs`: line counting and
  comment/literal/regex scanners for `any` and raw control detection.
- `skills/dsh-plugin-standards/scripts/audit/package.mjs`: package files/exports,
  lockfile links and committed `dist` freshness audit rules.
- `skills/dsh-plugin-standards/references/build-and-ci.md`: TypeScript layout,
  Host-only and client tsconfig roles, build paths, committed `dist/`, the
  `--no-committed-dist` prepare mode with pnpm allowlists and the release
  tarball alternative, dsh-web package patterns, package manifest with
  `engines.dsh`, protected-branch check-context migration, the
  `init-ts-plugin.mjs` scaffold and vendoring sync, CI steps, and lockfile
  hygiene.
- `skills/dsh-plugin-standards/references/live-reload.md`: upgrading a loaded
  plugin when `main` or `exports` changes, mount-record verification, host
  logger inspection, `ctx.logger` shape, and bridge cleanup.
- `skills/dsh-plugin-standards/references/host-services.md`: minimal
  `PluginContext` for `apply(ctx, rawConfig)`, typed `ctx.get` accessor, DSH
  0.3.0-rc.1 host service shapes, boundary casts and receiver-aware method
  calls, ambient declarations for untyped dependencies, receiver-dependent
  test doubles, and typing the context in tests.
- `skills/dsh-plugin-standards/references/host-testing.md`: bare Cordis
  composition for Host integration tests, `sessionProjections` stub, native
  `ToolRegistry` root, `SystemPrompt` and `ToolRuntime` boot, batch tool
  dispatch, and cleanup.
- `skills/dsh-plugin-standards/assets/searchable-select.js`: searchable
  single-select component built on the native `Menu`.
- `skills/dsh-plugin-standards/assets/searchable-multi-select.js`: searchable
  multi-select component built on the native `Input` and `Checkbox`.
- `skills/dsh-plugin-standards/assets/resizable-log.js`: read-only log viewer
  with vertical resize.
- `skills/dsh-plugin-standards/assets/open-plugin-settings.js`: opens the
  bundle settings page from a sidebar page and scrolls to the settings root.
- `skills/dsh-plugin-standards/assets/client-test-harness.ts`: offline harness
  for bundled plugin clients; evaluates `dist/client.js`, captures slot and
  locale registrations and renders component trees for assertions.

### coding-standards tools

- `skills/coding-standards/references/typescript-javascript.md`: naming,
  immutability, error handling, async code, type safety, comments and
  JSDoc.
- `skills/coding-standards/references/python.md`: PEP 8 and PEP 257
  conventions, Python naming, type annotations without `Any`, pytest,
  configuration and tooling.
- `skills/coding-standards/references/python-audit.md`: Python audit CLI,
  rules, JSON output, limits and helper files.
- `skills/coding-standards/references/react.md`: components, hooks, state,
  conditional rendering, memoization and lazy loading.
- `skills/coding-standards/references/api-design.md`: REST conventions,
  response shape, input validation and database queries.
- `skills/coding-standards/references/file-and-config.md`: splitting
  oversized files, `config.json` and `config.ts`/`config.js`, typed loaders,
  project layout and file names.
- `skills/coding-standards/references/agents-index.md`: per-folder
  `AGENTS.md` index generator, format, example and maintenance.
- `skills/coding-standards/references/testing-and-review.md`: test
  structure, hermetic executable and path fixtures, code smells and the
  review checklist.
- `skills/coding-standards/UPSTREAM.md`: source, pinned commit, license and
  what changed from the upstream skill.
- `skills/coding-standards/scripts/agents-index.mjs`: CLI that generates and
  checks per-folder `AGENTS.md` indexes from JavaScript, TypeScript, Python
  and Rust files; with `--write --fill-from-comments` it also inserts
  harvested one-line summaries for JavaScript and TypeScript functions
  missing one.
- `skills/coding-standards/scripts/agents-index/parse.mjs`: AST extraction of
  functions, line ranges, parameters and comment descriptions, plus harvest
  candidates from `@returns` text and detached comments.
- `skills/coding-standards/scripts/agents-index/markdown.mjs`: table
  rendering, escaping, description reuse and managed-block updates.
- `skills/coding-standards/scripts/agents-index/folder-links.mjs`: recursive
  root resolution and folder-index link maintenance and checks for root and
  ancestor `AGENTS.md` files.
- `skills/coding-standards/scripts/agents-index/threshold.mjs`: shared source
  extensions, ignored directories, line counting and folder threshold
  predicate for `agents-index` and the Python audit.
- `skills/coding-standards/scripts/agents-index/typescript.mjs`: TypeScript
  compiler resolution for `--typescript`, environment and sibling clones.
- `skills/coding-standards/scripts/agents-index/rust.mjs`: dependency-free
  Rust source scanner that extracts free functions, impl and trait methods,
  nested and module functions, doc-comment descriptions, parameters and line
  ranges for `AGENTS.md` indexes.
- `skills/coding-standards/scripts/agents-index/rust-lexer.mjs`: Rust lexer
  and structural delimiter validation that feeds the Rust index scanner,
  including comments, strings, raw strings and balanced delimiters.
- `skills/coding-standards/scripts/audit-python.mjs`: CLI for the static
  Python audit, with JSON output and exit codes.
- `skills/coding-standards/scripts/python-audit/check.mjs`: Python file
  discovery, 400-line ceiling and audit result aggregation.
- `skills/coding-standards/scripts/python-audit/index.mjs`: Python folder
  threshold and `agents-index.mjs` invocation.
- `skills/coding-standards/scripts/python/analyze.mjs`: Node wrapper that
  resolves Python and sends source text to the analyzer.
- `skills/coding-standards/scripts/python/analyze.py`: Python standard-library
  entry point that parses text and returns functions and findings.
- `skills/coding-standards/scripts/python/functions.py`: Python function
  extraction for `AGENTS.md` indexes.
- `skills/coding-standards/scripts/python/style.py`: PEP 8 and house-style
  findings for Python source.
- `skills/coding-standards/scripts/python/rules.py`: `Any`, exception,
  comparison, lambda and naming AST rules for Python source.
- `skills/coding-standards/scripts/jsdoc-to-ts.mjs`: CLI that rewrites
  the mechanical subset of JSDoc `@param`/`@returns` types as TypeScript
  annotations during a port, with `--dry-run`, `--check` and
  `--object-type`, and a punch list for the rest.
- `skills/coding-standards/scripts/config-duplication.mjs`: CLI that scans
  hand-written JavaScript and TypeScript files for duplicated numeric and
  string constants across files, including arithmetic forms such as
  `512 * 1024` and `524288`, with text or JSON output and a warning-only exit
  code.
- `skills/coding-standards/scripts/config-duplication/scan.mjs`: pure
  constant scanner, lexer and numeric expression evaluator grouped by value
  across source files.

### rust-skills tools

- `skills/rust-skills/rules/`: 268 rule files in 26 categories; `SKILL.md` is
  the index.
- `skills/rust-skills/references/pragmatic-rust-guidelines.md`: Microsoft
  Pragmatic Rust Guidelines crosswalk with adopted, covered, partial and not
  adopted status per guideline.
- `skills/rust-skills/UPSTREAM.md`: source, pinned commit, license, what
  changed and what was not vendored.
- `skills/rust-skills/UPSTREAM.sha256`: SHA-256 manifest for the 268 rules,
  the reference and the license text.
- `skills/rust-skills/LICENSE`: upstream MIT license text.

### dsh-self-update tools

- `skills/dsh-self-update/references/post-upgrade-scan.md`: detailed command
  checklist for every scan step (verify, probe presets/sessions, audit, plugin
  inventory, boot log, child resolution, headless profile, models, compaction,
  schedule/workspace storage) with expected outputs and triage tables built
  from the 0.3 and 0.4 incidents (nested cordis:group child rows, workflow/Ralph
  removal, timer service migration, session v3→v4 migration, workspace/storage
  v3 schema changes, pi-ai catalog changes, compatibility.json exact exemptions,
  rehydrate/CA verification, verify.mjs blind spot).
- `skills/dsh-self-update/scripts/record-run.mjs`: deterministic CLI that
  atomically increments a run counter, appends to an NDJSON ledger, supports
  `--runtime`, `--from`, `--state-dir`, `--json`, `--help`, with symlink-aware
  isMain guard using realpathSync and corrupt-ledger refusal.

## Shared tools

- `scripts/check-skills.mjs`: validates frontmatter, skill structure, required
  sections, relative links outside code blocks and inline code, tool
  references, index completeness, and the issue template.
- `test/check-skills.test.mjs`: offline tests for the validator.
- `test/components.test.mjs`: offline tests for the component filter helpers.
- `test/agents-index.test.mjs`: offline tests for the `AGENTS.md` index
  generator and its CLI.
- `test/agents-index-cli.test.mjs`: offline tests for TypeScript resolution
  and Python indexing from an installed skill copy.
- `test/agents-index-python.test.mjs`: offline tests for Python index
  extraction, comments, docstrings, decorators, parse errors and Python-only
  folders without TypeScript.
- `test/agents-index-rust.test.mjs`: offline tests for Rust index extraction,
  methods, traits, nested and module functions, doc comments, parse errors and
  Rust-only folders without TypeScript.
- `test/rust-skills.test.mjs`: offline tests for the vendored rust-skills
  hashes, rule structure and `SKILL.md` index parity.
- `test/audit-python.test.mjs`: offline tests for the Python audit rules, JSON
  shape, line length, `noqa`, no-execution and usage errors.
- `test/audit-python-index.test.mjs`: offline tests for the Python index rule,
  the 400-line ceiling, missing scripts and missing Python.
- `test/jsdoc-to-ts.test.mjs`: offline tests for the JSDoc-to-TypeScript
  converter: primitives, unions, optionals, `Object` mapping, arrow and
  method signatures, the punch list, dry-run and usage errors.
- `test/build-client.test.mjs`: offline tests for the client bundler wrapper,
  externals verification, `--check`, `--emit-script` and embedded defaults.
- `test/init-ts-plugin.test.mjs`: offline tests for the scaffold writer,
  package merge, `--check` problem rules, usage errors and the generated build
  script.
- `test/client-test-harness.test.mjs`: offline tests for the client test
  harness asset, its registration, hooks, traversal helpers and error paths.
- `test/check-form-schema.test.mjs`: offline tests for form parity rules, the
  validator CLI exit codes and usage errors.
- `test/form-schema-panels.test.mjs`: offline tests for `TABS` descriptors,
  `tab`/`category` mapping, missing tabs and unused panels.
- `test/form-schema-fixtures.mjs`: shared form-schema fixture builders, bundle
  emitters and temporary-directory cleanup used by the form-schema tests.
- `test/audit-plugin.test.mjs`: offline tests for the core plugin audit rules,
  JSON shape, `distFreshness`, git dist freshness and usage errors.
- `test/audit-client-panels.test.mjs`: offline tests for settings slots, client
  dictionaries, locale directory ids and tabpanel/aria wiring.
- `test/audit-plugin-fixtures.mjs`: shared audit fixture builders, run and git
  helpers and cleanup used by the audit tests.
- `test/audit-prepare-mode.test.mjs`: offline tests for prepare-mode package
  file checks, skipped dist freshness and tracked dist warnings.
- `test/audit-warnings.test.mjs`: offline tests for the detached method cast
  and config duplication warning rules.
- `test/audit-package.test.mjs`: offline tests for untracked, ignored and staged
  dist freshness status plus the lockfile links rule.
- `test/check-plugin.test.mjs`: offline tests for the compliance suite,
  required-check matrix, JSON shape, exit codes and options.
- `test/check-plugin-scaffold.test.mjs`: offline integration test for a
  scaffolded TypeScript client plugin through all four compliance checks and
  a broken `pretest` script.
- `test/check-required-checks.test.mjs`: offline tests for workflow context
  derivation, required-check comparison and PATCH command formatting.
- `test/config-duplication.test.mjs`: offline tests for the constant
  duplication scanner, arithmetic equivalence, noise filters and CLI output.
- `test/agents-index-folder-links.test.mjs`: offline tests for managed
  folder-index blocks, ancestor links, stale link checks and git root
  resolution.
- `test/migrate-layout.test.mjs`: offline tests for the layout migration
  codemod: dry-run immutability and checklist, git-mv write with scaffold
  delegation, idempotent second write, dirty-tree and usage exits.
- `test/migrate-layout-scripts.test.mjs`: offline tests for untracked scratch
  handling, tracked script conversion, package script rewrites and Host-only
  migration.
- `test/scaffold-host-only.test.mjs`: offline tests for Host-only scaffold
  files, package fields, auto-detection and check-plugin matrix.
- `test/scaffold-no-dist.test.mjs`: offline tests for prepare-mode scaffold,
  `.gitignore`, workflow variants, `engines.dsh`, tracked dist warnings and
  migrate passthrough.
- `test/self-update-run.test.mjs`: offline tests for the run counter CLI: first
  run returns `#1`, second chains `fromRuntime`, NDJSON lines, `--json` shape,
  `--help` usage, corrupt ledger refusal without overwrite, atomic write validity.
- `test/symlink-entrypoint.test.mjs`: offline tests that helper CLIs run
  through symlinked script and directory paths.
- `npm test`: runs the validator and the tests.

Run `npm install` once, then `npm test` before every commit or pull request.
The test suite needs Node 20 or newer and Python 3.10 or newer for the Python
helpers and tests.

## Rules for adding or changing a skill

- One directory per skill under `skills/`, named with kebab-case, matching the
  `name` in its `SKILL.md` frontmatter.
- The frontmatter description states only the triggering conditions. Do not
  summarize the workflow there.
- Every skill ends with a `## When this skill fails` section.
- Every file under `references/`, `scripts/`, and `assets/` is referenced from
  a markdown file in the same skill and listed in this file.
- Update `README.md` when a skill is added or its problem statement changes.
- Add a test under `test/` when a change is mechanical and can be checked
  offline.
- Use a new helper in `scripts/` only for a deterministic task the skill would
  otherwise repeat by hand. Use a new component in `assets/` only when no
  native DSH component covers the need.
- Reference another skill by its catalog name in backticks, never by a relative
  path between skill directories and never with `@`. Say whether it is required
  and what to do when it is missing.
- A change that touches shared code conventions and plugin browser UI updates
  `coding-standards` and `dsh-plugin-standards` in the same workflow and keeps
  the active edit task and compliance wording aligned.
- Keep skill files and repository docs in English.

## Skill maintenance loop

Every failed use of a skill from this repository feeds the next version.
Triggers are an error, a user correction, or a wrong tool call made while
following any skill in `skills/`.

When a trigger happens:

1. Capture the lesson. If `learning_log` is available, record one entry per
   distinct lesson before closing the task. Name the affected skill, the
   attempted action, the exact error or correction, the expected result, and
   the suggested change. Never include secrets or private data.
2. In a maintainer clone of this repository, update the affected skill in the
   same workflow. Change the guidance in `SKILL.md` or the relevant reference.
   If the failure exposed a missing deterministic capability, add or fix a tool
   in `scripts/`. If it exposed a missing component and no native atom covers
   the need, add the component in `assets/` and document its contract in
   `references/components.md`. Update this index, adjust or add a test when
   the change is mechanical, run `npm test`, and follow the issue and pull
   request flow in `CONTRIBUTING.md`.
3. Outside a maintainer clone, tell the user what failed and point them to the
   feedback form. Do not open a public issue without their consent and do not
   edit an installed copy of a skill silently.

Public reports arrive through
`.github/ISSUE_TEMPLATE/skill-feedback.yml`. Maintainers treat each accepted
issue as a trigger of the same loop.

## Validation

```sh
npm install
npm test
```
