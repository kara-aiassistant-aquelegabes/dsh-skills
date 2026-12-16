# Sidebar

This rule covers a plugin's global page in the left sidebar, registered into
`sidebar.panellist` and rendered in `main` under the same id. A right-sidebar
pane belongs to the Session docking surface and uses the shell's chrome, so it
does not own a top-right page header.

## Required shortcut

When a plugin has a sidebar page and plugin settings, that page includes a gear
button at the top-right corner of its page header.

- The icon is a gear: use `IconSettingsOutlineRegular` from
  `@deepseek-ai/dsh-client-ui-primitives/client` inside the native `Button`,
  or `IconSettingsOutlineMedium` for the heavier weight.
- The button has a localized `aria-label`. Wrap it in `Tooltip` when the label
  is hidden.
- Clicking it routes to the plugin settings page through
  `openPluginSettings(ctx, PACKAGE_NAME)` from
  `assets/open-plugin-settings.js`.
- The settings page is registered at bundle level (`plugins.bundle.config`) and
  its root carries `data-plugin-settings`.
- If `pluginNavigation` is unavailable, the click must not throw. Show a
  localized message such as "settings unavailable" in the page.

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

## Header pattern

Put the title block on the left and the action group on the right. The gear
button is the last control in the action group.

```js
h(
  'header',
  {
    style: {
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
    },
  },
  h('div', null, h('h1', null, t('title')), h('p', null, t('subtitle'))),
  h(
    'div',
    { style: { display: 'flex', alignItems: 'center', gap: 8 } },
    h(Button, { onClick: refresh }, t('refresh')),
    h(
      Tooltip,
      { label: t('openSettings'), side: 'bottom' },
      h(Button, {
        'aria-label': t('openSettings'),
        'data-plugin-settings-shortcut': true,
        icon: h(IconSettingsOutlineRegular, { size: 18 }),
        onClick: () => {
          if (!openSettings()) setError(t('settingsUnavailable'))
        },
      }),
    ),
  ),
)
```

The button is an icon action, so its accessible name must never be empty. The
tooltip uses the same localized label.
