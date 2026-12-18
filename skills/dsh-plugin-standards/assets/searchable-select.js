/**
 * Searchable single-select field for DSH plugins.
 *
 * The file is a plain ES module with no imports. Create the component with
 * the React runtime and the native Menu and Button atoms from the plugin:
 *
 *   import { Menu, Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
 *   import { createSearchableSelect } from './searchable-select.js'
 *   const SearchableSelect = createSearchableSelect({ React, Menu, Button })
 *
 * The trigger is a native Button with the outline variant, so an unmodified
 * copy renders no raw button element.
 *
 * Props:
 *   label, value, options, onChange, placeholder, searchLabel, emptyMessage,
 *   clearLabel, disabled, portal
 * Every label and message is a localized string supplied by the caller.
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

export function createSearchableSelect({ React, Menu, Button }) {
  const h = React.createElement;

  function SearchableSelect({
    label,
    value,
    options,
    onChange,
    placeholder,
    searchLabel,
    emptyMessage,
    clearLabel,
    disabled = false,
    portal = false,
  }) {
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState('');
    const selected = options.find((option) => option.value === value);
    const visible = filterOptions(options, query);
    const items = visible.map((option) => ({
      id: String(option.value),
      label: option.label,
      disabled: option.disabled === true,
    }));

    function close() {
      setOpen(false);
      setQuery('');
    }

    const anchor = h(
      Button,
      {
        type: 'button',
        variant: 'outline',
        'aria-label': label,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        disabled,
        onClick: () => {
          if (open) close();
          else {
            setQuery('');
            setOpen(true);
          }
        },
        style: triggerStyle,
      },
      selected === undefined ? placeholder : selected.label,
    );

    return h(
      'div',
      { style: fieldStyle, 'data-searchable-select': true },
      h('span', { style: labelStyle }, label),
      h(Menu, {
        open,
        anchor,
        items,
        selectedId: selected === undefined ? undefined : String(selected.value),
        onSelect: (id) => {
          const next = options.find((option) => String(option.value) === id);
          if (next !== undefined) onChange(next.value);
          close();
        },
        onClose: close,
        search: {
          label: searchLabel,
          value: query,
          onChange: setQuery,
          clearLabel,
          emptyMessage,
        },
        maxVisibleRows: 10,
        portal,
        align: 'start',
        side: 'bottom',
      }),
    );
  }

  return SearchableSelect;
}

const fieldStyle = { display: 'flex', flexDirection: 'column', gap: 4 };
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
