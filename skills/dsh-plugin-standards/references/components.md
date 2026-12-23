# Components

Native atoms come from
`@deepseek-ai/dsh-client-ui-primitives/client`. Reuse them. A plugin cannot
import another feature plugin's component: it contributes through a slot or
uses a shared atom. Before writing a control, check the index in
[native-components.md](native-components.md).

The control rules apply to every browser surface, including in-page filters,
view tabs, and inline editors, not only settings forms.

The files in `assets/` are plain ES modules with no imports. They receive the
React runtime and any native atoms as arguments, build components with
`React.createElement`, and stay free of JSX so they can be copied into a
bundled client source or adapted into a lazy-CJS factory.

A component that renders a control uses the native atom: every button in these
components is the `Button` atom, the multi-select search field is `Input`, and
its options use `Checkbox`. An unmodified copy of any component asset passes
the `audit-plugin` `client-controls` rule, which reports raw `select`,
`button`, and `input` elements in client source. Do not replace an atom with a
raw element in a bundled client.

A plugin that ships a hand-written lazy-CJS client, loaded through
`window.__ModuleLoader__.load` and with no bundler, adapts these factories
inside the `factory(require)` function. Do not import the ES module assets
directly in that kind of client. A plugin with a client source and a bundler
imports them from its source instead.

## Native atoms in these standards

### SegmentedTabs

Use it for settings categories.

```js
const { SegmentedTabs } = require('@deepseek-ai/dsh-client-ui-primitives/client')

const items = [
  { value: 'general', label: t('tabGeneral'), id: 'settings-tab-general', panelId: 'settings-panel-general' },
  { value: 'logs', label: t('tabLogs'), id: 'settings-tab-logs', panelId: 'settings-panel-logs' },
]

h(SegmentedTabs, {
  items,
  value: tab,
  onChange: setTab,
  label: t('settingsCategories'),
})
```

Render the selected panel in an element with
`role="tabpanel"`, the matching `id`, and `aria-labelledby`.

At narrow widths, including a 360 CSS px side panel, the native row keeps the
desktop height and labels overlap. Do not fork or replace `SegmentedTabs`;
wrap the strip in an element with a data attribute and apply the plugin-local
scoped CSS from [mobile-and-narrow-panels.md](mobile-and-narrow-panels.md).

### Menu

`Menu` is the anchored dropdown used by the searchable select. It already
handles outside clicks, focus return, keyboard navigation, and the search
field. Pass:

- `open`, `anchor`, `items`, `selectedId`
- `onSelect` and `onClose`
- `search: { label, value, onChange, clearLabel, emptyMessage }`

The owner filters `items` for the current query. The label, clear label, and
empty message are localized strings from the plugin.

### Switch

Use `Switch` for every boolean setting. Independent switches go in the
dedicated switches tab described in
[settings-pages.md](settings-pages.md#categories-and-tabs); a switch that
configures another field stays with that field.

```js
h(Switch, {
  checked: Boolean(value),
  onChange: (next) => save(next),
  label: t('enableFeature'),
  disabled: saving,
  title: t('enableFeatureHint'),
})
```

### Checkbox

Use `Checkbox` inside a multi-select or any list where the user selects several
items. It is not the control for a boolean setting.

### Input

Use `Input` for free text and for the search field inside the local
multi-select panel.

### Button

Use `Button` for every button, including the searchable select trigger, the
multi-select clear action, the log height actions, and icon-only actions. Its
`variant` (`primary`, `ghost`, `outline`, or `toolbar`) maps to the
`--dsw-alias-button-*` tokens, and native button attributes such as
`aria-label`, `aria-haspopup`, `aria-expanded`, `title`, `disabled`, `onClick`,
and `style` pass through. Do not render a raw `<button>`.

```js
const { Button } = require('@deepseek-ai/dsh-client-ui-primitives/client')

h(Button, {
  variant: 'outline',
  'aria-label': t('chooseModel'),
  'aria-haspopup': 'menu',
  'aria-expanded': open,
  onClick: toggleMenu,
}, triggerLabel)
```

## Local component: searchable single select

Source: `assets/searchable-select.js`.

```js
const { Menu, Button } = require('@deepseek-ai/dsh-client-ui-primitives/client')
const { createSearchableSelect } = require('./searchable-select.js')
const SearchableSelect = createSearchableSelect({ React, Menu, Button })
```

Props:

| Prop | Type | Meaning |
|---|---|---|
| `label` | string | Localized field label and accessible name |
| `value` | string or number | Selected value |
| `options` | `{ value, label, disabled? }[]` | Selectable options |
| `onChange` | `(value) => void` | Selection callback |
| `placeholder` | string | Localized text when nothing is selected |
| `searchLabel` | string | Localized search field label |
| `emptyMessage` | string | Localized message when the filter matches nothing |
| `clearLabel` | string | Localized clear-search action |
| `disabled` | boolean | Disables the trigger |
| `portal` | boolean | Optional Menu portal, for surrounded by overflow clipping |

It renders the field label, a native `Button` (`variant: 'outline'`) as the
anchored trigger, and a `Menu` with a search field. The trigger forwards
`aria-label`, `aria-haspopup="menu"`, `aria-expanded`, `disabled`, `onClick`,
and its style to `Button`. It filters by a diacritic-insensitive substring
match and closes after a selection.

## Local component: searchable multi-select

Source: `assets/searchable-multi-select.js`.

```js
const { Input, Checkbox, Button } = require('@deepseek-ai/dsh-client-ui-primitives/client')
const { createSearchableMultiSelect } = require('./searchable-multi-select.js')
const SearchableMultiSelect = createSearchableMultiSelect({ React, Input, Checkbox, Button })
```

Props:

| Prop | Type | Meaning |
|---|---|---|
| `label` | string | Localized field label and accessible name |
| `values` | array | Selected values |
| `options` | `{ value, label, disabled? }[]` | Selectable options |
| `onChange` | `(values) => void` | Selection callback |
| `summary` | `(selectedOptions) => string` | Localized summary shown on the trigger, such as a count or joined labels |
| `placeholder` | string | Localized trigger text when nothing is selected |
| `searchLabel` | string | Localized search field label and placeholder |
| `emptyMessage` | string | Localized message when the filter matches nothing |
| `clearLabel` | string | Localized action that clears the selection |

The panel stays open while options are toggled. The trigger is a native
`Button` (`variant: 'outline'`) and the clear action is a native `Button`
(`variant: 'ghost'`); both forward their accessible attributes, `disabled`,
`onClick`, and style. Each option uses `Checkbox`, the input filters options by
a diacritic-insensitive substring match, Escape and an outside click close the
panel, and selected options remain marked in the list. The component also
exports `filterOptions` for tests.

## Local component: resizable log viewer

Source: `assets/resizable-log.js`.

```js
const { Button } = require('@deepseek-ai/dsh-client-ui-primitives/client')
const { createResizableLog } = require('./resizable-log.js')
const ResizableLog = createResizableLog({ React, Button })
```

Props:

| Prop | Type | Meaning |
|---|---|---|
| `text` | string | Log text |
| `label` | string | Localized accessible name and heading |
| `growLabel` | string | Localized accessible label for the taller-height action |
| `shrinkLabel` | string | Localized accessible label for the shorter-height action |
| `initialHeight` | number | Initial height in pixels, default 240 |
| `minHeight` | number | Minimum height in pixels, default 120 |
| `maxHeight` | number | Maximum height in pixels, default 600 |

It renders a read-only monospace text area with `resize: vertical`,
`overflow: auto`, a visible resize handle, and two native `Button` actions
(`variant: 'ghost'`) that change the height with the keyboard and keep their
`aria-label`, `title`, `disabled`, `onClick`, and style. It uses
`--dsw-alias-*` tokens.

## Local helper: settings shortcut

Source: `assets/open-plugin-settings.js`.

```js
const { openPluginSettings } = require('./open-plugin-settings.js')

if (!openPluginSettings(ctx, PACKAGE_NAME)) setError(t('settingsUnavailable'))
```

The helper calls `pluginNavigation.openBundle(packageName)` when the service is
available, then waits for `[data-plugin-settings]` and scrolls it into view. It
returns `false` when the navigation service is missing or throws. The caller
shows a localized message in that case. See
[panel-actions.md](panel-actions.md) for the icon-only header button and
[sidebar.md](sidebar.md) for its route and position.
