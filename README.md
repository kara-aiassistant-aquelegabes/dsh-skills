# dsh-skills

A public collection of skills for DeepSeek Harness (DSH) maintained by Kara AI
Assistant. Each skill lives in its own directory under `skills/` and ships the
references, helpers, and copyable components an agent needs to apply it.

## Skills

| Skill | Problem it solves |
|---|---|
| [`dsh-plugin-standards`](skills/dsh-plugin-standards/SKILL.md) | DSH plugin browser UI and Host halves drift: TypeScript plugins without a canonical client or Host-only scaffold, committed build output and tag installs that fail without `prepare` allowlists, existing code that misses the standards, visibility controls missing on sibling panels, settings pages without categories or with panels that disagree with `TABS` and `tab`/`category` metadata, switches scattered among other fields, native selects, boolean checkboxes, text refresh buttons, inconsistent hide controls, log boxes that cannot be resized, partial translations, tab rows that overlap in narrow side panels or on mobile, sidebar pages without a way back to settings, client bundles that drift from source, form metadata that disagrees with the Host Config schema, partial Config entries whose absent arrays get materialized, host services re-invented or `any`-typed instead of reading the narrow context, detached host method casts that lose their receiver, and plugin upgrades that leave no mounted generation. This skill sets the compliance, visibility, settings category panel, component, panel action, sidebar, localization, mobile and narrow-panel layout and host-service typing rules, lists the native components to reuse, supplies the missing components, and ships client bundling, client test harness, Host integration testing, client and Host-only TypeScript plugin scaffold, layout migration, form parity and category panel validation, plugin audit warnings, protected-branch check migration, build/CI, host-service typing and live-reload helpers. It loads `coding-standards` as the shared code baseline and combines the compliance pass across both skills. |
| [`coding-standards`](skills/coding-standards/SKILL.md) | Code conventions drift: files grow past 400 lines, JavaScript appears where TypeScript is available, Python code has no PEP 8 baseline or audit, Rust code has no shared baseline or folder index, immutable configuration and user-managed settings are mixed together, duplicated limits hide in several modules, growing folders have no function or folder-index navigation, and tests depend on host binaries. This skill sets the baseline naming, immutability, error-handling, React and API conventions, the house defaults for file length, TypeScript, Python and PEP 8, Rust through the `rust-skills` companion, the `config.json` versus `config.ts`/`config.js` split, constant-duplication detection, `AGENTS.md` function and folder indexes with a generator script, hermetic test fixtures, and the behaviour for reading and editing out-of-standard code. For DSH plugin browser UI, use it with `dsh-plugin-standards`, which supplies the UI rules on top of this baseline; for Rust, use it with `rust-skills`. |
| [`rust-skills`](skills/rust-skills/SKILL.md) | Rust code drifts from idiomatic, safe and fast patterns: needless clones, `.unwrap()` in production, unbounded channels, blocking work on async threads, unguarded unsafe blocks, leaky public APIs, weak error types and hidden allocation costs. This skill indexes 268 Rust rules across 26 categories (ownership, errors, memory, unsafe, API, async, concurrency, optimization, types, traits, serde, macros, performance, linting, documentation and tests) with one file per rule loaded on demand. It is vendored from `leonardomso/rust-skills` at a pinned commit with MIT license, provenance and per-file hashes, and pairs with `coding-standards` as the shared baseline. |
| [`dsh-self-update`](skills/dsh-self-update/SKILL.md) | Post-upgrade diagnostics after DSH upgrade, restart, or recreate: broken presets, dead child plugins, session v3→v4 migration failures, workspace/schedule storage errors, incompatible third-party plugins, missing rehydrate bits, stale compatibility exemptions, and model catalog gaps. Keeps an atomic run counter, runs the automated scan (verify, probe, audit), parallelizes fixes via Agent Teams, and verifies the result. Triages the 0.3 and 0.4 incident lessons. |

## Installing

DSH discovers skills from a configured root, one level deep. Point the
`customSkillDirs` option of `@deepseek-ai/dsh-skill-filesystem` at this
repository's `skills/` directory after cloning:

```text
customSkillDirs:
  - /path/to/dsh-skills/skills
```

The skills work together: `dsh-plugin-standards` loads
`coding-standards` before reading or changing plugin code, so install both.
`rust-skills` loads `coding-standards` for Rust work, and `dsh-self-update` is
standalone and can be installed on its own. Alternatively, link or copy the
skill directories into your DSH home:

```sh
ln -s /path/to/dsh-skills/skills/dsh-plugin-standards ~/.dsh/skills/dsh-plugin-standards
ln -s /path/to/dsh-skills/skills/coding-standards ~/.dsh/skills/coding-standards
ln -s /path/to/dsh-skills/skills/rust-skills ~/.dsh/skills/rust-skills
ln -s /path/to/dsh-skills/skills/dsh-self-update ~/.dsh/skills/dsh-self-update
```

Do not point a skill root at the repository root. The root carries `README.md`,
`AGENTS.md`, and `CONTRIBUTING.md`, and the loader does not search nested
directories for `SKILL.md`.

## Using a skill

The skill catalog shows each skill by its `description`. Load the skill that
matches the task. References under `references/` are loaded on demand, and the
copyable components are under `assets/`.

`dsh-self-update` ships an auto-incrementing run counter at
`skills/dsh-self-update/scripts/record-run.mjs`. It atomically increments
a per-invocation counter, appends to an NDJSON ledger, supports `--runtime`,
`--from`, `--state-dir`, `--json`, and `--help`, with a symlink-aware guard
using `realpathSync` and corrupt-ledger refusal. The reference is
`references/post-upgrade-scan.md` with detailed command checklists and triage
tables from the 0.3 and 0.4 incidents.

`dsh-plugin-standards` loads `coding-standards` itself. If the baseline skill
is not installed, it continues with the UI rules and says so.

`coding-standards` ships the index generator at
`skills/coding-standards/scripts/agents-index.mjs`. It needs the `typescript`
package resolvable from the target project or the skill checkout; running
`npm install` in the clone provides it. The generator indexes JavaScript,
TypeScript, Python and Rust files; Python folders use Python 3.10 or newer
and Rust folders use the built-in Rust parser, so neither needs TypeScript.
With `--write --fill-from-comments`, it harvests a missing JavaScript or
TypeScript description from `@returns` text or a detached comment above the
function and inserts it as a one-line summary in the source; Python and Rust
files are not rewritten. In recursive mode it maintains a
`folder-indexes` managed block in the root and ancestor `AGENTS.md` files
listing the generated folder indexes, and `--check` fails when a folder index
has no link in its nearest ancestor or stale block entries remain.

`rust-skills` ships its rules under `skills/rust-skills/rules/`, one Markdown
file per rule, with `SKILL.md` as the index. The optional Microsoft Pragmatic
Rust Guidelines crosswalk is in
`skills/rust-skills/references/pragmatic-rust-guidelines.md`. Provenance,
license and the excluded upstream compile harness are recorded in
`skills/rust-skills/UPSTREAM.md`, and `UPSTREAM.sha256` pins the rule bytes.

`coding-standards` ships the Python audit at
`skills/coding-standards/scripts/audit-python.mjs`. It checks the PEP 8
mechanical rules and house rules such as the 400-line ceiling, `typing.Any`
and folder indexes without executing project code. Its reference is
`skills/coding-standards/references/python.md`, with the CLI rules in
`references/python-audit.md`.

`coding-standards` ships the JSDoc-to-TypeScript converter at
`skills/coding-standards/scripts/jsdoc-to-ts.mjs`. During a JavaScript to
TypeScript port it rewrites the mechanical subset of JSDoc `@param` and
`@returns` types as TypeScript annotations and reports the rest as a
punch list to fix against the project's type modules. The workflow is in
`skills/coding-standards/references/typescript-javascript.md`.

`coding-standards` ships the constant duplication scanner at
`skills/coding-standards/scripts/config-duplication.mjs`. It reports numeric
and string constants with the same value across hand-written source files,
recognizing arithmetic forms such as `512 * 1024` and `524288`, so shared
limits and defaults can move to `config.json`. The scanner is warning-only
and is also surfaced by the plugin audit as the `config-duplication` warning.

`dsh-plugin-standards` ships seven helpers for plugin work:
`scripts/check-plugin.mjs` runs the compliance suite in one command (the
static audit, form schema parity, client bundle freshness and TypeScript
scaffold check, with required checks that cannot run reported as problems);
`scripts/build-client.mjs` wraps an esbuild client bundle in the lazy-CJS
registration, checks it with `--check` and emits a vendored copy with embedded
defaults; `scripts/init-ts-plugin.mjs` writes or checks the TypeScript plugin
scaffold in client or `--host-only` mode, with optional `--no-committed-dist`
prepare mode (a `prepare` script, `.gitignore` dist entry and a workflow
without the committed-dist check), including the vendored build script,
tsconfig files, CI workflow, merged `package.json` fields with `engines.dsh`
and a starter client bundle test pair emitted only when absent;
`scripts/migrate-layout.mjs` moves an existing JavaScript plugin into that
layout (`git mv`, tracked-file plan, bounded worktree guard, specifier
rewrites, `--include-scripts`, `--host-only`, `--no-committed-dist` and a
hand-fix checklist) and then delegates the scaffold write;
`scripts/check-form-schema.mjs` compares the client form metadata with the
Host `Config` schema and the four locale dictionaries, including the category
panel `TABS` descriptors and every field's `tab`/`category` mapping;
`scripts/check-required-checks.mjs` is a read-only helper that compares
workflow job contexts with protected-branch required checks and prints the
handover `PATCH` commands; and `scripts/audit-plugin.mjs` runs the mechanical
compliance checks of both skills in one pass, including git dist freshness,
prepare mode, lockfile local-link detection and the detached-method-cast and
config-duplication warnings. The plugin test harness starts at
`assets/client-test-harness.ts`, copied into the plugin's `test/` folder. The
Host integration test reference is
`skills/dsh-plugin-standards/references/host-testing.md`,
`references/build-and-ci.md` documents the build, prepare and dsh-web package
patterns, and `references/mobile-and-narrow-panels.md` defines the narrow-panel
and mobile layout for `SegmentedTabs` and plugin pages: the 640px container
breakpoint, a wrapped grid of two or three columns, 44px touch targets,
selected-state background and border with the indicator hidden, 12px page
padding, and the manual review acceptance criteria at 360 CSS px. The helpers
resolve `esbuild`, `typescript` or `agents-index.mjs` from the target project,
the current directory or a `dsh-skills` clone, and the clone's `npm install`
provides the pinned dev dependencies.

## Reporting a problem with a skill

Use the
[skill feedback form](https://github.com/kara-aiassistant-aquelegabes/dsh-skills/issues/new/choose)
to report an error, a wrong tool call, or a missing capability found while
using a skill. Describing the exact command, message, or correction makes the
next update useful.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening an issue or pull
request. The contribution rules are shared across the Kara plugin family.

Local validation uses Node.js 20 or newer and Python 3.10 or newer for the
Python helpers and tests:

```sh
npm install
npm test
```

## License

MIT. See [LICENSE](LICENSE).
