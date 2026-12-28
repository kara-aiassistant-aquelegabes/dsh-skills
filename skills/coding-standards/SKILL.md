---
name: coding-standards
description: Use when starting a new project or module, writing, reviewing, or refactoring code, or enforcing naming, readability, immutability, error handling, file size, TypeScript, Python and PEP 8, Rust with the rust-skills companion, config.json and config.ts/config.js configuration rules, and per-folder AGENTS.md index conventions.
---

# Coding standards

Baseline conventions for code in any project. Project rules, compiler and
linter configuration, and explicit user instructions win over this skill.
When a framework-specific skill applies, use it for the framework details;
this skill is the shared floor.

For a DSH plugin's browser UI, use `dsh-plugin-standards` alongside this
skill; its UI rules sit on top of this floor.

For Rust code, use `rust-skills` alongside this skill. `rust-skills` owns the
Rust language rules: ownership and borrowing, errors, memory, unsafe, async,
API and trait design, serde, macros, performance, linting, documentation and
tests. This skill remains the shared floor for file length, review and the
per-folder `AGENTS.md` index; its TypeScript, Python and `config.json`
sections do not apply to a Rust project, which follows its Cargo
configuration. If `rust-skills` is not installed, continue with this skill
and say so in the summary.

Paths below are relative to this skill's directory.

## Rules at a glance

- Name variables and functions for what they hold or do.
- Keep functions small, single-purpose, and flat. Prefer early returns.
- Treat data as immutable by default.
- Handle errors where they happen and preserve the cause. Do not swallow
  them.
- Prefer TypeScript. Never use `any`.
- In Python, follow PEP 8 defaults, annotate public APIs, never use `Any`, and document public modules, classes and functions with docstrings.
- In Rust, follow `rust-skills` for language rules; this skill still covers file length, review and the `AGENTS.md` index.
- Keep hand-written source and test files at or below 400 lines, with 200 to
  350 as the target.
- Keep immutable, non-user-managed configuration in `config.json`; declare
  user-managed configuration in a typed `config.ts` or `config.js` module.
- Keep an `AGENTS.md` function index in every folder that crosses the index
  threshold; generate it with the bundled script.
- Comments explain why. JSDoc documents public APIs.
- Tests follow arrange, act, assert and have descriptive names; tests that
  execute programs use hermetic executables such as `process.execPath` or a
  temporary executable the test creates.
- When another applicable skill also sets rules for the same code, apply both
  and keep the compliance checks in one reading pass.

## House rules

### File length

A hand-written source file never exceeds 400 physical lines. Hand-written
test code counts as source code: test files, harnesses, helpers and case
modules follow the same ceiling. The target is 200 to 350 lines. When a file
is above 400, split it along responsibility boundaries before adding code.
Count the result with `wc -l`; do not compress lines to fit.

Only fixture data (JSON, JSONL and snapshots), generated output, vendored
third-party code, minified assets, lockfiles, and data or configuration JSON
are exempt. Test code is not exempt; split a large suite following
[references/testing-and-review.md](references/testing-and-review.md).

### TypeScript over JavaScript

Write new source in `.ts` or `.tsx` when the project uses TypeScript or is
new.

In a TypeScript project:

- Never use `any`. Use `unknown` and narrow it.
- Port a `.js` or `.jsx` file you touch to TypeScript in the same change.
- Keep `strict` on when the compiler supports it.

In a JavaScript-only project:

- First check whether a TypeScript port is viable: runtime, bundler or build
  step, `tsconfig.json`, Node version, and types for the dependencies.
- State what would need to change and ask with `ask_user_question` whether
  the user wants the port. Do not migrate a JavaScript-only project on your
  own, even inside an active edit task.
- When the port is not viable, name the concrete blocker and stay in
  JavaScript. Do not add a build step to make it viable without the user
  agreeing to that step.

For a DSH plugin, `dsh-plugin-standards` covers the TypeScript build path,
committed `dist/` or prepare-built installs without it, lockfile hygiene and
CI in its build and CI reference.

When a JavaScript module being ported already carries JSDoc
`@param`/`@returns` types, run `scripts/jsdoc-to-ts.mjs` over it first and
then fix the punch list it prints against the project's type modules. The
workflow and its limits are in
[references/typescript-javascript.md](references/typescript-javascript.md).

### Python

Write new Python in `.py` modules named in `snake_case` and follow the PEP 8
baseline in [references/python.md](references/python.md). Use PEP 484 type
annotations on public functions, methods and module constants, and never use
`typing.Any`: use `object` and narrow it with `isinstance`, a protocol or a
schema. Keep a type checker in CI for new code.

PEP 8 defaults apply: 79 characters for code and 72 for comments and
docstrings, four spaces per indent level, no tabs, imports at the top grouped
as standard library, third-party and local, and `snake_case` functions with
`CapWords` classes. A project formatter or linter configuration wins over the
default line length; pass the project's limit to the audit with
`--line-length`.

Public modules, classes, functions and methods carry PEP 257 docstrings.
Private methods get a short comment when their intent is not obvious. Follow
the immutability, error-handling, configuration and test rules from this
skill; [references/python.md](references/python.md) gives the Python
equivalents of each.

### config.json

`config.json` holds immutable configuration that users do not manage at
runtime: defaults, limits, mapping tables and other values fixed by the build
or deployment. Move values out of a source file into a `config.json` at the
project or module root when the file contains any of:

- five or more tunable constants;
- a value that changes by environment (URLs, timeouts, limits, feature
  flags);
- a value duplicated in two or more files.

Read the file through one typed loader that validates the values once at
startup; the rest of the code imports the typed object. Keep secrets in
environment variables or a vault, never in `config.json`. Constants tied to
an algorithm or domain (for example `Math.PI / 180`) stay in the code.
Loader and examples: [references/file-and-config.md](references/file-and-config.md).
Run `scripts/config-duplication.mjs <dir>` to find the same numeric or string
constant in two or more source files, including arithmetic equivalents such
as `512 * 1024` and `524288`. It reports candidates as warnings and leaves
algorithm constants and error messages alone; the plugin audit surfaces the
same findings as `config-duplication`.

If a user changes a value through the host's settings, profile or configuration
layer, it does not belong in `config.json`. Declare it in a config module
instead.

### config.ts and config.js

For configuration a user manages at runtime, use a typed configuration module:
`config.ts` in TypeScript, `config.js` in JavaScript. The module declares the
schema, defaults, validation and types; the runtime loads the user's values
from the host's settings, profile or configuration layer and validates them
before use. The user changes settings through that layer, never by editing the
module, and the module is not a second store.

This works in DSH plugins: the plugin's `config.ts` or `config.js` exports the
`Config` schema (schemastery), the Host settings service renders the fields and
supplies the values, and `dsh-plugin-standards` covers the settings page and
volatile-field rules. Keep `config.json` for immutable values that are not
user settings.

### Per-folder AGENTS.md index

Create an `AGENTS.md` in a folder when it holds two or more source files or
any source file above 200 lines. Test folders follow the same threshold:
hand-written test modules count as source files. The file carries a function
index so an agent can find a symbol without reading every file.

One table per source file, for example:

| Function | Lines | Parameters | Description |
| --- | --- | --- | --- |
| `login` | 12-48 | `email: string, password: string` | Verifies credentials and returns a session token. |

Include every named function, exported or internal, named arrow functions,
and class methods. Exclude anonymous callbacks. Every named test helper gets
a row, including nested functions, returned function expressions and
object-literal stubs, so give each helper a leading summary comment. Lines are
1-based and include both ends. The description is one sentence. Update the
index in the same change when a function is added, removed, or renamed, or
when its signature or line range moves, and check the numbers against the
final file. DSH loads `AGENTS.md` automatically, so keep it short.

Generate or refresh the index with the bundled script instead of writing the
tables by hand:

```sh
node <skill-directory>/scripts/agents-index.mjs <folder> --write
node <skill-directory>/scripts/agents-index.mjs <folder> --check
```

The script scans JavaScript, TypeScript, Python and Rust files, preserves
manual notes, and keeps descriptions already in the table. A Python
description comes from the function docstring, then a leading `#` comment. A
Rust description comes from a `///` or `/** */` doc comment, then a leading
`//` comment. When it reports a missing description, add a leading summary
comment or edit the description in `AGENTS.md` and run it again. With
`--write`, `--fill-from-comments` harvests that first draft for JavaScript
and TypeScript functions from `@returns` text or a detached comment above
the declaration, inserts it as a one-line summary in the source, and lists
what it cannot derive; it is a usage error with `--check`, and Python and
Rust files are not rewritten. Format, flags and limitations:
[references/agents-index.md](references/agents-index.md).
In recursive mode, `--write` also maintains a `folder-indexes` managed block
in the root `AGENTS.md` and in existing ancestor `AGENTS.md` files, listing
the generated folder indexes with repository-root-relative link text.
`--check` fails when a generated folder index has no link in its nearest
ancestor (or root) `AGENTS.md`, or when a managed block is stale.

## Working with non-compliant code

An active edit task is a request whose expected result is code changes:
creating a module, adding a feature, fixing a bug, refactoring, or changing
behavior. A question, an explanation, a review with no requested change, or
an audit is not an active edit task.

When another applicable skill also sets compliance rules for the same code,
check both in the same reading pass. Outside an active edit task, ask once
with every violation from both skills, naming the skill each rule comes from.
Inside an active edit task, fix both sets in the files the task reads or
touches.

### Compliance found while reading

- Outside an active edit task, do not modify non-compliant code before
  asking. Use `ask_user_question` once for the reading pass that found the
  violations. Name each file, the rule it breaks, and the proposed
  correction, and offer to port the code now or leave it unchanged. When the
  project is JavaScript-only and a TypeScript port is viable, include that
  offer in the same question.
- After the user declines, leave that code unchanged and do not ask again
  for the same file unless the user starts work on it.

### Existing code in an active edit task

- Bring existing violations in the files the task reads or touches into
  compliance in the same change. Do not ask permission: split files above
  400 lines, extract immutable configuration into `config.json`, move
  user-managed settings into the project's typed config module, create or
  update the `AGENTS.md` index, port `.js` files in a TypeScript project, and
  fix naming, type, immutability, and error-handling violations. Preserve
  behavior, run the tests, and report the portability work in the summary.
- The exception is a JavaScript-only project moving to TypeScript. That
  changes the toolchain and the build, so check feasibility and ask with
  `ask_user_question` even during an active edit task.
- An explicit instruction to leave a part unchanged wins over the automatic
  port. Do not scan files the task did not open.
- When the port needs a product choice, such as where the configuration file
  belongs, ask for that choice. Ask about the choice, not permission to
  follow the rule.

## Where the details live

| Reference | Load when |
| --- | --- |
| [references/typescript-javascript.md](references/typescript-javascript.md) | Naming, immutability, error handling, async code, type safety, comments and JSDoc |
| [references/python.md](references/python.md) | Python layout, imports, naming, docstrings, type annotations, pytest and PEP 8 conventions |
| [references/python-audit.md](references/python-audit.md) | Running the Python audit and interpreting its rule results |
| [references/react.md](references/react.md) | React components, hooks, state, conditional rendering, memoization and lazy loading |
| [references/api-design.md](references/api-design.md) | REST routes, response shape, input validation and database queries |
| [references/file-and-config.md](references/file-and-config.md) | Splitting oversized files, `config.json`, `config.ts`/`config.js`, typed loaders, constant duplication, project layout and file names |
| [references/agents-index.md](references/agents-index.md) | Generating, creating or updating the per-folder `AGENTS.md` function index and the folder-index links |
| [references/testing-and-review.md](references/testing-and-review.md) | Tests, hermetic executable fixtures, code smells and the review checklist |
| [UPSTREAM.md](UPSTREAM.md) | Provenance, license and what changed from the source skill |

For a DSH plugin, `dsh-plugin-standards` ships its
`scripts/audit-plugin.mjs`, which runs the mechanically checkable rules from
both skills in one pass and names the source skill of each finding, including
the warning-only `config-duplication` and `detached-method-cast` rules.

For a Python project, use `scripts/audit-python.mjs`. It runs the 400-line
ceiling, `no-any`, folder index and PEP 8 mechanical checks without executing
the project.

## When this skill fails

A failed use of this skill is a maintenance input. When a run hits an error,
a user correction, or a wrong tool call while following this skill:

- If `learning_log` is available, record one entry per distinct lesson before
  closing the task. Include the skill name, what was attempted, the exact
  error or correction, the expected result, and the suggested fix. Never paste
  secrets or private data.
- In a maintainer clone of this repository, update the affected files in the
  same workflow: guidance in `SKILL.md` or `references/`, the root
  `AGENTS.md` index, and any mechanical test. Run `npm test` and follow the
  repository issue and pull request flow.
- Outside the repository, tell the user what failed and point them to the
  feedback form at
  https://github.com/kara-aiassistant-aquelegabes/dsh-skills/issues/new/choose.
  Do not open a public issue without their consent.
