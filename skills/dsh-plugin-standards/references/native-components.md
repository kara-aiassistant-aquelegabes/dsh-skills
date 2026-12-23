# Native components

This index lists the native DSH components that matter most for these
standards. It was checked against DSH `0.3.0-rc.1` in the packages installed
with `@deepseek-ai/dsh`. A newer DSH may rename a prop or add a component:
read the installed package before relying on a signature.

All components below come from
`@deepseek-ai/dsh-client-ui-primitives/client` unless the row says otherwise.
They are shared atoms, styled with `--dsw-*` theme tokens, and accept
localized copy through props.

## Curated index

| Component | What it is | Role in these standards |
|---|---|---|
| `SegmentedTabs` | Controlled tablist with equal-width tabs, sliding indicator, and Left/Right, Home, End keys | Settings page with two or more option categories |
| `SegmentedControl` | Controlled segmented selector with a sliding indicator, used for switching between a few modes inside one surface | Small mode switch inside a settings panel, not the category tabs |
| `Menu` | Anchored dropdown with keyboard walk, focus return, submenus, selected rows, and an optional pinned search field | Searchable single select and any action menu |
| `MenuItemButton` | Component-rendered row for a `Menu`, sharing its keyboard and styling behavior | Custom rows in a `Menu` |
| `Switch` | 36x20 two-state toggle with a required accessible label, the mobile button shape | Every boolean setting |
| `Checkbox` | Labeled native checkbox with controlled state and indeterminate support | Options in a multi-select and multi-item selection lists |
| `Input` | Single-line text input with optional leading icon | Free-text settings and the multi-select search field |
| `Button` | Token-styled button with primary, ghost, outline, and toolbar variants and md/sm sizes | Searchable select trigger, clear action, log resize actions, gear shortcut, and icon-only actions; do not write a local button |
| `Tooltip` | Hover and keyboard-focus hint anchored to its child, with portal option | Accessible hint for every icon-only action |
| `Modal` | Centered dialog with focus trapping, Escape and mask handling, and optional footer | Confirmations and secondary settings dialogs |
| `SettingsForm` | Settings page frame with save, discard, read-only, and failure states | Frame of a plugin settings form |
| `SettingsValueField` | Labeled staged text field with override badge, reset, help, and invalid state | Text and numeric fields on a settings page |
| `SettingsSecretField` | Write-only credential field that reports only whether a value is configured | API keys and other secrets |
| `CodeBlock` | Highlighted source block with optional line numbers, copy header, and diff rows | Showing code or structured text in a read-only view |
| `TerminalBlock` | Command and ANSI output card with exit status and a line cap | Showing a command result; not a replacement for the resizable log viewer |
| `JsonBlock` | Collapsible JSON block | Read-only JSON inspection |
| `Toast` | Transient top-center banner with optional actions and tone | Short success or failure notice |
| `Pill` | Selectable capsule button used for filters and view switchers | Compact interactive chips, including settings category labels |
| `Tag` | Read-only capsule badge with tone palettes | Status labels |
| `HoverCard` | Hover and focus preview card for richer read-only content | Optional preview of a selected option or record |
| `DisclosureRow` | Controlled disclosure header with icon, title, and optional accessory | Expandable details inside settings or logs |
| `SettingsFormModel`, `settingsTextField`, `settingsNumberField` | Helpers and staged-edit model behind a settings form | State model for `SettingsForm` |

DSH `0.3.0-rc.1` `SegmentedTabs` has no narrow-width mode: it renders one
equal-width row with 34px (`md`) or 30px (`sm`) tabs, and labels overlap in a
narrow panel. Keep the native component and apply the plugin-local CSS in
[mobile-and-narrow-panels.md](mobile-and-narrow-panels.md).

## Icon exports

Panel action standards use these icons from the same primitives package. The
header buttons render them at 18 px with the `Regular` weight, so the refresh,
settings, and visibility controls share size and stroke weight and line up side
by side.

| Export | Glyph | Use |
|---|---|---|
| `IconRefreshOutlineRegular` | Refresh arrows | Icon-only refresh action in a panel header |
| `IconSettingsOutlineRegular` | Gear | Settings shortcut in a panel header |
| `IconEyeOutlineRegular` | Open eye | Panel visible (`eye_open`) |
| `IconEyeOffOutlineRegular` | Eye crossed by a slash | Panel hidden (`eye_hidden`) |

The package also exports `Medium` variants of these glyphs. The panel header
standard uses `Regular`; do not mix weights between adjacent actions.

## Finding every native component

Native components live in two groups. Shared atoms are exported by
`@deepseek-ai/dsh-client-ui-primitives`. Feature packages under
`@deepseek-ai/dsh-client-ui-*` own screens and slots and do not export
components for plugins to import. A plugin contributes to a feature package
through a slot, and uses atoms from the primitives package for controls.

Where to look in an installed DSH:

1. Locate the installed `@deepseek-ai/dsh` package (the directory the `dsh`
   command runs from). Inside it, `node_modules/@deepseek-ai/` holds the
   bundled packages. A profile may also have its own
   `node_modules/@deepseek-ai/` directory. Search both for
   `dsh-client-ui-*`.
2. Read the complete atom catalog in
   `@deepseek-ai/dsh-client-ui-primitives/README.md`, section
   "Component catalog". It describes each export and its behavior.
3. Read the source in
   `@deepseek-ai/dsh-client-ui-primitives/src/client/` and the exported
   declarations in `lib/types/client/index.d.ts`. The package exports the
   same API through the `/client` entry.
4. List every feature package with
   `ls <dsh>/node_modules/@deepseek-ai | grep '^dsh-client-ui-'`. Each one has
   a `README.md` describing its surface and slots and a `src/client/`
   directory.
5. Read the DSH slot reference and docs shipped with the installation:
   `docs/subsystems/slots.md` for slot declarations and the component
   hierarchy, and `docs/cookbook/adding-a-settings-card.md` for settings
   pages. In a DSH source checkout, the packages are under
   `packages/client/ui-*`.
6. Inspect the exports of the primitives package directly:
   `lib/client.js` is the browser bundle and
   `lib/types/client/index.d.ts` lists every atom and type. Icons are in
   `src/client/icons/index.tsx`.

## Import rules

- In a client source that is bundled with ES modules:
  `import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'`.
- In a lazy-CJS client bundle:
  `const { Switch } = require('@deepseek-ai/dsh-client-ui-primitives/client')`.
- The primitives package is loaded in the shared stage-one module tier, so a
  client plugin can name it without `dsh.client.external`.
- Anything outside the shared baseline belongs in `dsh.client.external`, and
  only packages a row of the boot graph supplies can resolve there. Check
  `dsh-client-modules` docs for the exact rule.
- A feature plugin's component is not an import surface. Register into the
  slot that feature declares, following its README.

When the DSH version in use does not match `0.3.0-rc.1`, confirm every
component name and prop against the installed package files before copying
code from this skill.
