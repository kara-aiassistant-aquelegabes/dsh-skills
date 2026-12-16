# Changelog

## 0.2.1 - 2026-12-16

### Changed

- `settings-pages.md`: document that settings-page fields must be marked
  `.volatile()` in the Host Config schema and that volatile references must be
  resolved and read live by the Host half.

## 0.2.0 - 2026-12-16

### Changed

- `settings-pages.md`: document how `plugins.bundle.config` obtains its form
  through `configForms` or its own settings route.
- `i18n.md`: separate host UI locale ids from content-language settings.
- `components.md`: state that the control rules apply to every browser surface
  and how lazy-CJS clients adapt the local assets.

## 0.1.0 - 2026-12-15

Initial release of the skill collection.

### Added

- `dsh-plugin-standards`: settings pages with category tabs, searchable single
  and multi-select components, boolean switches, a resizable log viewer, the
  required locale set (`en`, `pt`, `es`, `zh`), the sidebar settings gear, and
  the skill failure loop.
- `references/native-components.md`: curated index of native DSH components
  and a guide to every native component in an installation.
- Repository validator, tests, CI workflow, issue template, and the shared
  contribution guide.
