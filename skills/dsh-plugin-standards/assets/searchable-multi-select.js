/**
 * Searchable multi-select field for DSH plugins.
 *
 * The file is a plain ES module with no imports. Create the component with
 * the React runtime and the native Input, Checkbox and Button atoms from the
 * plugin:
 *
 *   import { Input, Checkbox, Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
 *   import { createSearchableMultiSelect } from './searchable-multi-select.js'
 *   const SearchableMultiSelect = createSearchableMultiSelect({ React, Input, Checkbox, Button })
 *
 * The trigger is a native Button with the outline variant and the clear
 * action is a native Button with the ghost variant, so an unmodified copy
 * renders no raw button element.
 *
 * Props:
 *   label, values, options, onChange, summary, placeholder, searchLabel,
 *   emptyMessage, clearLabel, disabled
 * Every label and message is a localized string supplied by the caller.
 * `summary(selectedOptions)` returns the localized trigger text.
 */

export function filterOptions(options, query) {
  const needle = normalize(query);
  if (needle === '') return options;
  return options.filter((option) => normalize(option.label).includes(needle));
}

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();
}

export function createSearchableMultiSelect({ React, Input, Checkbox, Button }) {
  const h = React.createElement;

  function SearchableMultiSelect({
    label,
    values,
    options,
    onChange,
    summary,
    placeholder,
    searchLabel,
    emptyMessage,
    clearLabel,
    disabled = false,
  }) {
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState('');
    const rootRef = React.useRef(null);
    const inputRef = React.useRef(null);
    const selectedSet = new Set(values);
    const selectedOptions = options.filter((option) => selectedSet.has(option.value));
    const visible = filterOptions(options, query);

    function close() {
      setOpen(false);
      setQuery('');
    }

    React.useEffect(() => {
      if (!open) return undefined;
      function onPointerDown(event) {
        if (rootRef.current !== null && event.target instanceof Node && !rootRef.current.contains(event.target)) {
          close();
        }
      }
      function onKeyDown(event) {
        if (event.key === 'Escape') close();
      }
      document.addEventListener('pointerdown', onPointerDown);
      document.addEventListener('keydown', onKeyDown);
      inputRef.current?.focus();
      return () => {
        document.removeEventListener('pointerdown', onPointerDown);
        document.removeEventListener('keydown', onKeyDown);
      };
    }, [open]);

    function toggle(optionValue) {
      const next = selectedSet.has(optionValue)
        ? values.filter((item) => item !== optionValue)
        : [...values, optionValue];
      onChange(next);
    }

    const trigger = h(
      Button,
      {
        type: 'button',
        variant: 'outline',
        'aria-label': label,
        'aria-haspopup': 'true',
        'aria-expanded': open,
        disabled,
        onClick: () => {
          if (open) close();
          else setOpen(true);
        },
        style: triggerStyle,
      },
      selectedOptions.length === 0 ? placeholder : summary(selectedOptions),
    );

    const panel = open
      ? h(
          'div',
          { role: 'group', 'aria-label': label, style: panelStyle },
          h(Input, {
            ref: inputRef,
            value: query,
            onChange: (event) => setQuery(event.target.value),
            placeholder: searchLabel,
            'aria-label': searchLabel,
          }),
          visible.length === 0
            ? h('p', { role: 'status', style: emptyStyle }, emptyMessage)
            : h(
                'div',
                { style: optionsStyle },
                visible.map((option) =>
                  h(Checkbox, {
                    key: String(option.value),
                    label: option.label,
                    checked: selectedSet.has(option.value),
                    disabled: option.disabled === true,
                    onChange: () => toggle(option.value),
                  }),
                ),
              ),
          h(
            'div',
            { style: footerStyle },
            h(
              Button,
              {
                type: 'button',
                variant: 'ghost',
                disabled: values.length === 0,
                onClick: () => onChange([]),
                style: clearStyle,
              },
              clearLabel,
            ),
          ),
        )
      : null;

    return h(
      'div',
      {
        ref: rootRef,
        style: fieldStyle,
        'data-searchable-multi-select': true,
      },
      h('span', { style: labelStyle }, label),
      trigger,
      panel,
    );
  }

  return SearchableMultiSelect;
}

const fieldStyle = { position: 'relative', display: 'flex', flexDirection: 'column', gap: 4 };
const labelStyle = { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)' };
const triggerStyle = {
  minWidth: 160,
  width: '100%',
  minHeight: 32,
  padding: '6px 10px',
  textAlign: 'left',
  color: 'var(--dsw-alias-label-primary)',
  background: 'var(--dsw-alias-bg-layer-1)',
  border: '1px solid var(--dsw-alias-border-l4)',
  borderRadius: 'var(--dsw-radius-md)',
  cursor: 'pointer',
};
const panelStyle = {
  position: 'absolute',
  top: 'calc(100% + 4px)',
  left: 0,
  zIndex: 100,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  width: 'min(360px, calc(100vw - 24px))',
  maxHeight: 320,
  overflow: 'auto',
  padding: 8,
  background: 'var(--dsw-alias-bg-layer-3)',
  border: '1px solid var(--dsw-alias-border-l2)',
  borderRadius: 'var(--dsw-radius-md)',
  boxShadow: 'var(--dsw-elevation-prominent)',
};
const optionsStyle = { display: 'flex', flexDirection: 'column', gap: 6, padding: '2px 0' };
const emptyStyle = { margin: 0, padding: '8px 2px', color: 'var(--dsw-alias-label-tertiary)', fontSize: 12.5 };
const footerStyle = { display: 'flex', justifyContent: 'flex-end', paddingTop: 2 };
const clearStyle = {
  border: 0,
  background: 'transparent',
  color: 'var(--dsw-alias-state-business-primary)',
  cursor: 'pointer',
  fontSize: 12.5,
};
