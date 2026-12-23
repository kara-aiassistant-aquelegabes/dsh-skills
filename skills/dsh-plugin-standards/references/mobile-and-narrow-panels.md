# Mobile and narrow panels

A plugin page can render in a narrow side panel or on a phone, not only on a
wide desktop. Use 360 CSS px as the reference narrow width and review every
browser surface there: global sidebar pages, settings pages and local subnavs
inside a tab.

## Native SegmentedTabs facts (DSH 0.3.0-rc.1)

Checked in the installed `@deepseek-ai/dsh-client-ui-primitives` source
(`src/client/SegmentedTabs.tsx`, `SegmentedTabs.module.css` and
`Pill.module.css`):

- The root is a `div` with `role="tablist"`. Its inline style sets
  `grid-template-columns: repeat(items.length, minmax(0, 1fr))`, so every tab
  gets one equal column and labels collide as the panel narrows. At 360 CSS px
  with the 24px desktop page padding, a 6-tab strip leaves about 50px per cell
  including the 12px padding on each side; a label such as `Estratégias` is
  wider than the cell and paints over its neighbours.
- Tab buttons come from `Pill` (`<button type="button" role="tab">`), whose base
  rules are 24px height, `0 8px` padding, 12px font size and 18px line height.
  The `.tab` class in `SegmentedTabs.module.css` overrides them to a fixed 34px
  height for the default `md` size or 30px for `sm`, 12px horizontal padding,
  14px font size and 20px line height. The tab centers its label and sets no
  `overflow`, `text-overflow`, `white-space` or `overflow-wrap` rule; a
  single-word label wider than its cell paints outside the button.
- The tab list has a 4px inset (`md`) or a 2px inset (`sm`), so the strip is
  42px or 34px tall.
- The selection indicator is an absolutely positioned
  `span[aria-hidden="true"]` direct child of the tablist. Its width is
  `calc((100% - 2 * var(--segmented-tabs-inset)) / items.length)` and its
  transform is `translateX(selectedIndex * 100%)`. The selected tab itself has
  a transparent background, the primary text color and weight 500; the
  indicator draws the selected surface.
- The component has no narrow mode, no container query and no overflow
  handling for labels. Left, Right, Home and End move focus and selection;
  `aria-selected`, `aria-controls` and the roving `tabIndex` form the ARIA
  contract.
- The column template is an inline style, so a stylesheet override of
  `grid-template-columns` needs `!important`.

Do not fork, copy or replace `SegmentedTabs`. Keep its ARIA and keyboard
contract and fix the narrow layout with plugin-local scoped CSS.

## Required behaviors

1. Narrow-width mode. Put a named size container on the plugin page root with
   `container: plugin-page / inline-size`, and scope narrow rules to
   `@container plugin-page (max-width: 640px)` so they follow the panel width,
   including a narrow side panel inside a wide viewport. Prefer the container
   query over a viewport fallback; a `@media (max-width: 640px)` rule only
   covers the phone case and misses a narrow panel inside a wide viewport. A
   strip with 2 tabs stays one row, 3 or 4 tabs wrap into 2 columns, and 5 or
   more tabs wrap into 3 columns. A strip that must stay single-line may
   scroll horizontally instead, as long as the active tab is scrolled into
   view when the selection changes.
2. No label overlap. Tabs at every width set `min-width: 0`, `height: auto`,
   `white-space: normal` and `overflow-wrap: anywhere`, with `min-height` 34px
   for `md` or 30px for `sm`, so a long label grows the tab instead of painting
   over its neighbour. Narrow tabs raise `min-height` to 44px. Never hide
   overflow or truncate a label without exposing the full name to assistive
   technology. `overflow-wrap: anywhere` also lowers the min-content width so
   a long localized word cannot push the tab wider than its grid cell.
   `min-width: 0` alone does not stop an unbreakable word from painting outside
   its cell; the wrap layout and `overflow-wrap: anywhere` do.
3. Touch targets. Every tab is at least 44px tall with padding on narrow width
   and under `@media (pointer: coarse)`, so a wide touch screen gets the same
   target size.
4. Selected state when the indicator is hidden. Hide the indicator in narrow
   mode (the example hides it for every narrow strip, including a 2-tab row)
   and give the selected tab `background: var(--dsw-alias-bg-layer-3)` and
   `border: 0.5px solid var(--dsw-alias-border-l3)`, keeping the native primary
   color and weight. The indicator geometry assumes a single equal-width row.
5. Page padding. Use 12px horizontal page padding at narrow width. A container
   cannot style itself through its own container query, so apply the narrow
   padding to an inner content wrapper (preferred, because it tracks the panel
   width) or use a viewport media query for the page root. Padding set as an
   inline style needs `!important` in a stylesheet rule; moving it to a class
   avoids that.
6. Settings pages and local subnavs. Settings pages, global sidebar pages and
   subnavs inside a tab follow the same rules. Give the page root the container
   and every `SegmentedTabs` strip a wrapper element with a data attribute. A
   settings page root keeps `data-plugin-settings` and adds the page container.

## Plugin-local pattern

The page root carries the container and an inner content wrapper carries the
page padding. Each `SegmentedTabs` strip sits in a wrapper with
`data-plugin-tabs`. The selector counts tabs with `:has()`; a plugin that
prefers an explicit attribute can set `data-tab-count` from `items.length` and
match that instead. Use plugin-specific names in production (for example
`data-<plugin>-page`, `data-<plugin>-tabs` and container `<plugin>-page`) so
two mounted plugin pages never match each other's rules; the example writes
`plugin` as the placeholder.

```css
/* Verified against DSH 0.3.0-rc.1 SegmentedTabs: [role="tablist"], [role="tab"]
   and a span[aria-hidden="true"] indicator. Re-check after a DSH upgrade. */
[data-plugin-page] {
  container: plugin-page / inline-size;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

[data-plugin-page] [data-plugin-content] {
  padding: 20px 24px 40px;
}

[data-plugin-page] [data-plugin-tabs] > [role="tablist"] > [role="tab"] {
  min-width: 0;
  height: auto;
  min-height: 34px;
  white-space: normal;
  overflow-wrap: anywhere;
}

[data-plugin-page] [data-plugin-tabs] > [role="tablist"]:where([data-size="sm"]) > [role="tab"] {
  min-height: 30px;
}

@container plugin-page (max-width: 640px) {
  [data-plugin-page] [data-plugin-content] {
    padding: 14px 12px 32px;
  }

  [data-plugin-page] [data-plugin-tabs] > [role="tablist"] {
    gap: 4px;
  }

  [data-plugin-page] [data-plugin-tabs] > [role="tablist"]:has(> [role="tab"]:nth-of-type(3)) {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  }

  [data-plugin-page] [data-plugin-tabs] > [role="tablist"]:has(> [role="tab"]:nth-of-type(5)) {
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  }

  [data-plugin-page] [data-plugin-tabs] > [role="tablist"] > span[aria-hidden="true"] {
    display: none;
  }

  [data-plugin-page] [data-plugin-tabs] > [role="tablist"] > [role="tab"] {
    box-sizing: border-box;
    width: auto;
    min-width: 0;
    height: auto;
    min-height: 44px;
    padding: 8px 10px;
    justify-content: center;
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: 18px;
    font-size: 13px;
    text-align: center;
  }

  [data-plugin-page] [data-plugin-tabs] > [role="tablist"] > [role="tab"][aria-selected="true"] {
    background: var(--dsw-alias-bg-layer-3);
    border: 0.5px solid var(--dsw-alias-border-l3);
  }
}

@media (pointer: coarse) {
  [data-plugin-page] [data-plugin-tabs] > [role="tablist"] > [role="tab"] {
    box-sizing: border-box;
    height: auto;
    min-height: 44px;
    padding: 8px 10px;
  }
}
```

Keep the 3 or 4 tab rule before the 5 or more rule: both match a 5+ tab strip
and the later rule wins, giving it 3 columns. The tab selectors have higher
specificity than the native `.tab`, `.tabs[data-size='sm'] .tab` and
`.tab[aria-selected='true']` rules, so their height and transparent selected
background are overridden without `!important`. Only the inline column template
needs `!important`. The selected tab border stays inside its cell because
`box-sizing: border-box` is set.

The base tab rule before the container query keeps the no-overlap guarantee at
wide widths too: a long label wraps and grows the tab instead of painting over
its neighbour, while the narrow rule later in the stylesheet raises the minimum
height to 44px. The `:where([data-size="sm"])` selector keeps the `sm` base
rule at the same specificity as the narrow rule, so the later narrow rule
wins. With ordinary labels the wide tabs keep their native 34px (or 30px)
height.

The markup keeps the native component and injects the style once from the page
root:

```js
const h = React.createElement;

function Page({ t, items, value, onChange }) {
  return h(
    'div',
    { 'data-plugin-page': '' },
    h('style', { 'data-plugin-page-style': true }, PAGE_STYLES),
    h(
      'div',
      { 'data-plugin-content': '' },
      h(
        'div',
        { 'data-plugin-tabs': '' },
        h(SegmentedTabs, { items, value, onChange, label: t('settingsCategories') }),
      ),
    ),
  );
}
```

In TSX, render `<style>{PAGE_STYLES}</style>` inside the page root. Do not rely
on a class hashing trick; the scoped selectors use the plugin's own data
attributes and the native role attributes.

When the page keeps its wide padding on the root as an inline style (as the
`dsh-trading-process` page does), a root padding rule needs `!important` and a
container query cannot target the container itself. Use an inner content
wrapper as above, or fall back to a viewport media query for the root:

```css
@media (max-width: 640px) {
  [data-plugin-page] {
    padding: 14px 12px 32px !important;
  }
}
```

That media query follows the viewport, so it misses a narrow side panel inside
a wide viewport. The container query on the page root is preferred for panel
width.

## Horizontal scroll alternative

When a strip must stay on one line, let it scroll instead of wrapping. Override
the inline columns, size columns to their content, hide the indicator and keep
the selected tab surface:

```css
@container plugin-page (max-width: 640px) {
  [data-plugin-page] [data-plugin-tabs] > [role="tablist"] {
    grid-template-columns: none !important;
    grid-auto-flow: column;
    grid-auto-columns: max-content;
    overflow-x: auto;
  }

  [data-plugin-page] [data-plugin-tabs] > [role="tablist"] > [role="tab"] {
    white-space: nowrap;
  }
}
```

Use this block in place of the 3-or-4 and 5-or-more column rules from the
wrap pattern, not alongside them. Those `:has()` rules are more specific than
the plain tablist selector here, so with both blocks in one stylesheet their
`grid-template-columns: repeat(...) !important` still wins: the strip renders
as one row with squeezed explicit columns followed by content-sized implicit
columns, and the `white-space: nowrap` labels overflow the squeezed cells. A
page that mixes wrapping and scrolling strips needs distinct wrapper markers,
for example `data-plugin-tabs="wrap"` and `data-plugin-tabs="scroll"`, with
the wrap selectors scoped to the wrapping marker.

The rest of the narrow rules still apply: 44px height, padding, hidden
indicator, selected background and border. When the value changes, scroll the
selected tab into view without moving the page, for example
`document.getElementById(activeTabId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })`.
The native keyboard handling already focuses the new tab.

## Ownership

The narrow mode belongs upstream in DSH's `SegmentedTabs` primitive. Until the
installed DSH version ships it, the plugin-local scoped CSS in this reference
is required wherever the plugin uses `SegmentedTabs`. Do not copy the
component's source into the plugin or replace its tablist with a custom one;
keep importing the native atom from
`@deepseek-ai/dsh-client-ui-primitives/client`. Re-verify the DOM hook
(`[role="tablist"]`, `[role="tab"]` and the `span[aria-hidden="true"]`
indicator) after each DSH upgrade and update the verified-version comment in
the plugin CSS, and note the missing narrow mode upstream when a new DSH
version still ships the one-row component. The pattern here was verified
against DSH `0.3.0-rc.1`.

## Review acceptance criteria

- A 360 CSS px narrow viewport and a 360 CSS px side panel inside a wide
  viewport both get the narrow layout. A viewport media query alone fails the
  second case.
- The page has no horizontal overflow. A horizontally scrolling tab strip is
  the only allowed exception.
- Every tab label is fully readable in `en`, `pt`, `es` and `zh` at any panel
  width; no label overlaps another tab or leaves its tab. A truncated label
  keeps an accessible full name.
- Every tab is at least 44px tall on narrow width and on a coarse pointer, with
  visible padding.
- With the sliding indicator hidden, the selected tab has the visible
  background and border and keeps the primary color and weight.
- Left, Right, Home and End move focus and selection. `role="tablist"`,
  `role="tab"`, `aria-selected`, `aria-controls`, `aria-labelledby`, matching
  `id` and `panelId`, and roving `tabIndex` are intact.
- A 2-tab strip stays one row, 3 or 4 tabs wrap into 2 columns and 5 or more
  tabs wrap into 3 columns, or the scroll alternative keeps the active tab in
  view.
- Page horizontal padding is 12px at narrow width, and above the breakpoint
  the wide layout keeps one equal-width row, a visible sliding indicator and
  the native 34px or 30px height when labels fit; a long label grows its tab
  instead of overlapping its neighbour.

## Related

- [components.md](components.md): `SegmentedTabs` usage and the other native
  atoms.
- [native-components.md](native-components.md): installed atom index and where
  to find every native component.
- [settings-pages.md](settings-pages.md): settings page slots, tabs and layout.
- [sidebar.md](sidebar.md): global sidebar page registration and header.
- [plugin-audit.md](plugin-audit.md): what the static audit checks and its
  limits.
