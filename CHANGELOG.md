# Changelog

## 0.16.0 - 2026-12-28

### Added

- Category panel validation in `dsh-plugin-standards`: settings pages with
  two or more categories must export `TABS` with unique `value` values and
  non-empty `labelKey`, `id` and `panelId`; every `FIELDS` descriptor must map
  to a declared tab through `tab` or `category`, and every declared tab must
  have a field. `scripts/check-form-schema.mjs` reports `tabs-missing`,
  `tab-shape`, `tab-unused` and `field-category` through the new
  `scripts/form-schema/panels.mjs` module, keeping `check.mjs` below the file
  length ceiling.
- The audit `client-controls` rule now also requires `role="tabpanel"` and
  `aria-labelledby` wiring in client source when metadata declares two or more
  tabs.
- `dsh-plugin-standards` now requires every active edit task on a plugin,
  whatever files it touches, to validate the settings category panels and to
  migrate an off-standard settings page in the same change. The root house
  rules in `/root/.dsh/AGENTS.md` carry the same gate.

### Changed

- Documented the panel metadata contract and validation rules in
  `settings-pages.md`, `form-schema.md` and `plugin-audit.md`; the
  `dsh-self-improvement` settings page remains the reference implementation
  and was not modified.
- Added offline tests for tab shape, missing tabs, unknown categories,
  conflicting `tab`/`category` values, unused tabs, single-category pages and
  missing tabpanel/aria wiring; updated existing fixtures to carry tab ids and
  panel ids.

## 0.15.0 - 2026-12-27

### Added

- `rust-skills` skill: 268 Rust rules in 26 categories vendored from
  `leonardomso/rust-skills` at commit
  `0e94a9e517cb2539bfd30694f5d785f610c27374` with `SKILL.md`, `rules/`,
  `references/pragmatic-rust-guidelines.md`, MIT `LICENSE`, `UPSTREAM.md`
  provenance and `UPSTREAM.sha256` file hashes. House edits: the
  `coding-standards` companion section, the pragmatic guidelines link, removal
  of the raw.githubusercontent fallback and `## When this skill fails`.
- `coding-standards` documents Rust through the `rust-skills` companion and
  the AGENTS.md index generator indexes `.rs` files through the
  dependency-free `scripts/agents-index/rust-lexer.mjs` and `rust.mjs`:
  free functions, impl and trait methods, nested and module functions,
  doc-comment descriptions, parameters and line ranges. `target/` is ignored,
  Rust-only folders need no TypeScript, and `--fill-from-comments` does not
  rewrite Rust.
- `check-skills.mjs` ignores Markdown links inside code spans and fenced
  blocks, required by the vendored rule examples.
- Offline tests `test/rust-skills.test.mjs` and
  `test/agents-index-rust.test.mjs` cover the vendored hashes and rule
  structure and the Rust index parser.

## 0.14.2 - 2026-12-27

### Fixed

- Documented that a restart from the plugin market writes the active boot log to
  `/tmp/dsh-market-restart-*.out.log` and leaves `/app/.dsh-web.log` stale with an
  invalid launch token. `verify.mjs` and `probe.mjs` select the newest active log
  (`DSH_WEB_LOG` / `DSH_PROBE_LOG` override).
- Added the stale boot-log row to the failure catalog.

## 0.14.1 - 2026-12-27

### Fixed

- `dsh-self-update` now documents the optional `(from <previous>)` suffix of
  `record-run.mjs` and that `--from` defaults to the previous `lastRuntime`.
- The scan reference records that `audit.mjs` always writes a report through
  `--out`, and corrects the schedule storage note: the tasks in this container
  are rrule-only records with no `target`, `workspaceId`, or `sessionId` field.
- Added the warning that `/app/.dsh-web.log` carries the single-use launch
  token, which must never be pasted or echoed, and gave the full paths to the
  plugin-governance `layout.mjs` and `sync.mjs` checks.
- Clarified that a `compatibility.json` exemption must name the installed or
  pinned plugin version and the exact runtime version.

## 0.14.0 - 2026-12-27

### Added

- `dsh-self-update`: post-upgrade diagnostic skill for DSH after upgrade,
  restart, or recreate. Covers presets, sessions, plugins, models, compaction,
  schedules, workspace storage, and third-party compatibility issues. Includes
  an auto-incrementing run counter (`scripts/record-run.mjs`), detailed scan
  checklist (`references/post-upgrade-scan.md`) with triage tables built from
  the 0.3 and 0.4 incidents (nested cordis:group child rows, workflow/Ralph
  removal, timer service migration to `std:timer`, session v3→v4 migration,
  workspace/storage v3 schema changes, pi-ai catalog model removals,
  compatibility.json exact exemptions, rehydrate/CA verification, verify.mjs
  blind spot). The skill loads `dsh-upgrade-plugin` and `dsh-doc` by catalog
  name, uses Agent Teams for parallelized fix phases with disjoint write scopes,
  and ends with a `## When this skill fails` section covering every known
  failure mode and remediation.

## 0.13.0 - 2026-12-23

### Added

- `dsh-plugin-standards/references/mobile-and-narrow-panels.md` defines the
  mobile and narrow-panel standard for `SegmentedTabs` and plugin pages with
  six required behaviors: narrow-width layout with a 640px container
  breakpoint and a wrapped two or three column grid or horizontal scroll
  alternative, no label overlap through min-width and wrapping rules, 44px
  touch targets, a selected-state background and border with the indicator
  hidden, 12px page padding, and the same rules for settings pages and local
  subnavs. Manual review acceptance criteria at 360 CSS px are included.
- Native versus plugin-local ownership is documented: DSH 0.3.0-rc.1
  `SegmentedTabs` ships no narrow mode, so a plugin-local scoped CSS wrapper
  is required until upstream provides one. `AGENTS.md` and `README.md` index
  the new reference.

## 0.12.0 - 2026-12-22

### Added

- `init-ts-plugin.mjs` and `migrate-layout.mjs` gain `--host-only`: three
  tsconfig files, no client `./client` export, no `dsh.client`, no
  `scripts/build-client.mjs`, no starter client tests and no `@types/react`
  or `esbuild` pins, with Host-only build, typecheck, pretest and test
  scripts; `--check` auto-detects Host-only plugins with root tsconfigs, and
  `check-plugin.mjs` validates the Host-only scaffold with the expected
  skipped client checks.
- `init-ts-plugin.mjs` and `migrate-layout.mjs` gain `--no-committed-dist`:
  `prepare: "npm run build"`, a `dist/` entry in `.gitignore`, the
  `dist`-less workflow variant and prepare-mode detection in `--check`; the
  scaffold warns when `dist` is still tracked, and `migrate-layout.mjs`
  accepts both new flags with a tracked-file plan.
- The canonical package manifest now carries `engines.dsh` (`>=0.3.0-rc.1`),
  merged when absent and required by `validatePackage`; `build-and-ci.md`
  documents the dsh-web package patterns (uncommitted build output, prepare
  installs, pnpm `onlyBuiltDependencies`/`allowBuilds`, release tarballs,
  host-only packages, `engines.dsh` versus `dsh.engines.dsh`) and marks what
  is adopted or not adopted here.
- `audit-plugin.mjs` accepts prepare mode: generated `dist` targets are not
  required on disk, committed dist freshness is skipped with a message, and
  tracked `dist` files become a warning.
- `scripts/check-required-checks.mjs` (with `workflow.mjs` and `protection.mjs`)
  reads a workflow and branch protection read-only, compares required status
  check contexts and prints the handover `PATCH` commands; `build-and-ci.md`
  documents the Node 22/24 matrix to `test` context migration, the `PUT` 404
  trap and the administrator handover rule.
- `references/host-testing.md` documents a bare Cordis composition with
  `SystemPrompt`, `ToolRuntime`, a `sessionProjections` stub, a native
  registry root, batch dispatch and cleanup; `host-services.md` gains
  receiver-aware method-call rules (cast-to-function-type detaches `this`)
  and the requirement for receiver-dependent host-service doubles.
- `coding-standards` ships `scripts/config-duplication.mjs` and
  `scripts/config-duplication/scan.mjs`, a warning-only scanner for numeric
  and string constants duplicated across source files, including arithmetic
  equivalents such as `512 * 1024` and `524288`; the plugin audit surfaces
  it as `config-duplication`, and `file-and-config.md` documents the workflow.
- `agents-index.mjs` recursive mode maintains a `folder-indexes` managed
  block in root and ancestor `AGENTS.md` files and `--check` fails on missing
  links or stale blocks, keeping new folder indexes reachable from root
  navigation.
- `settings-pages.md` documents Schemastery default materialization on partial
  Config entries (`z.object` filling absent arrays before the normalizer) and
  the `z.dict`/`z.union` pattern for entries that merge over defaults;
  `testing-and-review.md` adds hermetic executable and path fixture rules with
  the symlinked-python CI failure example.

### Fixed

- Every helper CLI runs when invoked through a symlinked script or directory
  path by comparing real paths in the entry guard instead of the raw
  `process.argv[1]` path.
- `migrate-layout.mjs` builds its plan from tracked files, keeps untracked
  scratch outside owned paths out of moves and the clean-worktree guard, names
  blocking untracked files, lists tracked `scripts/*.mjs` files in the
  checklist, and converts them with package script rewrites under
  `--include-scripts`.
- `audit-plugin.mjs` warns on a host-service method cast to a function type
  and invoked without its receiver (`detached-method-cast`).
- The scaffold and migration scripts stay within the 400-line ceiling by
  splitting package manifest helpers, client test rendering, scaffold
  write/check and migration planning into focused modules; the JSDoc
  converter keeps its compact entry guard.

## 0.11.0 - 2026-12-20

### Added

- `dsh-plugin-standards/scripts/migrate-layout.mjs` ports a living
  JavaScript plugin to the TypeScript scaffold layout: `lib/` to `src/`,
  `client/src/` to `src/client/entry.ts`, sources and tests to `.ts`, root
  `client.js` removed, test imports repointed to `../dist/`, then delegates
  to `init-ts-plugin --write`. `--dry-run` prints the plan plus the checklist
  of items automation cannot safely rewrite; `--write` requires a clean git
  tree when moves are pending and is idempotent afterwards.
- `coding-standards/scripts/jsdoc-to-ts.mjs` converts the mechanical subset
  of JSDoc `@param`/`@returns` types (primitives, arrays, literal unions,
  optionals; `Object` to `Record<string, unknown>` or `--object-type`) into
  TypeScript signatures by AST-position edits, with `--dry-run`, `--check`
  and a punch-list for everything it will not guess.
- `agents-index.mjs --write --fill-from-comments` harvests one-line function
  summaries from `@returns` text and detached comment blocks above missing
  declarations, inserts them above the declaration and lists what it cannot
  derive; `--check` semantics are unchanged.
- `init-ts-plugin.mjs --write` emits a starter client test pair
  (`test/client-harness.ts` byte copy plus `test/client.test.ts`, only when
  absent) with primitive names detected from the entry's primitives import,
  and the client test harness slot types now admit `id` alongside `key`.
- New offline tests cover the migration codemod (dry-run immutability,
  git-mv write with scaffold delegation, idempotence, dirty-tree refusal),
  the JSDoc converter, the agents-index harvest, the starter emission and
  the audit and scaffold fixes below.

### Fixed

- The scaffold merge prunes exact stale `lib`/`client.js` entries from
  `package.json` `files`, warns by name about scripts referencing missing
  literal targets or `*.test.mjs` globs (entries preserved, a valid
  `scripts.test` untouched), reports both in text and `--json` output, and
  `validatePackage` flags known stale entries so `--check` no longer passes
  silently.
- The audit `config-split` rule no longer flags nested feature store modules
  named `config.*`: only canonical modules and nested schema-shaped modules
  without a `Config` export are problems, and a nested store no longer masks
  a missing schema. `source-file-length` now skips the length problem for
  files with a generated/do-not-edit leading banner and for the literal
  `EMBEDDED_DEFAULTS.out` of a plugin-local build script.
- `build-and-ci.md` corrects the Node 24 type-stripping guidance: stripping
  resolves neither `.js` specifiers nor extensionless imports to `.ts`
  files, host tests import the compiled `dist/`, client tests drive the
  bundle, and the `.js`-specifier (TS2835) and ambient declaration triple-slash
  (TS2307) follow-ons are documented.
- `SKILL.md` and `settings-pages.md` state the hidden `FIELDS` requirement
  for custom settings blocks unconditionally (inventory method, `TABS`, all
  four locales, failure names), and both skills document that schema
  `.step()` is enforced at resolve time with permissive-step guidance.

## 0.10.1 - 2026-12-18

### Fixed

- The `dsh-plugin-standards` `SKILL.md` frontmatter description no longer
  contains an unquoted colon-space, which made the DSH YAML loader reject the
  skill and hide it from the catalog. The description is also shortened to fit
  the catalog cap.
- `scripts/check-skills.mjs` rejects unquoted `: ` and trailing `:` in skill
  frontmatter values, with regression tests for unquoted and quoted values.

## 0.10.0 - 2026-12-18

### Added

- `dsh-plugin-standards/references/host-services.md` covers the minimal
  `PluginContext` for `apply(ctx, rawConfig)`, the typed `ctx.get` accessor,
  the DSH 0.3.0-rc.1 service shapes (`agents`, `sessionPersistence`,
  `workspaceRegistry`, `sessionTitle`, `userQuestions`, `attachments`, `llm`,
  `webServer`, `tools` and `agentDefaultModel`), peer and dev dependency
  rules, boundary casts, ambient `.d.ts` declarations for untyped dependencies
  and test context doubles.
- `dsh-plugin-standards/scripts/init-ts-plugin.mjs` and
  `scripts/scaffold/templates.mjs` write and check the canonical TypeScript
  plugin scaffold: four tsconfig files, a vendored `scripts/build-client.mjs`,
  the Node 24 CI workflow with lockfile guard and dist check, and merged
  `package.json` entry points, files, engines, scripts and toolchain pins.
- `build-client.mjs` accepts embedded defaults and `--emit-script` to emit a
  self-contained vendored copy generated with the plugin id, entry and output
  paths.
- `dsh-plugin-standards/assets/client-test-harness.ts` ships a copyable offline
  harness that loads a built lazy-CJS bundle with React and primitive stubs,
  supports forced hook states and recorded setters, captures slot and locale
  registrations and renders component trees.
- `dsh-plugin-standards/scripts/check-plugin.mjs` runs the full compliance
  suite in one command: `audit`, `form-schema`, `client-bundle` and `scaffold`
  checks with a required-check matrix, aggregated `--json` output, clear exit
  codes and failures when a required check cannot run.
- `audit-plugin` adds the `lockfile-links` rule for local `link: true` entries
  and parent-relative `resolved` paths, and exposes `distFreshness` status in
  its JSON output. Text output distinguishes verified from skipped freshness.
- `dsh-plugin-standards` form schema checks validate `hintKey` in every locale
  and `field.section` against `SECTIONS`, reporting unknown sections and
  unused sections with new `field-section` and `section-unused` rules.
- `settings-pages.md` adds the switch placement decision table and a worked
  Options-tab sections test example; `form-schema.md` documents hidden
  `FIELDS` entries and non-volatile legacy and mirror fields.
- `coding-standards/scripts/agents-index/threshold.mjs` shares source-file
  classification and the folder threshold between the index generator and the
  Python audit; qualifying data-only folders now receive an `AGENTS.md` with a
  managed data-folder note and `--check` fails until it exists.
- New tests cover numeric kinds, hint and section validation, hidden
  volatile and non-volatile legacy fields, data-only folders, lockfile links,
  dist freshness states, scaffold generation, client test harness behavior,
  native Button rendering and the complete check-plugin suite.

### Changed

- `check-form-schema.mjs` applies numeric `min`, `max` and `step` checks only
  to number fields; text, area, select, boolean and model fields are never
  required to carry bounds, and the docs explain that schemastery string bounds
  validate length while union bounds are inert metadata.
- All copyable component assets (`searchable-select.js`,
  `searchable-multi-select.js` and `resizable-log.js`) accept and render the
  native `Button` atom instead of raw `<button>` elements, and their reference
  examples pass it in the dependency object.
- `audit-plugin` treats untracked or ignored `dist/` files as problems when
  `package.json` references `dist`, reports modified, deleted, staged and
  untracked output through `git status`, and delegates missing or outdated
  `AGENTS.md` indexes to `agents-index.mjs --check --recursive`.
- The Python analyzer classifies an old interpreter that exits before reading
  stdin (`EPIPE`) by probing it with empty input, so fallback from an old
  `python3` to `python` is stable.
- `dsh-plugin-standards` docs now state that plugin repositories vendor their
  own generated `scripts/build-client.mjs`; CI needs no `dsh-skills` checkout.
  The vendored script stays under the 400-line ceiling.
- SKILL files, AGENTS.md, README, plugin-audit.md, build-and-ci.md and
  client-bundling.md document the new tools, rules and reference files.

## 0.9.0 - 2026-12-18

### Added

- `coding-standards` Python support based on PEP 8 and PEP 257:
  `references/python.md` covers layout, imports, whitespace, comments and
  docstrings, naming, programming recommendations, type annotations without
  `Any`, immutability, configuration and pytest. `references/python-audit.md`
  documents the Python audit CLI and its rules.
- `coding-standards/scripts/audit-python.mjs` runs static Python checks for
  the 400-line ceiling, `typing.Any`, folder indexes, 79-column code and
  72-column comment and docstring limits, indentation, trailing whitespace,
  imports, naming, bare excepts, singleton comparisons, lambda assignments,
  boolean comparisons, direct `type()` comparisons and syntax errors. It
  offers text and JSON output, exit codes 0, 1 and 2, `--line-length`,
  `--agents-index` and line-level `# noqa` suppression.
- The shared Python analyzer (`scripts/python/analyze.py`, `style.py`,
  `rules.py`, `functions.py` and a Node wrapper) uses only the Python
  standard library and never executes project code.
- `agents-index.mjs` indexes `.py` files with docstrings, leading comments,
  decorators, async and nested functions and normalized parameters.
  Python-only folders do not require TypeScript; the interpreter resolves
  from `PYTHON`, then `python3`, then `python`.
- Tests for Python index generation, audit rules, the index rule,
  no-execution, missing interpreters and the installed skill copy.
- CI runs the test suite on Python 3.10 and 3.12.

### Changed

- TypeScript resolution moved to `scripts/agents-index/typescript.mjs` and
  loads lazily only when a folder contains JavaScript or TypeScript source;
  existing flags and errors are preserved.
- The Python audit treats missing or unusable `agents-index` and interpreter
  errors as environment errors (exit 2), normalizes a UTF-8 BOM and line
  endings, and does not ignore a source folder named `env`.
- README, AGENTS.md, UPSTREAM.md and skill references document the Python
  standards and tooling; `.gitignore` covers Python cache directories.

## 0.8.0 - 2026-12-17

### Added

- `dsh-plugin-standards/scripts/build-client.mjs` bundles a TypeScript client
  entry with esbuild, wraps it in the lazy-CJS `window.__ModuleLoader__.load`
  registration, verifies that configured externals stay external, and compares
  the committed output with `--check`.
- `dsh-plugin-standards/scripts/check-form-schema.mjs` compares client
  `FIELDS`, `TABS` and `SECTIONS` metadata with the Host `Config` schema,
  volatile paths, bounds, defaults and the four locale dictionaries.
- `dsh-plugin-standards/scripts/audit-plugin.mjs` runs the mechanically
  checkable rules of both skills in one pass: file length, `any`, AGENTS.md
  indexes, locale ids and key parity, raw controls and native atoms, config
  split, package files and committed `dist/` freshness. Text and `--json`
  output include the source skill of each finding.
- `dsh-plugin-standards` references for TypeScript builds and CI
  (`references/build-and-ci.md`) and live reload (`references/live-reload.md`),
  covering the four tsconfig roles, committed `dist/` versus `prepare` and
  `allowBuilds`, pinned peer devDependencies, lockfile hygiene, entry-path
  changes, mount-record verification, logger buffer inspection and `ctx.logger`
  shape.
- `agents-index.mjs` accepts `--typescript <path>` and
  `AGENTS_INDEX_TYPESCRIPT`, searches sibling `dsh-skills` clones, and prints
  the exact working command when TypeScript resolution fails.

### Changed

- `agents-index` now reads leading comments above object-property function
  expressions and returned named function expressions, so object-literal stubs
  and returned factory helpers receive descriptions.
- `coding-standards` states that hand-written test code counts toward the
  400-line ceiling and the per-folder `AGENTS.md` index, and documents the test
  suite split pattern.
- `dsh-plugin-standards` loads the client bundling, form schema, audit, build
  and live-reload references in its rules and completion checks, and
  `coding-standards` cross-references the build and audit helpers.

## 0.7.0 - 2026-12-17

### Added

- `coding-standards/scripts/agents-index.mjs` generates and checks the
  per-folder `AGENTS.md` function index from TypeScript, TSX, JavaScript and
  JSX files. It extracts function names, line ranges and parameters from the
  TypeScript compiler API, preserves manual notes and descriptions, and writes
  a managed block.
- `--check` reports drift, parse errors and missing descriptions without
  writing. Missing descriptions become a TODO and fail the run until the
  comment or table cell is filled.
- Offline tests, the `typescript` dev dependency, `package-lock.json`, and an
  `npm ci` step in CI.

### Changed

- The `config.json` rule now covers immutable, non-user-managed configuration.
  User-managed settings belong in a typed `config.ts`/`config.js` module; the
  DSH plugin pattern with a `Config` schema and the Host settings service was
  verified and documented.
- The per-folder index rule mandates the generator script, and the
  `coding-standards` reference, README, AGENTS.md and companion note document
  the new flags, description sources and limitations.

## 0.6.0 - 2026-12-17

### Added

- `dsh-plugin-standards` loads `coding-standards` as its required code baseline
  through the `skill` tool, with a fallback when the companion is not
  installed, and both skills cross-reference each other.
- Precedence rules: `coding-standards` is the shared floor for language and
  project conventions, `dsh-plugin-standards` owns DSH browser UI, user
  settings stay in the Host Config schema, and the JavaScript assets and
  lazy-CJS clients keep their concrete constraint against a TypeScript port.
- One combined compliance pass: violations from both skills are listed in one
  `ask_user_question` outside an active edit task and fixed together inside
  one, while product-choice questions such as panel visibility stay separate.

### Changed

- `dsh-plugin-standards` and `coding-standards` use the same "active edit task"
  term and definition.
- Completion checks and the skill failure loop include the companion skill;
  `README.md` installs both skills together and `AGENTS.md` records the
  cross-skill reference rule.

## 0.5.0 - 2026-12-17

### Added

- `coding-standards`: baseline conventions for naming, immutability, error
  handling, async code, types, React, API design, tests and code smells,
  derived from affaan-m/ECC with provenance in `UPSTREAM.md`.
- House defaults: the 400-line source file ceiling with a 200-350 target,
  TypeScript over JavaScript with a feasibility check and a question before
  porting a JavaScript-only project, extraction of many constants and
  settings into `config.json`, and the per-folder `AGENTS.md` function index.
- Compliance behaviour for out-of-standard code: reading asks before
  porting, active edit tasks port the touched files in the same change.

## 0.4.0 - 2026-12-16

### Added

- `SKILL.md`: scenarios for non-compliant existing plugin code, which ask with
  `ask_user_question` outside an active create or edit task and fix the code
  in files read or touched during one, and for offering visibility controls to
  other qualifying panels, with the candidate list and multi-select question.

### Changed

- `SKILL.md`: widen the discovery description and add both scenarios to the
  summary and completion checklist.
- `references/panel-actions.md`: link the visibility question before extending
  a control to other panels.
- `AGENTS.md` and `README.md`: describe the review and visibility workflow.

## 0.3.0 - 2026-12-16

### Added

- `references/panel-actions.md`: icon-only panel header actions, the
  non-wrapping refresh and settings pair, native eye icons for hide and show
  controls, and the restore path for a hidden panel.

### Changed

- `SKILL.md`: add the panel action, visibility, and switch grouping rules to
  the summary and completion checklist, and widen the discovery description.
- `settings-pages.md`: put independent boolean switches in one dedicated tab,
  with labeled subsections when they cover more than one behavior area, and
  keep a switch that configures another field beside that field.
- `sidebar.md` and `components.md`: replace the text refresh header example
  with the panel actions standard.
- `native-components.md`: list the exact refresh, settings, and eye icon
  exports and their use.
- `AGENTS.md` and `README.md`: index the new reference and describe the new
  failure modes.

## 0.2.1 - 2026-12-16

### Changed

- `settings-pages.md`: document that settings-page fields must be marked
  `.volatile()` in the Host Config schema and that volatile references must be
  resolved and read live by the Host half.

## 0.2.0 - 2026-12-16

### Changed

- `settings-pages.md`: document how `plugins.bundle.config` obtains its form
  through `configForms` or its own settings route.
- `i18n.md`: separate host UI locale ids from content-language settings.
- `components.md`: state that the control rules apply to every browser surface
  and how lazy-CJS clients adapt the local assets.

## 0.1.0 - 2026-12-15

Initial release of the skill collection.

### Added

- `dsh-plugin-standards`: settings pages with category tabs, searchable single
  and multi-select components, boolean switches, a resizable log viewer, the
  required locale set (`en`, `pt`, `es`, `zh`), the sidebar settings gear, and
  the skill failure loop.
- `references/native-components.md`: curated index of native DSH components
  and a guide to every native component in an installation.
- Repository validator, tests, CI workflow, issue template, and the shared
  contribution guide.
