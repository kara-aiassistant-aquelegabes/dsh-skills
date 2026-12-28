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
`dsh-self-improvement` is the reference implementation: its settings page
renders General, Memory, Review and Rules as four category panels from `TABS`
and category-tagged fields.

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
- Switch placement follows the decision table below.

### Category metadata and validation

The category panels are described in client metadata and checked by
`scripts/check-form-schema.mjs` and `scripts/audit-plugin.mjs`:

- `TABS` or `helpers.TABS` is an array of at least two descriptors. Each
  descriptor has a non-empty unique `value` and a non-empty `labelKey`, `id`
  and `panelId`. A single-category page omits `TABS`.
- Every `FIELDS` descriptor names its panel with `tab` or `category`. When a
  descriptor carries both, both values must match. A declared category must
  equal one `TABS[].value`, and every declared tab must have at least one
  field. Hidden descriptors from a custom block count like visible ones.
- A page whose fields declare two or more distinct categories without `TABS`
  fails as `tabs-missing`. A page with zero or one category and no `TABS`
  renders directly and is valid.
- `TABS` shape, duplicate values, one-tab exports, unknown field categories
  and unused tabs fail as `tab-shape`, `tab-unused` or `field-category` in
  `scripts/check-form-schema.mjs`.
- When metadata declares two or more tabs, the client source must use
  `SegmentedTabs` and render the active panel with `role="tabpanel"`, `id` and
  `aria-labelledby`. The audit `client-controls` rule reports a missing
  `SegmentedTabs` usage, `tabpanel` role or `aria-labelledby` wiring when the
  built client exports metadata.

### Switch placement

| Switch role | Placement | Example |
|---|---|---|
| Independent on/off option | Options tab, under the subsection for its behavior area | `mediaInGroups` (process images in groups) |
| Master enable for the plugin or channel | Options tab | `enabled` (opens the channel) |
| Enables or configures another field | Next to that field, outside the Options tab | a custom-value switch with its value field |
| Action or trigger such as reset, pair, clear or sync | Next to the field or action it triggers, outside the Options tab; it is an operation, not a stored preference | `pairingReset` beside `pairingPhone` |
| Modifies a neighboring window or list | With those fields | `quietExceptMentions` with `quietFrom` and `quietTo` |

Options-tab fields carry a `section` key in their field descriptor. `SECTIONS`
declares each section with a non-empty `key` and a localized `labelKey`, and
the page renders the tab's fields grouped under those headings. A field whose
`section` is missing from `SECTIONS`, or a section that no field uses, fails
`scripts/check-form-schema.mjs`.

### Options tab with sections

A switch-only tab groups independent switches and master enables under one
localized heading per behavior area. The client metadata names the section on
each field and declares the headings in `SECTIONS`:

```js
export const TABS = [
  { value: 'channel', labelKey: 'tabChannel', id: 'chat-tab-channel', panelId: 'chat-panel-channel' },
  { value: 'options', labelKey: 'tabOptions', id: 'chat-tab-options', panelId: 'chat-panel-options' },
];

export const SECTIONS = [
  { key: 'channel', labelKey: 'sectionChannel' },
  { key: 'groups', labelKey: 'sectionGroups' },
];

export const FIELDS = [
  { key: 'enabled', path: ['enabled'], kind: 'boolean', labelKey: 'enabled', defaultValue: false, tab: 'options', section: 'channel' },
  { key: 'mediaInGroups', path: ['mediaInGroups'], kind: 'boolean', labelKey: 'media', defaultValue: true, tab: 'options', section: 'groups' },
];
```

The Options tab renders one heading per `SECTIONS` entry used by its fields, in
section order, from `SECTIONS[].labelKey`. A client test renders the tab
through the plugin's client test harness and asserts the localized headings:

```ts
test('the options tab groups independent switches under localized sections', () => {
  const { page, rendered } = pageWithTab('options', { values: { enabled: true, mediaInGroups: false } });
  const panel = tabpanelOf(rendered);
  const headings = findAll(panel, (node) => node.type === 'h3');
  assert.deepEqual(
    headings.map((node) => node.children?.[0]),
    [dictValue(page.dictionaries.en, 'sectionChannel'), dictValue(page.dictionaries.en, 'sectionGroups')],
  );
});
```

`pageWithTab` renders a tab with draft values, `tabpanelOf` resolves the active
tabpanel, `findAll` walks the rendered node tree, and `dictValue` resolves a
dictionary key. Keep those helpers in the plugin's client harness, not in the
test body.

## Custom blocks still export `FIELDS`

A custom settings block is not exempt from form metadata. A settings page
whose block renders its own controls and saves through its own route must
still export `FIELDS` covering every volatile `Config` path. Fields the block
renders itself carry `hidden: true` so they stay in the form change set and
under the schema, bounds and label checks; a page that tabs also exports
`TABS`, and every descriptor still names its `tab` or `category`. Every
descriptor needs its label key in all four dictionaries (`en`, `pt`, `es`,
`zh`).

Inventory the schema module before writing descriptors: count `.volatile()`
occurrences in the schema module. Every volatile path needs a descriptor and
a label key in the four locales. A volatile path with no entry fails
`scripts/check-form-schema.mjs` as `volatile-unexposed`; when the check is
required but cannot run on the unbuilt plugin, the suite reports
`required-check-skipped`. Both failures mean the export is missing, not
optional. See [form-schema.md](form-schema.md#fields-that-are-not-page-controls)
for the per-field case list.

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
- At narrow widths the settings page and its tab strips follow
  [mobile-and-narrow-panels.md](mobile-and-narrow-panels.md): 12px horizontal
  padding, 3 or 4 tabs in two columns and 5 or more in three (2 stay one row),
  44px touch targets and a visible selected state with the indicator hidden.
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
value has to take effect without remounting the plugin. Non-volatile fields
stay out of the form.

A schema field that is not a direct page control has two routes:

- Remove `.volatile()` for a legacy, internal or parsed-mirror field that is
  not edited on the page. The field stays out of the form and out of its change
  set, and a changed value applies only on the next plugin mount, which drops
  live state such as a channel socket.
- Keep `.volatile()` and add a hidden `FIELDS` entry (`hidden: true`) when the
  page or a custom block saves the field and the saved value must apply live.
  The field stays part of the form change set and its metadata stays covered by
  `scripts/check-form-schema.mjs`.

See [form-schema.md](form-schema.md#fields-that-are-not-page-controls) for the
case list.

## Partial Config entries and Schemastery defaults

Schemastery materializes absent nested fields and defaults while it resolves
the plugin `Config` schema, before the plugin normalizer or a layer merge sees
the config. In `@deepseek-ai/schemastery` 3.20, this schema

```ts
z.object({
  allowlist: z.array(
    z.object({
      name: z.string(),
      args: z.array(z.string()),
      enabled: z.boolean(),
    }),
  ),
})
```

resolves `{ allowlist: [{ name: 'python3', enabled: true }] }` to:

```json
{ "allowlist": [{ "name": "python3", "args": [], "enabled": true }] }
```

The absent `args` field arrives as `[]`. Declaring the entry as a dictionary
of allowed value types keeps it absent:

```ts
const ENTRY_VALUE = z.union([z.string(), z.array(z.string()), z.boolean()]);
const Config = z.object({
  allowlist: z.array(z.dict(ENTRY_VALUE)),
});
```

That schema resolves the same input to
`{ "allowlist": [{ "name": "python3", "enabled": true }] }` and leaves `args`
absent.

A materialized value matters when an entry merges field by field over
built-in defaults, a catalog or another overrides layer. An overlay-only entry
such as `{ name: 'python3', enabled: true }` then arrives with `args: []`,
reads as an explicit value, and erases the inherited `args` and `fallbacks`
before the merge logic runs. The same happens to nested objects and field
defaults: a `z.object` entry with defaults fills every declared field, so a
later layer cannot distinguish an absent field from one set to its empty or
default value.

Use the dictionary pattern, or custom validation that preserves absence, for a
partial list or object setting where absence is semantically distinct from an
empty value. Validate the entry meaning and normalize the merged entry in Host
code:

```ts
const ENTRY_VALUE = z.union([z.string(), z.array(z.string()), z.boolean()]);

export const Config = z.object({
  allowlist: z
    .array(z.dict(ENTRY_VALUE))
    .default([])
    .description('Partial entries merged by name and field over defaults and overlays.'),
});

type RawEntry = Readonly<Record<string, unknown>>;

// Overlay-only entry: z.dict preserved the absent `args`, so merging this over
// the catalog entry keeps the inherited args and fallbacks and changes only
// enabled. Host code validates the merged fields (name, path, closed values)
// after all layers combine.
const overlay: RawEntry = { name: 'python3', enabled: true };
```

Scope the dictionary pattern to settings where absence differs from an empty
value. When an empty array or a defaulted field is a legitimate value and no
later layer merges over it, `z.object` entries are fine and keep stronger
type information.

For a setting edited live through a settings page, mark the field `.volatile()`
and read the saved value in Host code when it has to apply without a remount.
Schemastery still resolves the config when the schema validates the saved or
patched value, so the same materialization applies; normalization belongs in
the Host reader. [form-schema.md](form-schema.md) covers volatile fields and
parity.
