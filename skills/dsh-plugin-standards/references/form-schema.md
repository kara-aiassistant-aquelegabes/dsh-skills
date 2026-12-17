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
  Non-volatile schema fields stay out of the form.
- Numeric fields declare `min`, `max` and `step` in the schema. A missing
  schema `step` is a problem, not an implicit default.

### Client metadata

The client module (built bundle or imported metadata module) exports:

- `FIELDS` or `helpers.FIELDS`: array of field descriptors:

```js
{
  key: 'threshold',
  path: ['threshold'],
  kind: 'percent', // 'boolean', 'model', or any other kind treated as numeric
  unit: 'percent', // dictionary key, or null
  min: 0,
  max: 1,
  step: 0.01,
  category: 'general',
  descriptionKey: 'thresholdDescription', // optional
  labelKey: 'threshold', // optional; defaults to key
  defaultValue: true, // boolean fields
  inherit: true, // model fields with the 'modelSame' inherit option
}
```

- `TABS` or `helpers.TABS`: tab descriptors with a `labelKey`.
- `SECTIONS` or `helpers.SECTIONS`: section descriptors with a `labelKey`.
- Locale dictionaries as `dictionaries` or `helpers.dictionaries`, or
  registered in `apply(ctx)` through
  `ctx.locale.register(namespace, { en, pt, es, zh })`.

Dictionary ids must be exactly `en`, `pt`, `es`, `zh`. `pt-BR` and `zh-CN` are
not DSH locale ids and are rejected. Every locale must have the same flattened
key set.

### Rules checked

- Every `FIELDS` path exists in `Config.dict` and its node has
  `meta.volatile === true`.
- Every numeric field (any kind other than `boolean` and `model`) matches the
  schema `min`, `max` and `step`; a missing schema step is reported.
- Every boolean field has `defaultValue === meta.default`.
- Every field label key (`labelKey ?? key`), non-null `unit`, present
  `descriptionKey`, every `TABS` and `SECTIONS` `labelKey`, and `modelSame`
  for a model field with `inherit: true` exists in all four dictionaries.
- `en`, `pt`, `es` and `zh` dictionary ids are exact and their flattened key
  sets are equal.
- Every volatile leaf path of the schema appears in `FIELDS`; a volatile field
  without a form entry is reported. Non-volatile fields stay out of the form.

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
tabs.more: label tab label key "tabMore" is missing from locale "pt"
orphan: volatile-unexposed schema path "orphan" is volatile but no FIELDS entry edits it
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
`field-volatile`, `field-bounds`, `field-default`, `label`,
`volatile-unexposed`.

## Files

- `scripts/check-form-schema.mjs`: CLI and option parsing.
- `scripts/form-schema/load.mjs`: imports the Config module, evaluates the
  client bundle and extracts fields, tabs, sections and dictionaries.
- `scripts/form-schema/stubs.mjs`: permissive `require` proxy, module loader
  `window` double and client context double used while evaluating metadata.
- `scripts/form-schema/check.mjs`: pure schema, dictionary and locale rules.

The rule engine is static and does not render the form or typecheck the
client. It needs a loadable `Config` module and either a built client bundle or
an imported metadata module; build the Host and client halves first.
