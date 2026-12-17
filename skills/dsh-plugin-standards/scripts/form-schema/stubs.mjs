/**
 * Permissive stand-ins used to evaluate client metadata without a browser:
 * a property-absorbing proxy for external modules, a `require` stub and a
 * client context double that captures locale and slot registrations.
 */

/**
 * Build a callable proxy that absorbs any property access or call.
 *
 * Used for the external `react` and primitives modules and for unknown client
 * context services while evaluating metadata.
 *
 * @returns {Function}
 */
export function createPermissiveStub() {
  const target = function stub() {};
  const proxy = new Proxy(target, {
    get(_target, property) {
      if (property === 'then') return undefined;
      if (property === 'name') return 'stub';
      if (property === 'prototype') return target.prototype;
      if (property === Symbol.toPrimitive) return () => '';
      if (property === Symbol.iterator) return function* empty() {};
      return proxy;
    },
    apply() {
      return proxy;
    },
    construct() {
      return proxy;
    },
    has() {
      return false;
    },
  });
  return proxy;
}

/**
 * Build the `require` stub handed to a client factory.
 *
 * @param {string[]} [requested] - optional list that records requested specifiers.
 * @returns {(specifier: string) => unknown}
 */
export function createRequireStub(requested = []) {
  const modules = new Map();
  return (specifier) => {
    requested.push(specifier);
    if (!modules.has(specifier)) modules.set(specifier, createPermissiveStub());
    return modules.get(specifier);
  };
}

/**
 * Build a client context double that records locale and slot registrations.
 *
 * @returns {{ctx: object, state: {localeRegistrations: Array<{namespace: string, dictionaries: object}>, slotRegistrations: object[], errors: string[]}}}
 */
export function createCtxStub() {
  const unknown = createPermissiveStub();
  const noop = () => {};
  const state = { localeRegistrations: [], slotRegistrations: [], errors: [] };
  const base = {
    locale: {
      register(namespace, dictionaries) {
        state.localeRegistrations.push({ namespace, dictionaries });
        return noop;
      },
      bind() {
        return (key) => key;
      },
    },
    effect(fn) {
      try {
        const dispose = fn();
        return typeof dispose === 'function' ? dispose : noop;
      } catch (error) {
        state.errors.push(error instanceof Error ? error.message : String(error));
        return noop;
      }
    },
    slots: {
      inject(_name, fn) {
        try {
          return typeof fn === 'function' ? fn() : undefined;
        } catch (error) {
          state.errors.push(error instanceof Error ? error.message : String(error));
          return undefined;
        }
      },
      register(options) {
        state.slotRegistrations.push(options);
        return noop;
      },
    },
    get() {
      return undefined;
    },
  };
  const ctx = new Proxy(base, {
    get(target, property) {
      if (property in target) return target[property];
      if (typeof property === 'symbol') return Reflect.get(target, property);
      return unknown;
    },
  });
  return { ctx, state };
}
