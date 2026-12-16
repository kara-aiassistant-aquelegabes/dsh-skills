---
name: dsh-plugin-standards
description: Use when creating or changing a DeepSeek Harness plugin's browser UI, including plugin settings pages, category tabs, single or multi-select fields, boolean switches, grouped toggle tabs, log viewers, sidebar panels, panel header actions, hide and show controls, and localized copy. Also use when auditing a DSH plugin against the Kara UI standards.
---

# DSH plugin standards

Apply these rules whenever a DSH plugin ships browser UI. Read the reference
that matches the work before writing code. Paths below are relative to this
skill's directory. The control rules cover every browser surface, including
settings forms, in-page filters, view tabs, and inline editors.

## Rules at a glance

- A plugin with a configuration page and two or more option categories uses
  tabs, one tab per category, built with the native `SegmentedTabs`.
- Independent boolean switches form their own category. A settings page that
  also has non-switch settings uses tabs, with all switches in one dedicated
  tab, split into labeled subsections when they cover more than one behavior
  area.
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
- Reuse the native components named in this skill before creating a new
  control. Only create a local component when no native atom covers the need.

## References

| Read | When |
|---|---|
| [references/settings-pages.md](references/settings-pages.md) | Designing or changing a plugin settings page, its registration, categories, or fields |
| [references/components.md](references/components.md) | Implementing selects, switches, tabs, logs, or the settings shortcut |
| [references/native-components.md](references/native-components.md) | Before writing any control: which native atoms matter for these standards and where to find every native component |
| [references/sidebar.md](references/sidebar.md) | Adding or changing a plugin page in the global sidebar |
| [references/panel-actions.md](references/panel-actions.md) | Building or changing icon actions in a panel header: refresh, the settings pair, and hide and show controls |
| [references/i18n.md](references/i18n.md) | Adding copy, locale dictionaries, or localized plugin metadata |

## Before calling the work done

- Check each rule against the changed client code, including dialogs and
  empty states, not only the main screen.
- Run the plugin's tests and any locale key parity test it has.
- Confirm every new key exists in `en`, `pt`, `es`, and `zh`.
- Confirm a settings page with categories has tabs, independent switches in
  their dedicated tab, every select and multi-select has text search, every
  boolean uses `Switch`, and every log viewer has vertical resize.
- Confirm every panel refresh is icon-only with a localized tooltip and
  accessible name, and sits next to the settings gear when both exist.
- Confirm every hideable panel uses the native eye icons and leaves a visible
  control to restore it.

## When this skill fails

A failed use of this skill is a maintenance input. When a run hits an error, a
user correction, or a wrong tool call while following this skill:

- If `learning_log` is available, record one entry per distinct lesson before
  closing the task. Include the skill name, what was attempted, the exact
  error or correction, the expected result, and the suggested fix. Never paste
  secrets or private data.
- In a maintainer clone of this repository, update the affected files in the
  same workflow: guidance in `SKILL.md` or `references/`, a deterministic
  helper under `scripts/`, a component under `assets/` only when no native
  atom covers the need, the root `AGENTS.md` index, and any mechanical test.
  Run `npm test` and follow the repository issue and pull request flow.
- Outside the repository, tell the user what failed and point them to the
  feedback form at
  https://github.com/kara-aiassistant-aquelegabes/dsh-skills/issues/new/choose.
  Do not open a public issue without their consent.
