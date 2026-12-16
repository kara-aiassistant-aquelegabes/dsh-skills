# Settings pages

A DSH plugin settings page is browser code owned by the plugin. The Host does
not build a form from the Config schema. The plugin registers a component in
one of these slots:

- `plugins.bundle.config`, keyed by the bundle package name, for settings that
  belong to the whole bundle.
- `plugins.row.config`, keyed by `<package name>#<row id>`, for settings that
  belong to one row of the bundle.
- `settings.section`, for a page that also appears in Settings.

Use `plugins.bundle.config` for a plugin that has a global sidebar page, so the
gear shortcut on that page has a settings page to open. The root of the
settings component carries `data-plugin-settings` so the shortcut can scroll to
it.

## Categories and tabs

When the settings have two or more natural categories, split them into tabs.
Use `SegmentedTabs` from
`@deepseek-ai/dsh-client-ui-primitives/client`; do not build a tab strip.

- Each tab has a stable `value`, a localized `label`, an `id`, and a
  `panelId`.
- The tab list has a localized `label`.
- Each panel has `role="tabpanel"`, the matching `id`, and
  `aria-labelledby` pointing at its tab.
- Keep the draft state in the settings page parent. Switching tabs unmounts
  only the panel content and must not discard unsaved edits.
- With one category, omit the tabs and render the settings directly.
- Independent boolean switches are their own category. When a settings page
  contains any setting other than a switch, put every independent switch in
  one dedicated tab and keep the non-switch settings in the other tabs. A page
  whose only settings are switches has one category and no tabs.
- Name the switches tab with a localized label such as "Options", or a more
  specific domain name when every switch concerns the same area. Do not use the
  literal "Toggles" as an interface label.
- Inside the switches tab, group switches that cover two or more distinct
  behavior areas under labeled subsections. A subsection is a section with a
  localized heading inside the panel, built with the layout in this guide, not
  a nested `SegmentedTabs` strip.
- A switch that exists only to enable or configure another field stays next to
  that field. The switches tab holds independent on/off options; do not split a
  compound setting such as a custom-value switch and its value field.

## Fields

| Setting shape | Required control | Local source |
|---|---|---|
| One value from a list | Searchable single select | `assets/searchable-select.js` |
| Several values from a list | Searchable multi-select | `assets/searchable-multi-select.js` |
| Standalone boolean on or off | Native `Switch`, mobile toggle design, in the switches tab | `@deepseek-ai/dsh-client-ui-primitives/client` |
| Many independent booleans chosen from a list | Native `Checkbox` per option | `@deepseek-ai/dsh-client-ui-primitives/client` |
| Log text | Resizable log viewer | `assets/resizable-log.js` |
| Free text | Native `Input` or `SettingsValueField` | `@deepseek-ai/dsh-client-ui-primitives/client` |

Do not render a native `<select>` for a single-select setting. Do not render a
list of unfiltered checkboxes for a multi-select setting. Do not use a
checkbox for a boolean setting: the boolean control is a switch with a
mobile-button shape. A checkbox is still correct when the user picks several
items from a list, including the options inside the multi-select.

The searchable select and multi-select components take their labels as props.
Pass strings from the plugin's locale dictionary, never a literal.

## Layout

- Put the field label above its control and the helper or error text below it.
- Use the theme tokens (`--dsw-alias-*`) for color, border, and surface. Do not
  hardcode a light or dark color.
- Group related settings in sections with a heading. Keep one settings page
  scannable on a narrow screen as well as on a wide one.
- Use native `Button`, `Tooltip`, and `Modal` instead of local duplicates. See
  [native-components.md](native-components.md).

## Persistence

When the page is registered in a Plugins page slot, use the form model the
page supplies (`form.state` and `form.mutate`) so validation, optimistic
locking, and persistence follow the Host rules. A plugin that keeps its own
settings route may write through the Host settings service instead. Do not add
a second store for values the Host settings service already owns.

`plugins.row.config` and `settings.section` receive the owner's `form` in their
props. `plugins.bundle.config` is rendered with `{ view: 'page' }` only and
receives no `form`; read and write its namespace through the client settings
service:

```js
const form = ctx.get('configForms')?.get(NAMESPACE)
// form.getSnapshot(), form.subscribe(listener), form.mutate(ops, revision)
```

Handle an absent `configForms` service with a localized unavailable state, or
use the plugin's own settings route writing through the Host settings service.

The fields a settings page edits through the settings service must be marked
`.volatile()` in the Host Config schema: DSH exposes only volatile fields and
projects them into the form. A parsed volatile field is a schemastery reference
read with `.get()`, so the Host half must resolve those references when it
reads the configuration. Read the settings namespace on demand when a saved
value has to take effect without remounting the plugin; keep non-volatile
fields out of the form.
