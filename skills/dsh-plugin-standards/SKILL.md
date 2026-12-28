---
name: dsh-plugin-standards
description: Use when creating or changing a DeepSeek Harness plugin's browser UI (settings pages, tabs, mobile and narrow-panel layout, selects, switches, logs, sidebar panels, panel header actions, visibility controls, localized copy) or its Host half (narrow Cordis context, typed ctx.get accessors, host service shapes, boundary casts, ambient declarations), or when any change to a DSH plugin must validate that its settings page categorizes options into panels. Also use when reviewing or auditing plugin code against the Kara standards and deciding whether other panels need visibility controls.
---

# DSH plugin standards

Apply these rules whenever a DSH plugin ships browser UI. Read the reference
that matches the work before writing code. Paths below are relative to this
skill's directory. The control rules cover every browser surface, including
settings forms, in-page filters, view tabs, and inline editors.

## Companion skill

This skill owns the browser UI of a DSH plugin. It layers on
`coding-standards`, the baseline for code in any project. When this skill
applies, load `coding-standards` with the `skill` tool before reading or
changing plugin code, host or browser, and apply both.

`coding-standards` covers naming, function size, immutability, error handling,
comments and JSDoc, file length, TypeScript, configuration modules, the
per-folder `AGENTS.md` index, tests and review. This skill covers browser
controls, settings slots, locale dictionaries, sidebar pages, panel actions,
panel visibility, and the Host half's narrow Cordis context and host-service
typing. Where a rule from this skill is more specific for DSH browser UI or
the Host boundary, it wins; `coding-standards` remains the shared floor for
language and project conventions. Project rules, compiler and linter
configuration, and explicit user instructions win over both.

The Host half follows [references/host-services.md](references/host-services.md)
for the minimal `PluginContext`, the typed `ctx.get` accessor, host service
shapes, boundary casts, ambient declarations and test doubles, with
`coding-standards` as the baseline for its TypeScript rules.

Two DSH constraints need a decision when `coding-standards` applies:

- Settings a user changes are declared in the plugin's `config.ts` or
  `config.js` module, which exports the Host Config schema, and are read
  through the settings service described in this skill. `config.json` holds
  immutable constants that are not user-managed settings.
- The files under `assets/` are plain ES modules with no imports and no JSX,
  and stay JavaScript. A hand-written lazy-CJS client loaded through
  `window.__ModuleLoader__.load` with no bundler is a concrete blocker for a
  TypeScript port; the skill ships `scripts/build-client.mjs` to lift it by
  bundling a TypeScript entry into the same registration, as described in
  [references/client-bundling.md](references/client-bundling.md). Apply the
  TypeScript feasibility check from `coding-standards`, name the blocker, and
  stay in JavaScript when the port is not viable.

If the catalog does not list `coding-standards`, continue with this skill and
say in the summary that the baseline skill was not installed.

## Rules at a glance

- Load `coding-standards` with the `skill` tool and apply it to every plugin
  file this task reads or changes.
- A plugin with a configuration page and two or more option categories uses
  tabs, one tab per category, built with the native `SegmentedTabs`.
- A settings page with two or more categories exports `TABS` with a unique
  `value`, localized `labelKey`, `id` and `panelId` per panel, and every
  `FIELDS` descriptor names its panel with `tab` or `category`. Both names
  must agree when present, every category must match a declared tab, every tab
  must have a field, and a single-category page omits `TABS`. The settings
  panel rules in `scripts/check-form-schema.mjs` and the `client-controls`
  audit fail missing, malformed, unknown or unused tabs and missing
  `tabpanel`/`aria-labelledby` wiring.
- A plugin page and its native `SegmentedTabs` strips fit a 360 CSS px narrow
  panel: page horizontal padding is 12px, a 2-tab strip stays one row, 3 or 4
  tabs wrap into 2 columns and 5 or more into 3 columns, every tab is at least
  44px tall on narrow and coarse-pointer screens, and the selected tab gets a
  visible background and border when the sliding indicator is hidden. Keep the
  native component and scope the CSS to the plugin page as described in
  [references/mobile-and-narrow-panels.md](references/mobile-and-narrow-panels.md).
- Independent boolean switches and master enables for the plugin or channel
  form their own Options category. A settings page that also has non-switch
  settings uses tabs, with those switches in one dedicated tab, split into
  labeled subsections when they cover more than one behavior area.
- A switch that enables or configures another field, modifies a neighboring
  window or list, or triggers an action such as reset, pair or clear stays next
  to the field or action it affects, outside the Options tab. Options-tab
  fields carry a `section` declared in `SECTIONS`.
- Every single-select field uses the local searchable select component. A
  native `<select>` is not allowed.
- Every multi-select field uses the local searchable multi-select component,
  with a text search field and a visible selection state.
- Every boolean setting uses the native `Switch`. A checkbox is only for
  choosing items in a list, such as the options inside a multi-select.
- Every log text viewer uses the local resizable log component with vertical
  resize.
- Every user-visible string exists in at least four locale dictionaries:
  `en`, `pt`, `es`, `zh`, using the exact DSH locale ids.
- A plugin with a global sidebar page has a gear button in the top-right corner
  of that page. The button routes to the plugin settings page.
- A panel refresh action is icon-only. When the settings gear is also present,
  refresh and settings sit side by side in one non-wrapping group, refresh on
  the left and the gear last.
- A panel that can be hidden shows the open-eye icon while visible and the
  crossed-eye icon while hidden. Its accessible name and tooltip describe the
  click, and a visible restore control remains after the panel is hidden.
- When reading plugin browser code that breaks a rule here, follow the
  scenarios in Working with existing plugin code: ask with `ask_user_question`
  outside an active edit task, and fix it in the same change inside an active
  one.
- When one panel gets visibility, ask with `ask_user_question` whether other
  qualifying panels should get the option too, listing the candidates. Ask
  during an active edit task as well.
- Reuse the native components named in this skill before creating a new
  control. Only create a local component when no native atom covers the need.
- A TypeScript plugin starts from `scripts/init-ts-plugin.mjs <plugin-dir>
  --write` and keeps the scaffold current with `--check`: the client scaffold
  owns four tsconfig files, the vendored `scripts/build-client.mjs` with
  embedded defaults and the starter client test pair; `--host-only` owns three
  tsconfig files, no client export, no client bundler or test pair, no
  `@types/react`/`esbuild` pins, and Host-only scripts. Both modes carry the
  CI workflow and canonical `package.json` fields including `engines.dsh`
  (`>=0.3.0-rc.1`), the `dist` files entry, and `engines.node` `>=24`.
  `--no-committed-dist` adds `prepare: "npm run build"`, a `dist/` entry in
  `.gitignore` and the workflow variant without the committed-dist step.
- Porting an existing JavaScript plugin moves with
  `scripts/migrate-layout.mjs <plugin-dir> --dry-run|--write` (`lib/` to
  `src/`, `client/src/` to `src/client/entry.ts`, sources and tests to `.ts`,
  root `client.js` removed, test imports repointed to `../dist/`), then
  delegates the scaffold write. In git it plans from tracked files, ignores
  untracked scratch outside owned paths, names blocking files, leaves tracked
  `scripts/` files in the checklist unless `--include-scripts` converts and
  rewrites them, and accepts `--host-only` and `--no-committed-dist`; the
  printed checklist items (source-text tests, old-path literals, directory
  scans by name) stay a hand fix.
- A plugin client with TypeScript or imports ships one wrapped CommonJS bundle
  produced by `scripts/build-client.mjs`; `react` and
  `@deepseek-ai/dsh-client-ui-primitives/client` stay external and `--check`
  passes in CI. Plugin repositories vendor their own copy generated by
  `init-ts-plugin.mjs --write` or `build-client.mjs --emit-script`, so CI needs
  no `dsh-skills` checkout.
- Browser client tests drive the built bundle through `loadClient`,
  `applyClient` and `renderComponent`. `init-ts-plugin.mjs --write` emits
  `test/client-harness.ts` (a copy of `assets/client-test-harness.ts`) and a
  starter `test/client.test.ts` with primitive names detected from the entry,
  only when absent, so local edits survive a rerun; `--check` verifies the
  pair by existence. Plugins outside the scaffold copy the harness by hand.
- A settings page client always exports `FIELDS` covering every volatile
  `Config` path, including a custom block that saves through its own route:
  fields the block renders itself carry `hidden: true`, a tabbed page also
  exports `TABS`, and every label key exists in `en`, `pt`, `es` and `zh`.
  Every path is a volatile field of the Host `Config` schema, numeric bounds
  and `step` and boolean defaults match the schema, and `hintKey` and
  `section` keys resolve, so `scripts/check-form-schema.mjs` passes with all
  four dictionaries. A volatile path with no `FIELDS` entry fails as
  `volatile-unexposed`; a required form-schema check that cannot run fails as
  `required-check-skipped`.
- The Host half declares a minimal `PluginContext` for `apply(ctx, rawConfig)`,
  reads optional services through one typed `ctx.get<T>(name)` accessor with a
  nullish check and local structural interfaces, waits for late services with
  `ctx.inject([...])`, uses `import type` for host types, never uses `any`,
  keeps `as unknown as` to documented single-site boundary adapters, calls
  host service methods on the service object (a cast to a function type also
  detaches `this`), and covers them with receiver-dependent test doubles; see
  [references/host-services.md](references/host-services.md). Host integration
  tests that need the real `ToolRegistry` and `SystemPrompt` follow
  [references/host-testing.md](references/host-testing.md).
- Partial list or object Config entries that merge over defaults, a catalog or
  overrides use a dictionary-union schema (`z.dict` with scalar/list values)
  or validation that preserves absent fields, because a `z.object` entry makes
  Schemastery materialize absent arrays as `[]` before the normalizer sees
  them; validate the merged meaning in Host code. See
  [references/settings-pages.md](references/settings-pages.md#partial-config-entries-and-schemastery-defaults).
- Before closing plugin work, run `scripts/check-plugin.mjs` over the plugin
  as the one compliance command and fix the reported problems. Use
  `scripts/audit-plugin.mjs` for a focused static audit of the source rules.
  Warning-only rules (`detached-method-cast`, `config-duplication`,
  `client-controls` without built metadata) stay in the warnings list and do
  not fail the suite. After a workflow job or matrix change, run
  `scripts/check-required-checks.mjs <owner>/<repo>` and hand the printed
  `PATCH` commands to the operator; the helper never writes branch protection.
- Every change to a plugin, whichever files it touches, validates the plugin
  settings page category panels before closing. Migrate an off-standard
  settings page into panels in the same change; ask only when category names
  or grouping are a product choice.

## References

| Read | When |
|---|---|
| [references/settings-pages.md](references/settings-pages.md) | Designing or changing a plugin settings page, its registration, categories, or fields |
| [references/components.md](references/components.md) | Implementing selects, switches, tabs, logs, or the settings shortcut |
| [references/mobile-and-narrow-panels.md](references/mobile-and-narrow-panels.md) | Making a plugin page, tab strip, settings page or local subnav fit a narrow or mobile panel |
| [references/native-components.md](references/native-components.md) | Before writing any control: which native atoms matter for these standards and where to find every native component |
| [references/sidebar.md](references/sidebar.md) | Adding or changing a plugin page in the global sidebar |
| [references/panel-actions.md](references/panel-actions.md) | Building or changing icon actions in a panel header: refresh, the settings pair, and hide and show controls |
| [references/i18n.md](references/i18n.md) | Adding copy, locale dictionaries, or localized plugin metadata |
| [references/client-bundling.md](references/client-bundling.md) | Building, wrapping or checking the browser client bundle, the bundled client test harness, its externals, `--check` in CI and package files |
| [references/form-schema.md](references/form-schema.md) | Checking that `FIELDS`, volatile fields, bounds, defaults and locale keys match the Host `Config` schema |
| [references/plugin-audit.md](references/plugin-audit.md) | Running the compliance audit or the one-command compliance suite over a plugin and interpreting its rule results |
| [references/build-and-ci.md](references/build-and-ci.md) | Building or porting a DSH plugin to TypeScript, client or Host-only scaffold, committed or prepare-built `dist/`, dsh-web package patterns, `engines.dsh`, protected-branch check contexts, CI and lockfile |
| [references/host-services.md](references/host-services.md) | Typing the Host half: minimal `PluginContext`, typed `ctx.get` accessors, host service shapes, boundary casts, receiver-aware method calls, ambient declarations and test doubles |
| [references/host-testing.md](references/host-testing.md) | Booting a bare Cordis composition with real `SystemPrompt` and `ToolRuntime` for Host integration tests, batch dispatch and cleanup |
| [references/live-reload.md](references/live-reload.md) | Upgrading an installed plugin in a running host, changing `main` or `exports`, or diagnosing a reload that left no mount record |

## Working with existing plugin code

These scenarios apply to the plugin's browser UI code. With the companion
skill loaded, check its rules in the same reading pass and apply the combined
procedure below.

### Settings panels on every plugin change

Any active edit task on a plugin validates the settings page category panels,
even when the task changes the Host half, tests, documentation or
configuration and never opens the settings page. Run
`scripts/check-plugin.mjs <plugin-dir>` (or the focused
`scripts/check-form-schema.mjs` plus `scripts/audit-plugin.mjs` when a full
suite is not possible) and require the pages to follow the panel contract in
[references/settings-pages.md](references/settings-pages.md): categories as
`SegmentedTabs` panels, `TABS` descriptors with `value`, `labelKey`, `id` and
`panelId`, every `FIELDS` entry mapped through `tab` or `category`, and
`tabpanel`/`aria-labelledby` wiring in the client.

- Inside an active edit task, a plugin settings page that fails the panel
check is migrated in the same change, even when the reported issue came from
another file. Do not close the task with the check failing.
- Outside an active edit task, report the panel findings and ask before
editing, as the compliance procedure below requires.
- Host-only plugins and plugins with no settings page have nothing to
validate for this rule.

### Compliance found while reading

An active edit task is a request whose expected result is code changes to
the plugin: creating it, adding a feature, fixing a bug, refactoring, or
changing its UI. A question, explanation, review with no requested change, or
audit is not an active edit task.

- Outside an active edit task, do not modify non-compliant code before asking.
  Use `ask_user_question` once for the reading pass, listing every violation
  from this skill and from `coding-standards` with its file, rule, source
  skill, and proposed correction. Offer to fix the violations now or leave
  the code unchanged. When `coding-standards` requires an offer to port a
  JavaScript project to TypeScript, include that offer in the same question.
- After the user declines, leave that code unchanged and do not ask again for
  the same file unless the user starts work on it.
- Inside an active edit task, bring existing violations of both skills in the
  files the task reads or touches into compliance in the same change. Do not
  ask permission to follow these rules. Preserve behavior, run the tests, and
  report both sets of compliance fixes in the summary.
- The TypeScript port of a JavaScript-only project is the exception: when the
  port is viable, ask with `ask_user_question` even inside an active edit
  task. When the port is not viable, name the concrete blocker and stay in
  JavaScript, as `coding-standards` says.
- When a rule needs a product choice, such as a new label or grouping, ask for
  that choice with `ask_user_question`. That asks about the choice, not
  permission to follow the rule. A visibility question in the next section is
  also a product-choice question.
- An explicit instruction to leave a part unchanged overrides the automatic
  fix. Do not scan files the task did not open.

### Visibility across panels

When the user asks to make a panel visible or hideable, including adding a
visibility control, first check the plugin for other panels that should get a
visibility option too.

A candidate is a persistent, plugin-owned panel with its own content where
hiding and restoring makes sense, such as a global sidebar page or a page-level
card or drawer with its own header. Dialogs, menus, tooltips, empty or error
states, sections inside another panel, shell-owned panes such as the Session
right sidebar, and panels that already have a visibility control are not
candidates.

- If candidates exist, use `ask_user_question` before changing any of them.
  Ask during an active edit task too; the automatic compliance fix does not
  add visibility features to other panels.
- List each candidate by its user-facing name with one line of context about
  what the panel contains. Do not list internal IDs alone.
- Ask with multiple selection, one option per candidate plus an explicit
  option to keep the visibility control only on the requested panel.
- Ask this as the product-choice question it is, separate from any compliance
  question in the reading pass.
- Apply the selection with the eye icon rules and restore path in
  [panel-actions.md](references/panel-actions.md). Add the labels to all four
  locales and leave unselected panels unchanged.
- If no panel qualifies, continue without a question. Do not ask again for the
  same panel set in the same session.

## Before calling the work done

- Confirm `coding-standards` was loaded and its rules were checked on every
  plugin file the task read or changed.
- Check each rule against the changed client code, including dialogs and
  empty states, not only the main screen.
- Confirm the code baseline: files above 400 lines were split, TypeScript was
  used where the port is viable, the JavaScript blocker is named where it is
  not, settings stay in the Host Config schema, other tunables are in
  `config.json` when required, and the per-folder `AGENTS.md` index is
  current.
- Confirm the built client bundle is current (`scripts/build-client.mjs
  --check`), `scripts/init-ts-plugin.mjs <plugin-dir> --check` passes when the
  plugin carries the scaffold, and `scripts/check-form-schema.mjs` passes when
  the plugin declares or ships a client. That check is required for any such
  plugin, custom settings blocks included; it is not conditional on exporting
  `FIELDS`. `scripts/check-plugin.mjs` runs all three together with the static
  audit, including `dist-freshness` and `lockfile-links`; use the focused
  scripts for a single check.
- Confirm `scripts/check-plugin.mjs` reports no problems, or explain any
  remaining warnings. In committed-dist mode untracked or ignored `dist/`
  files are problems when `package.json` references `dist`; in prepare mode
  (`scripts.prepare` plus a `.gitignore` dist entry) dist freshness is skipped
  and tracked `dist` files are a warning. A `package-lock.json` local link is
  always a problem.
- Run the plugin's tests and any locale key parity test it has.
- Confirm every new key exists in `en`, `pt`, `es`, and `zh`.
- Confirm a settings page with categories has tabs, independent switches and
  master enables in the Options tab under localized sections, action and
  compound switches next to the fields they affect, every select and
  multi-select has text search, every boolean uses `Switch`, and every log
  viewer has vertical resize. Confirm `TABS` has unique `value`, `labelKey`,
  `id` and `panelId` per tab, `FIELDS` names its tab or category for every
  descriptor, every tab has a field, and the client renders `role="tabpanel"`
  with `id` and `aria-labelledby`.
- Confirm every panel refresh is icon-only with a localized tooltip and
  accessible name, and sits next to the settings gear when both exist.
- Confirm every hideable panel uses the native eye icons and leaves a visible
  control to restore it.
- When the plugin has a build, confirm `dist/` was rebuilt and committed in
  committed-dist mode, or rebuilt by `prepare` and ignored in prepare mode;
  confirm `package-lock.json` has no local link entries, the scaffold passes
  with the chosen mode flags, and the checks in
  [references/build-and-ci.md](references/build-and-ci.md) pass. After a
  workflow job or matrix change, run `scripts/check-required-checks.mjs` and
  hand over any printed branch-protection `PATCH` commands.
- When the change upgrades a running plugin or moves `main` or `exports`,
  confirm the new generation by its mount record or version output and follow
  the upgrade checklist in
  [references/live-reload.md](references/live-reload.md).
- When the change touches the Host half, confirm the minimal context, the
  single `ctx.get` accessor, the absence of `any`, justified boundary casts
  and ambient declarations follow
  [references/host-services.md](references/host-services.md).
- When an active edit task reads existing code that breaks a rule in this skill
  or in `coding-standards`, confirm the violations were fixed or the user
  declined, and report both sets of fixes.
- When a reading pass found violations outside an active edit task, confirm
  one question covered both skills.
- When the task set or changed panel visibility, confirm the qualifying panels
  were offered and the user's selection was applied.

## When this skill fails

A failed use of this skill is a maintenance input. When a run hits an error, a
user correction, or a wrong tool call while following this skill:

- If `learning_log` is available, record one entry per distinct lesson before
  closing the task. Include the skill name, what was attempted, the exact
  error or correction, the expected result, and the suggested fix. Never paste
  secrets or private data.
- In a maintainer clone of this repository, update the affected files in the
  same workflow. A browser UI failure belongs here; a generic code convention
  failure belongs in `coding-standards`. When both are affected, update both
  skills. Change the guidance in `SKILL.md` or `references/`, a deterministic
  helper under `scripts/`, a component under `assets/` only when no native
  atom covers the need, the root `AGENTS.md` index, and any mechanical test.
  Run `npm test` and follow the repository issue and pull request flow.
- Outside the repository, tell the user what failed and point them to the
  feedback form at
  https://github.com/kara-aiassistant-aquelegabes/dsh-skills/issues/new/choose.
  Do not open a public issue without their consent.
