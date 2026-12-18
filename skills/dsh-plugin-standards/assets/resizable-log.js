/**
 * Resizable read-only log viewer for DSH plugins.
 *
 * The file is a plain ES module with no imports. Create the component with
 * the React runtime and the native Button atom from the plugin:
 *
 *   import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
 *   import { createResizableLog } from './resizable-log.js'
 *   const ResizableLog = createResizableLog({ React, Button })
 *
 * The two height actions are native Buttons, so an unmodified copy renders
 * no raw button element.
 *
 * Props:
 *   text, label, growLabel, shrinkLabel, initialHeight, minHeight, maxHeight
 * The label and the two button labels are localized strings supplied by the
 * caller. Vertical resize is available through the text area handle and
 * through the two keyboard-reachable buttons.
 */

export function createResizableLog({ React, Button }) {
  const h = React.createElement;

  function ResizableLog({
    text,
    label,
    growLabel,
    shrinkLabel,
    initialHeight = 240,
    minHeight = 120,
    maxHeight = 600,
  }) {
    const [height, setHeight] = React.useState(initialHeight);
    const clamp = (next) => Math.min(maxHeight, Math.max(minHeight, next));

    return h(
      'div',
      { style: rootStyle, 'data-resizable-log': true },
      h(
        'div',
        { style: headerStyle },
        h('span', { style: labelStyle }, label),
        h(
          'span',
          { style: actionsStyle },
          h(
            Button,
            {
              type: 'button',
              variant: 'ghost',
              'aria-label': shrinkLabel,
              title: shrinkLabel,
              disabled: height <= minHeight,
              onClick: () => setHeight((current) => clamp(current - 40)),
              style: resizeButtonStyle,
            },
            '−',
          ),
          h(
            Button,
            {
              type: 'button',
              variant: 'ghost',
              'aria-label': growLabel,
              title: growLabel,
              disabled: height >= maxHeight,
              onClick: () => setHeight((current) => clamp(current + 40)),
              style: resizeButtonStyle,
            },
            '+',
          ),
        ),
      ),
      h('textarea', {
        readOnly: true,
        value: text ?? '',
        'aria-label': label,
        spellCheck: false,
        wrap: 'off',
        style: {
          width: '100%',
          height,
          minHeight,
          maxHeight,
          resize: 'vertical',
          overflow: 'auto',
          boxSizing: 'border-box',
          padding: 10,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          fontSize: 12.5,
          lineHeight: 1.5,
          whiteSpace: 'pre',
          color: 'var(--dsw-alias-label-primary)',
          background: 'var(--dsw-alias-bg-layer-1)',
          border: '1px solid var(--dsw-alias-border-l4)',
          borderRadius: 'var(--dsw-radius-md)',
        },
      }),
    );
  }

  return ResizableLog;
}

const rootStyle = { display: 'flex', flexDirection: 'column', gap: 4 };
const headerStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 };
const labelStyle = { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' };
const actionsStyle = { display: 'inline-flex', gap: 4 };
const resizeButtonStyle = {
  minWidth: 24,
  minHeight: 24,
  padding: 0,
  color: 'var(--dsw-alias-label-secondary)',
  background: 'transparent',
  border: '1px solid var(--dsw-alias-border-l4)',
  borderRadius: 'var(--dsw-radius-sm, 4px)',
  cursor: 'pointer',
  lineHeight: 1,
};
