/**
 * Open a plugin's bundle settings page from a sidebar page.
 *
 *   import { openPluginSettings } from './open-plugin-settings.js'
 *   if (!openPluginSettings(ctx, PACKAGE_NAME)) showUnavailableMessage()
 *
 * The DSH plugin manager exposes `pluginNavigation.openBundle(packageName)`
 * while the current user may read the Plugins page. No public API opens a
 * specific settings tab, so this helper waits for the settings root marked
 * `data-plugin-settings` and scrolls it into view. It returns false when the
 * navigation service is absent, throws, or refuses the package; the caller
 * shows its localized message.
 */

export function openPluginSettings(ctx, packageName, options = {}) {
  try {
    const navigation = ctx && typeof ctx.get === 'function' ? ctx.get('pluginNavigation') : undefined;
    if (navigation === undefined || navigation === null || typeof navigation.openBundle !== 'function') return false;
    const result = navigation.openBundle(packageName);
    if (result === false) return false;
    const documentRef = options.document ?? (typeof document === 'undefined' ? undefined : document);
    const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 3000;
    scrollToSettings(documentRef, timeoutMs);
    return true;
  } catch {
    return false;
  }
}

function scrollToSettings(documentRef, timeoutMs) {
  if (documentRef === undefined || documentRef === null) return;
  const started = Date.now();
  const step = () => {
    const element = documentRef.querySelector('[data-plugin-settings]');
    if (element !== null) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (Date.now() - started < timeoutMs) setTimeout(step, 150);
  };
  setTimeout(step, 200);
}
