/**
 * Category panel rules for settings form metadata.
 *
 * Checks that TABS descriptors are well formed and that every FIELDS
 * descriptor names a declared panel through `tab` or `category`.
 *
 * Every rule returns `{rule, path, message}` records: `tabs-missing`,
 * `tab-shape`, `tab-unused` and `field-category`.
 */

/** Whether a value is a plain object. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Whether a value is a non-empty string. */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/** Whether a field descriptor has the shape checked by checkFormSchema. */
function isFieldDescriptor(field) {
  return (
    isRecord(field) &&
    isNonEmptyString(field.key) &&
    Array.isArray(field.path) &&
    field.path.length > 0 &&
    field.path.every(isNonEmptyString)
  );
}

/** Format panel names for a problem message. */
function formatPanelList(values) {
  const quoted = values.map((value) => `"${value}"`);
  if (quoted.length <= 1) return quoted.join('');
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

/**
 * Check TABS descriptors and the panel mapping of every FIELDS descriptor.
 *
 * @param {{fields: unknown, tabs: unknown}} input - form metadata.
 * @returns {Array<{rule: string, path: string, message: string}>}
 */
export function checkPanels({ fields, tabs }) {
  const problems = [];
  const seen = new Set();
  /** Add one problem once. */
  function add(rule, problemPath, message) {
    const key = `${rule}\u0000${problemPath}\u0000${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    problems.push({ rule, path: problemPath, message });
  }

  const tabList = Array.isArray(tabs) ? tabs : undefined;
  if (tabs !== undefined && tabList === undefined) {
    add('tab-shape', 'TABS', 'TABS must be an array of tab descriptors');
  }
  const declaredTabs = new Set();
  if (tabList !== undefined) {
    if (tabList.length === 1) {
      const first = isRecord(tabList[0]) && isNonEmptyString(tabList[0].value) ? tabList[0].value : 0;
      add(
        'tab-shape',
        `tabs.${first}`,
        'TABS has one tab; a single-category page omits TABS and a multi-category page needs at least two tabs',
      );
    }
    for (const [index, tab] of tabList.entries()) {
      const value = isRecord(tab) && isNonEmptyString(tab.value) ? tab.value : undefined;
      const scope = `tabs.${value ?? index}`;
      const complete =
        isRecord(tab) &&
        ['value', 'labelKey', 'id', 'panelId'].every((name) => isNonEmptyString(tab[name]));
      if (!complete) {
        add('tab-shape', scope, 'tab descriptor needs non-empty value, labelKey, id and panelId');
      }
      if (value === undefined) continue;
      if (declaredTabs.has(value)) {
        add('tab-shape', scope, `tab value "${value}" is duplicated; TABS values must be unique`);
      } else {
        declaredTabs.add(value);
      }
    }
  }

  const hasTabs = tabList !== undefined && tabList.length > 0;
  const tabsAbsent = tabs === undefined || (tabList !== undefined && tabList.length === 0);
  const usedPanels = new Set();
  const fieldCategories = new Set();
  for (const field of Array.isArray(fields) ? fields : []) {
    if (!isFieldDescriptor(field)) continue;
    const key = field.key;
    const dotted = field.path.join('.');
    const hasTab = field.tab !== undefined && field.tab !== null;
    const hasCategory = field.category !== undefined && field.category !== null;
    if (!hasTab && !hasCategory) {
      if (hasTabs) {
        add(
          'field-category',
          dotted,
          `field "${key}" has no tab or category; every FIELDS descriptor must name its panel with tab or category`,
        );
      }
      continue;
    }
    let tab;
    let category;
    if (hasTab) {
      if (isNonEmptyString(field.tab)) tab = field.tab;
      else add('field-category', dotted, `field "${key}" tab must be a non-empty string naming a panel`);
    }
    if (hasCategory) {
      if (isNonEmptyString(field.category)) category = field.category;
      else add('field-category', dotted, `field "${key}" category must be a non-empty string naming a panel`);
    }
    if (tab !== undefined && category !== undefined && tab !== category) {
      add('field-category', dotted, `field "${key}" tab "${tab}" and category "${category}" disagree; use the same value`);
    }
    const declarations = [];
    if (category !== undefined) declarations.push(['category', category]);
    if (tab !== undefined && tab !== category) declarations.push(['tab', tab]);
    for (const [property, value] of declarations) {
      usedPanels.add(value);
      fieldCategories.add(value);
      if (hasTabs && declaredTabs.size > 0 && !declaredTabs.has(value)) {
        add('field-category', dotted, `field "${key}" ${property} "${value}" is not declared in TABS`);
      }
    }
  }

  for (const value of declaredTabs) {
    if (!usedPanels.has(value)) {
      add('tab-unused', `tabs.${value}`, `tab "${value}" is declared in TABS but no field uses it`);
    }
  }
  if (tabsAbsent && fieldCategories.size >= 2) {
    add(
      'tabs-missing',
      'page',
      `fields declare categories ${formatPanelList([...fieldCategories].sort())} but no TABS is exported; ` +
        'export TABS with one tab per category or use one category',
    );
  }
  return problems;
}
