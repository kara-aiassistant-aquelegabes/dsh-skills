# Sidebar

This rule covers a plugin's global page in the left sidebar, registered into
`sidebar.panellist` and rendered in `main` under the same id. A right-sidebar
pane belongs to the Session docking surface and uses the shell's chrome, so it
does not own a top-right page header.

## Required shortcut

When a plugin has a sidebar page and plugin settings, that page includes a gear
button at the top-right corner of its page header.

- The button is an icon-only action, built and positioned according to
  [panel-actions.md](panel-actions.md). The icon is
  `IconSettingsOutlineRegular` at 18 px from
  `@deepseek-ai/dsh-client-ui-primitives/client`, inside the native `Button`
  with `variant: 'ghost'` and the default `md` size.
- The button has a localized `aria-label`. Wrap it in the native `Tooltip` with
  the same localized text.
- Clicking it routes to the plugin settings page through
  `openPluginSettings(ctx, PACKAGE_NAME)` from
  `assets/open-plugin-settings.js`.
- The settings page is registered at bundle level (`plugins.bundle.config`) and
  its root carries `data-plugin-settings`.
- If `pluginNavigation` is unavailable, the click must not throw. Show a
  localized message such as "settings unavailable" in the page.
- When the page also has a refresh action, the two buttons sit side by side in
  the same non-wrapping action group. Refresh is on the left and the gear is on
  the right, as the last control in the header.

There is no public DSH API to deep-link a specific settings category tab. The
shortcut opens the bundle settings page and scrolls to the
`[data-plugin-settings]` root, where the first tab is selected.

## Registration pattern

```js
ctx.slots.inject('sidebar.panellist', () =>
  ctx.slots.register(
    { name: 'sidebar.panellist', id: PANEL_ID, order: 20, locale: NS, label: () => t('panel') },
    Icon,
  ),
)

ctx.slots.inject('main', () =>
  ctx.slots.register(
    {
      name: 'main',
      key: PANEL_ID,
      locale: NS,
      inject: () => ({ openSettings: () => openPluginSettings(ctx, PACKAGE_NAME) }),
    },
    Panel,
  ),
)
```

## Header

Put the title block on the left and the action group on the right. Build the
icon-only actions, the refresh and settings pair, and the header layout
according to [panel-actions.md](panel-actions.md). The gear stays the last
control in the action group. Its accessible name must never be empty, and the
tooltip uses the same localized label.

## Narrow panels

A global page can render in a 360 CSS px side panel or on a phone. Give the
page root a named size container, reduce horizontal page padding to 12px at
narrow width, and wrap page-level and local `SegmentedTabs` strips as
described in [mobile-and-narrow-panels.md](mobile-and-narrow-panels.md). The
native `SegmentedTabs` has no narrow mode, so the plugin-local CSS is required.
