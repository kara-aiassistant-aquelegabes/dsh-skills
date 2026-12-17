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
| `dsh-plugin-standards` | `skills/dsh-plugin-standards/SKILL.md` | Creating, editing, or reviewing browser UI of a DSH plugin: existing-code compliance, panel visibility scope, settings pages, category tabs, grouped switches, selects, multi-selects, log viewers, sidebar panels, panel header actions, hide and show controls, and translations. Works with `coding-standards`: loads it as the code baseline and combines the compliance pass | 7 references, 4 assets |
| `coding-standards` | `skills/coding-standards/SKILL.md` | Starting a project or module, writing, reviewing, or refactoring code, or reviewing naming, immutability, error handling, file size, TypeScript, config.json and config.ts/config.js configuration rules, and per-folder AGENTS.md index conventions. Pairs with `dsh-plugin-standards` for DSH plugin browser UI | 6 references, 1 upstream note, 3 scripts |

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
- `skills/dsh-plugin-standards/assets/searchable-select.js`: searchable
  single-select component built on the native `Menu`.
- `skills/dsh-plugin-standards/assets/searchable-multi-select.js`: searchable
  multi-select component built on the native `Input` and `Checkbox`.
- `skills/dsh-plugin-standards/assets/resizable-log.js`: read-only log viewer
  with vertical resize.
- `skills/dsh-plugin-standards/assets/open-plugin-settings.js`: opens the
  bundle settings page from a sidebar page and scrolls to the settings root.

### coding-standards tools

- `skills/coding-standards/references/typescript-javascript.md`: naming,
  immutability, error handling, async code, type safety, comments and
  JSDoc.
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
  structure, code smells and the review checklist.
- `skills/coding-standards/UPSTREAM.md`: source, pinned commit, license and
  what changed from the upstream skill.
- `skills/coding-standards/scripts/agents-index.mjs`: CLI that generates and
  checks per-folder `AGENTS.md` indexes from JavaScript and TypeScript files.
- `skills/coding-standards/scripts/agents-index/parse.mjs`: AST extraction of
  functions, line ranges, parameters and comment descriptions.
- `skills/coding-standards/scripts/agents-index/markdown.mjs`: table
  rendering, escaping, description reuse and managed-block updates.

## Shared tools

- `scripts/check-skills.mjs`: validates frontmatter, skill structure, required
  sections, relative links, tool references, index completeness, and the issue
  template.
- `test/check-skills.test.mjs`: offline tests for the validator.
- `test/components.test.mjs`: offline tests for the component filter helpers.
- `test/agents-index.test.mjs`: offline tests for the `AGENTS.md` index
  generator and its CLI.
- `test/agents-index-cli.test.mjs`: offline tests for TypeScript resolution
  from an installed skill copy.
- `npm test`: runs the validator and the tests.

Run `npm install` once, then `npm test` before every commit or pull request.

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
