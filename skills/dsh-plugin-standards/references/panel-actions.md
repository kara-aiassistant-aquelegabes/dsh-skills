# Panel actions

A panel owns its header when the plugin renders the panel itself, including a
global sidebar page, an in-page card, and a drawer. A pane whose chrome belongs
to DSH, such as the Session right-sidebar pane, keeps the shell controls. These
rules cover the icon actions at the top-right of a plugin-owned panel header.

## Icon-only action buttons

A panel action uses the native `Button` and a native icon. Refresh, settings,
and visibility actions are icon-only: the button has no text child.

- Use `variant: 'ghost'` and the default `md` size (36 px). Adjacent action
  buttons keep that same size and align on one row.
- Render the icon at 18 px with the `Regular` weight named in the export.
- Give every icon-only button a localized `aria-label`. Wrap it in the native
  `Tooltip` with the same localized text. The icon never carries the action
  name by itself.
- A disabled action keeps its icon and accessible label. Do not replace the
  icon with text while a request is in flight.

## Refresh and settings side by side

The refresh action uses `IconRefreshOutlineRegular`. Its tooltip and accessible
name reuse the localized refresh string, for example `t('refresh')`. It has no
visible text.

The settings shortcut uses `IconSettingsOutlineRegular`, routes through the
helper in `assets/open-plugin-settings.js`, and keeps the
`data-plugin-settings-shortcut` marker.

When a header has both actions, put them in one flex group that does not wrap
between them, with a gap of 8 px. Refresh is on the left and the gear is on the
right. The gear stays the last control in the header. Other actions, including
a visibility control, sit before this pair or move to an overflow menu. On a
narrow screen the pair can move below the title as one unit; it never splits.

```js
const {
  Button,
  Tooltip,
  IconRefreshOutlineRegular,
  IconSettingsOutlineRegular,
} = require('@deepseek-ai/dsh-client-ui-primitives/client')

h(
  'div',
  { style: { display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 } },
  h(
    Tooltip,
    { label: t('refresh'), side: 'bottom' },
    h(Button, {
      'aria-label': t('refresh'),
      disabled: refreshing,
      icon: h(IconRefreshOutlineRegular, { size: 18 }),
      onClick: refresh,
    }),
  ),
  h(
    Tooltip,
    { label: t('openSettings'), side: 'bottom' },
    h(Button, {
      'aria-label': t('openSettings'),
      'data-plugin-settings-shortcut': true,
      icon: h(IconSettingsOutlineRegular, { size: 18 }),
      onClick: openSettings,
    }),
  ),
)
```

A page with only one of the two actions uses the same icon-only button without
the pair. The settings handler still shows a localized unavailable message when
`openPluginSettings` returns `false`. See
[sidebar.md](sidebar.md#required-shortcut).

## Hiding and showing a panel

A visibility control for one panel is also an opportunity to check the other
candidate panels. Run the visibility question in
[SKILL.md](../SKILL.md#visibility-across-panels) before extending the control
to any other panel.

A panel with a visibility toggle uses the native eye icons:

- While the panel is visible, show `IconEyeOutlineRegular` (`eye_open`).
- While the panel is hidden, show `IconEyeOffOutlineRegular` (`eye_hidden`).

The icon shows the current visibility. The accessible name and tooltip describe
the action the click takes: hide the panel while it is visible, show it while it
is hidden. Because the label changes with the state, do not also set
`aria-pressed`. The labels are localized and exist in all four locale
dictionaries.

```js
const label = hidden ? t('showPanel') : t('hidePanel')

h(
  Tooltip,
  { label, side: 'bottom' },
  h(Button, {
    'aria-label': label,
    icon: h(hidden ? IconEyeOffOutlineRegular : IconEyeOutlineRegular, { size: 18 }),
    onClick: () => setHidden(!hidden),
  }),
)
```

If hiding removes the panel header, the show action must remain visible
somewhere else, for example on a collapsed rail or in the panel's docking
control. That control uses the same icon for the hidden state and a localized
label for showing the panel. A hidden panel with no visible restore control is
a dead end. When the hidden state persists across reloads, the restore control
must also render on the next load.
