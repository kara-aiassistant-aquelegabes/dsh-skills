# Form schema parity

The settings form is client code, but the Host `Config` schema is the single
source for defaults, bounds and which fields are user-editable. A drift between
the two shows up as wrong limits, a broken default or an invisible control.
`scripts/check-form-schema.mjs` compares the built Host metadata, the client
`FIELDS` and the four locale dictionaries.

## Contract

### Host Config module

`config.ts` or `config.js` (built to `dist/config.js`) exports a schemastery
object schema named `Config`:

```js
export const Config = Schema.object({
  threshold: Schema.number()
    .min(0)
    .max(1)
    .step(0.01)
    .default(0.5)
    .description('Minimum score before the gate blocks.')
    .volatile(),
  enabled: Schema.boolean().default(true).volatile(),
});
```

- Object nodes expose `dict` with the child nodes; leaf nodes expose `meta`
  with `min`, `max`, `step`, `default`, `description` and `volatile`.
- A field editable through the settings service is marked `.volatile()`.
  Non-volatile schema fields stay out of the form; see
  [Fields that are not page controls](#fields-that-are-not-page-controls).
- Number nodes declare `min`, `max` and `step` in the schema. A missing schema
  `step` is a problem, not an implicit default. Bounds on a schemastery string
  validate length, and on a union they are inert metadata: do not add them to
  string or union nodes, or copy them into the field descriptor, just to
  satisfy parity.
- `step` is also resolve-time validation, not only form metadata: schemastery
  rejects a value that is not a multiple of the step when the config resolves.
  Declare it deliberately, preferring a permissive step (1 for integer counts
  and millisecond timeouts) where the value space is continuous. Audit live
  profile values for off-step entries before tightening an existing schema;
  tightening belongs in the changelog, since it can reject previously valid
  hand-edited configs.
- Schemastery materializes absent nested fields and defaults on `z.object`
  entries before the plugin sees the config. For partial list or object
  settings whose absence differs from an empty value, use the dictionary
  pattern in
  [settings-pages.md](settings-pages.md#partial-config-entries-and-schemastery-defaults).

### Client metadata

The client module (built bundle or imported metadata module) exports. A
custom block that renders its own controls and saves through its own route
is not exempt: it exports `FIELDS` with `hidden: true` for the fields it
renders, plus `TABS` when the page tabs:

- `FIELDS` or `helpers.FIELDS`: array of field descriptors:

```js
{
  key: 'threshold',
  path: ['threshold'],
  kind: 'percent', // 'boolean', 'model', 'text', 'area', 'select' or another plugin kind
  unit: 'percent', // dictionary key, or null
  min: 0,
  max: 1,
  step: 0.01,
  category: 'general', // or tab: 'general'; both are accepted panel names
  section: 'main', // optional; names a SECTIONS[].key
  hintKey: 'thresholdHint', // optional
  descriptionKey: 'thresholdDescription', // optional
  labelKey: 'threshold', // optional; defaults to key
  defaultValue: true, // boolean fields
  inherit: true, // model fields with the 'modelSame' inherit option
  hidden: true, // optional; keeps a field rendered by a custom block in the form change set
}
```

- `TABS` or `helpers.TABS`: category panel descriptors with a non-empty unique
  `value` and non-empty `labelKey`, `id` and `panelId`. A page with two or
  more categories exports at least two tabs; a single-category page omits
  `TABS`. Every field's `tab` or `category` names one of these values.
- `SECTIONS` or `helpers.SECTIONS`: section descriptors with a non-empty
  string `key` and a `labelKey`. A field's optional `section` names a
  `SECTIONS[].key`; its `SECTIONS[].labelKey` is the localized heading of the
  subsection that groups those fields. `SECTIONS` is optional when no field
  carries `section`.
- Locale dictionaries as `dictionaries` or `helpers.dictionaries`, or
  registered in `apply(ctx)` through
  `ctx.locale.register(namespace, { en, pt, es, zh })`.

Kinds are plugin-defined. A `boolean`, `model`, `text`, `area` or `select`
descriptor is never numeric and never gets a bounds check, whether or not it
carries `min`, `max` or `step`. For the other kinds, a resolved `Config` node
with `type: 'number'` is numeric; a node without a `type` falls back to a
descriptor with `kind` `number`, `percent`, `score` or `count`, or
`numeric: true`. Give text, area and select descriptors no bounds, and keep
length limits out of the schema unless the Host enforces them on purpose.

Dictionary ids must be exactly `en`, `pt`, `es`, `zh`. `pt-BR` and `zh-CN` are
not DSH locale ids and are rejected. Every locale must have the same flattened
key set.

### Rules checked

- Every `FIELDS` path exists in `Config.dict` and its node has
  `meta.volatile === true`.
- A field is numeric only when its kind is not `boolean`, `model`, `text`,
  `area` or `select` and its resolved schema node has `type: 'number'`; when
  the node has no `type`, `kind` `number`, `percent`, `score` or `count`, or
  `numeric: true`, makes it numeric. Numeric fields match the schema `min`,
  `max` and `step`; a missing schema step is reported. `boolean`, `model`,
  `text`, `area` and `select` fields, and fields on string or union nodes, are
  never checked for bounds. A schema `step` also rejects off-step values at
  resolve time, so declare it permissively (see the `step` note above).
- Every boolean field has `defaultValue === meta.default`.
- Every `SECTIONS` entry has a non-empty string `key` and `labelKey`.
- `TABS`, when present, has at least two entries; each entry has a non-empty
  unique `value` and non-empty `labelKey`, `id` and `panelId`.
- Every `FIELDS` descriptor names its panel with `tab` or `category`; both
  must match when both are present. A declared category must match a `TABS`
  value when `TABS` is non-empty, and with no `TABS` the fields may declare at
  most one distinct category or the page fails `tabs-missing`. Every declared
  tab must have at least one field, hidden descriptors included.
- Every non-null `field.section` is a non-empty string declared in `SECTIONS`;
  a section that no field uses is reported.
- Every field label key (`labelKey ?? key`), non-null `unit`, present
  `descriptionKey` and `hintKey`, every `TABS` and `SECTIONS` `labelKey`, and
  `modelSame` for a model field with `inherit: true` exists in all four
  dictionaries.
- `en`, `pt`, `es` and `zh` dictionary ids are exact and their flattened key
  sets are equal.
- Every volatile leaf path of the schema appears in `FIELDS`; a volatile field
  without a form entry is reported with the two ways out. Non-volatile fields
  stay out of the form.

### Fields that are not page controls

Some schema fields never become a direct control on the settings page. Pick the
entry that matches the field:

- Legacy or compatibility field kept so old configurations keep loading: remove
  `.volatile()` and leave it out of `FIELDS`. The Host reads it from
  `cordis.patch.yml`, and a changed value applies on the next plugin mount.
- Parsed mirror, a field the Host derives from other settings or from a stored
  value: remove `.volatile()` and leave it out of `FIELDS`. It is not a user
  preference and does not belong in the form change set.
- User-editable field that the page forgot: add a control for it. When the
  control lives in a custom block, add a hidden `FIELDS` entry (`hidden: true`)
  instead.
- Field saved by a custom block or another component: keep `.volatile()` and
  add a `FIELDS` entry with `hidden: true`. The field stays in the form change
  set, the form saves it, and the entry keeps it covered by the schema, label,
  hint and bounds checks. The block renders the control and reads the same
  descriptor.
- A `volatile-unexposed` problem names a volatile leaf with no `FIELDS` entry.
  Either add a `FIELDS` entry (`hidden: true` when a custom block renders it)
  or remove `.volatile()` for a legacy or internal field that can apply on the
  next mount. Removing `.volatile()` trades live application for a remount that
  drops live state such as a channel socket; see
  [settings-pages.md](settings-pages.md#persistence).
- Inventory before writing descriptors: count `.volatile()` occurrences in
  the schema module. Every volatile path needs a descriptor and a label key
  in `en`, `pt`, `es` and `zh`.

## Commands

Paths passed to `--config`, `--client`, `--fields` and `--locales` resolve
against `<plugin-dir>` unless absolute. Defaults: config `dist/config.js`,
client first of `dist/client.js` or `client.js`.

```sh
# Built dist files
node <skill-dir>/scripts/check-form-schema.mjs /path/to/plugin

# Explicit built paths
node <skill-dir>/scripts/check-form-schema.mjs /path/to/plugin \
  --config dist/config.js --client dist/client.js

# Imported metadata module and locales module, no bundle needed
node <skill-dir>/scripts/check-form-schema.mjs /path/to/plugin \
  --fields test/metadata.mjs --locales test/locales.mjs --json
```

A client bundle is evaluated with a fake `window.__ModuleLoader__`. Its
factory receives a permissive `require` proxy for `react` and the primitives,
`FIELDS`/`TABS`/`SECTIONS` are read from the exports or `helpers`, and
dictionaries come from exports or from the captured
`ctx.locale.register(namespace, dictionaries)` call in `apply(ctx)`. A
`--fields` module may export `FIELDS`, `helpers.FIELDS` or a default object or
array. A `--locales` module may export `{ en, pt, es, zh }`, `dictionaries` or
a default object; a JSON file is also accepted.

### Exit codes

- `0`: all checks pass.
- `1`: one or more problems found.
- `2`: usage or load error (missing file, unimportable module, no `Config`
  export, no `FIELDS`, no dictionaries).

### Example output

```text
threshold: field-bounds field "threshold" min 0.1 does not match schema min 0
threshold: label field "threshold" hint key "thresholdHint" is missing from locale "pt"
tabs.more: label tab label key "tabMore" is missing from locale "pt"
tabs.options: tab-shape tab descriptor needs non-empty value, labelKey, id and panelId
tabs.extra: tab-unused tab "extra" is declared in TABS but no field uses it
routes: field-category field "routes" category "private" is not declared in TABS
page: tabs-missing fields declare categories "general" and "options" but no TABS is exported; export TABS with one tab per category or use one category
routes: field-section field "routes" section "private" is not declared in SECTIONS
sections.legacy: section-unused section "legacy" is declared in SECTIONS but no field uses it
orphan: volatile-unexposed schema path "orphan" is volatile but no FIELDS entry edits it; add a FIELDS entry (hidden: true when a custom block renders it) or remove .volatile() from a legacy or internal field that can apply on the next mount
```

`--json` returns:

```json
{
  "ok": false,
  "problems": [
    {
      "rule": "field-volatile",
      "path": "threshold",
      "message": "field \"threshold\" is not marked .volatile() in Config; only volatile settings belong in the form"
    }
  ]
}
```

Rule names: `locale-ids`, `locale-keys`, `field-shape`, `field-path`,
`field-volatile`, `field-bounds`, `field-default`, `label`, `field-section`,
`section-unused`, `volatile-unexposed`, `tabs-missing`, `tab-shape`,
`tab-unused`, `field-category`.

## Files

- `scripts/check-form-schema.mjs`: CLI and option parsing.
- `scripts/form-schema/load.mjs`: imports the Config module, evaluates the
  client bundle and extracts fields, tabs, sections and dictionaries.
- `scripts/form-schema/stubs.mjs`: permissive `require` proxy, module loader
  `window` double and client context double used while evaluating metadata.
- `scripts/form-schema/check.mjs`: pure schema, dictionary and locale rules.
- `scripts/form-schema/panels.mjs`: category panel rules for `TABS` and the
  `tab`/`category` mapping on every field descriptor.

The rule engine is static and does not render the form or typecheck the
client. It needs a loadable `Config` module and either a built client bundle or
an imported metadata module; build the Host and client halves first.
