/**
 * Offline test harness for a bundled DSH plugin client.
 *
 * Copy this file into a plugin's `test/` folder. It evaluates the built
 * `dist/client.js` with React and native primitive stubs, captures the module
 * loader registration, applies the client to a context double and renders
 * components as plain trees for assertions.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** Module specifier of the native UI primitives kept external by the bundle. */
export const PRIMITIVES_MODULE = '@deepseek-ai/dsh-client-ui-primitives/client';

/** Native primitive names stubbed by default. */
export const PRIMITIVE_NAMES = ['SegmentedTabs', 'Menu', 'Switch', 'Checkbox', 'Input', 'Button'] as const;

/** One native primitive name stubbed by the harness. */
export type PrimitiveName = (typeof PRIMITIVE_NAMES)[number];

/** Callable stub standing in for one native UI primitive. */
export interface PrimitiveStub { (...args: unknown[]): unknown; name: string; }

/** Named native primitive stubs keyed by component name. */
export type Primitives = Record<string, PrimitiveStub>;

/** One structural node produced by the React stub. */
export interface RenderedNode { type: unknown; props: Record<string, unknown>; children: unknown[]; }

/** One recorded state setter call from the React stub. */
export interface StateUpdate { index: number; value: unknown; }

/** One effect call recorded by the React stub. */
export interface EffectRecord { deps: readonly unknown[] | undefined; cleanup: unknown; }

/** Translator function bound to a plugin locale namespace. */
export type Translate = (key: string, params?: Record<string, unknown>) => string;

/** Minimal React runtime the client bundle receives through require('react'). */
export interface ReactStub {
  createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => RenderedNode;
  useState: (initial: unknown) => [unknown, (next: unknown) => void];
  useEffect: (effect: () => unknown, deps?: readonly unknown[]) => void;
  useRef: (initial: unknown) => { current: unknown };
  useCallback: (callback: unknown) => unknown;
  useMemo: (factory: () => unknown) => unknown;
  useId: () => string;
}

/** Callable React component exported by the bundle or its helpers. */
export type ClientComponent = (props: Record<string, unknown>) => unknown;

/** Registration record handed to window.__ModuleLoader__.load. */
export interface ClientRegistration { id: string; factory: (require: (specifier: string) => unknown) => unknown; }

/** Exports returned by the client module factory. */
export interface ClientModule { inject?: string[]; apply: (ctx: ClientContextStub) => void; helpers?: Record<string, unknown>; }

/** Options accepted by slots.register; a slot keys its page by id or by key. */
export interface SlotRegistrationOptions {
  name: string; key?: string; id?: string; locale: string; [option: string]: unknown;
}

/** Slot registration captured from applying the client. */
export interface SlotRegistration { options: SlotRegistrationOptions; component: ClientComponent; }

/** One locale dictionary registration captured from applying the client. */
export interface RegisteredDictionaries { ns: string; dicts: Record<string, Record<string, string>>; }

/** Slot registry, locale and effect stubs the client context exposes. */
export interface ClientContextStub {
  effect: (callback: () => (() => void) | void, label?: string) => () => void;
  locale: {
    bind: () => Translate;
    register: (ns: string, dicts: Record<string, Record<string, string>>) => () => void;
  };
  slots: {
    inject: (name: string, callback: () => unknown) => unknown;
    register: (options: SlotRegistrationOptions, component: ClientComponent) => () => void;
  };
}

/** Options of loadClient. */
export interface LoadClientOptions {
  bundlePath?: string | URL; primitives?: Primitives; primitiveNames?: readonly string[]; states?: readonly unknown[];
}

/** Loaded bundle, hook harness and require audit. */
export interface ClientHandle {
  registration: ClientRegistration; module: ClientModule; React: ReactStub; primitives: Primitives;
  requested: string[]; effects: EffectRecord[]; stateUpdates: StateUpdate[]; resetHooks: () => void;
}

/** Options of applyClient. */
export interface ApplyClientOptions { t?: Translate; }

/** Result of applying the client to a stub context. */
export interface AppliedClient {
  ctx: ClientContextStub; registrations: SlotRegistration[]; dictionaries: RegisteredDictionaries[];
  slotInjectNames: string[]; effects: string[];
}

/** Copy an array keeping sparse holes as absent own properties. */
function copySparse(source: readonly unknown[] | undefined): unknown[] {
  const copy: unknown[] = [];
  if (source === undefined) return copy;
  for (let index = 0; index < source.length; index += 1) {
    if (Object.prototype.hasOwnProperty.call(source, index)) copy[index] = source[index];
  }
  return copy;
}

/** Check whether a value is a structural node produced by the React stub. */
export function isRenderedNode(value: unknown): value is RenderedNode {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && 'type' in value && 'props' in value;
}

/** Build one named stub per primitive, preserving its display name.
 * @param names - primitive names to stub; defaults to PRIMITIVE_NAMES.
 * @returns callable stubs keyed by primitive name. */
export function createPrimitives(names: readonly string[] = PRIMITIVE_NAMES): Primitives {
  const primitives: Primitives = {};
  for (const name of names) {
    /** Placeholder component exported under the primitive display name. */
    const component = function primitive(): null { return null; };
    Object.defineProperty(component, 'name', { value: name });
    primitives[name] = component as PrimitiveStub;
  }
  return primitives;
}

/** Evaluate the built lazy-CJS bundle and return its registration, module
 * exports and hook harness. Each call evaluates the bundle afresh.
 * @param options - bundle path, primitive stubs, primitive names and forced states.
 * @returns the loaded client handle. */
export function loadClient(options: LoadClientOptions = {}): ClientHandle {
  const source = readFileSync(options.bundlePath ?? new URL('../dist/client.js', import.meta.url), 'utf8');
  const registrations: ClientRegistration[] = [];
  const primitives = options.primitives ?? createPrimitives(options.primitiveNames);
  const forcedStates = copySparse(options.states);
  const hookValues: unknown[] = [];
  const stateUpdates: StateUpdate[] = [];
  const effects: EffectRecord[] = [];
  let stateIndex = 0;

  /** Create one React element node with normalized props. */
  function createElement(type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): RenderedNode {
    return { type, props: props ?? {}, children };
  }

  /** Provide forced or initial hook state and record every later update. */
  function useState(initial: unknown): [unknown, (next: unknown) => void] {
    const index = stateIndex;
    stateIndex += 1;
    const current = Object.prototype.hasOwnProperty.call(forcedStates, index)
      ? forcedStates[index]
      : typeof initial === 'function'
        ? (initial as () => unknown)()
        : initial;
    hookValues[index] = current;
    /** Replace the hook value and remember the update for assertions. */
    const setValue = (next: unknown): void => {
      const previous = hookValues[index];
      const value = typeof next === 'function' ? (next as (previous: unknown) => unknown)(previous) : next;
      hookValues[index] = value;
      forcedStates[index] = value;
      stateUpdates.push({ index, value });
    };
    return [current, setValue];
  }

  const React: ReactStub = {
    createElement,
    useState,
    useEffect: (effect, deps) => {
      effects.push({ deps, cleanup: effect() });
    },
    useRef: (initial: unknown) => ({ current: initial ?? null }),
    useCallback: (callback: unknown) => callback,
    useMemo: (factory: () => unknown) => factory(),
    useId: () => 'id',
  };
  const windowStub = {
    __ModuleLoader__: {
      load(definition: ClientRegistration): void {
        registrations.push(definition);
      },
    },
  };
  new Function('window', source)(windowStub);
  const registration = registrations[0];
  assert.ok(registration, 'the bundle must register itself with the module loader');
  assert.equal(typeof registration.id, 'string');
  assert.ok(registration.id !== '', 'the registration id must be a non-empty package id');
  assert.equal(typeof registration.factory, 'function', 'the registration must carry a factory(require)');
  const requested: string[] = [];
  const loaded: unknown = registration.factory((specifier: string): unknown => {
    requested.push(specifier);
    if (specifier === 'react') return React;
    if (specifier === PRIMITIVES_MODULE) return primitives;
    throw new Error(`unexpected require: ${specifier}`);
  });
  assert.ok(
    loaded !== null && typeof loaded === 'object' && typeof (loaded as { apply?: unknown }).apply === 'function',
    'the module factory must export an apply function',
  );
  const module = loaded as ClientModule;

  /** Restart hook indexing and clear recorded updates before a fresh render. */
  function resetHooks(): void {
    stateIndex = 0;
    stateUpdates.length = 0;
    effects.length = 0;
  }

  return { registration, module, React, primitives, requested, effects, stateUpdates, resetHooks };
}

/** Apply the client module to a stub context and capture its slot, locale,
 * inject and effect registrations.
 * @param module - exports returned by the client bundle factory.
 * @param options - optional translator returned by locale.bind.
 * @returns captured registrations and the context stub. */
export function applyClient(module: ClientModule, options: ApplyClientOptions = {}): AppliedClient {
  const registrations: SlotRegistration[] = [];
  const dictionaries: RegisteredDictionaries[] = [];
  const slotInjectNames: string[] = [];
  const effects: string[] = [];
  const t: Translate = options.t ?? ((key: string) => key);
  const ctx: ClientContextStub = {
    effect: (callback, label) => {
      effects.push(label ?? '');
      const cleanup = callback();
      return () => {
        if (typeof cleanup === 'function') cleanup();
      };
    },
    locale: {
      bind: () => t,
      register: (ns, dicts) => {
        dictionaries.push({ ns, dicts });
        return () => {};
      },
    },
    slots: {
      inject: (name, callback) => {
        slotInjectNames.push(name);
        return callback();
      },
      register: (slotOptions, component) => {
        registrations.push({ options: slotOptions, component });
        return () => {};
      },
    },
  };
  module.apply(ctx);
  return { ctx, registrations, dictionaries, slotInjectNames, effects };
}

/** Build a translator from a flat dictionary, filling {name} placeholders and
 * falling back to the raw key when a key is missing.
 * @param dict - dictionary keyed by message id.
 * @returns translate function compatible with the client's t prop. */
export function makeT(dict: Record<string, string>): Translate {
  /** Translate one key and fill its {name} placeholders. */
  function translate(key: string, params?: Record<string, unknown>): string {
    let text = dict[key];
    if (text === undefined) text = key;
    if (params !== undefined) {
      for (const [name, value] of Object.entries(params)) text = text.split(`{${name}}`).join(String(value));
    }
    return text;
  }
  return translate;
}

/** Render one component with a fresh hook cursor and the given props.
 * @param client - handle returned by loadClient.
 * @param component - component function from the module or its helpers.
 * @param props - props passed to the component.
 * @returns whatever the component returned, usually a rendered tree. */
export function renderComponent(
  client: ClientHandle,
  component: ClientComponent,
  props: Record<string, unknown> = {},
): unknown {
  client.resetHooks();
  return component(props);
}

/** Visit rendered nodes depth-first, descending into arrays, node children and props.children.
 * @param node - node, array or child value produced by the React stub.
 * @param visit - callback invoked for each structural node. */
export function walk(node: unknown, visit: (node: RenderedNode) => void): void {
  if (node === null || node === undefined || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (!isRenderedNode(node)) return;
  visit(node);
  const children: unknown[] = [...node.children];
  if (node.props.children !== undefined && !children.includes(node.props.children)) {
    children.push(node.props.children);
  }
  for (const child of children) walk(child, visit);
}

/** Collect every rendered node matching a predicate, in walk order.
 * @param root - rendered tree.
 * @param predicate - node matcher.
 * @returns matching nodes. */
export function findAll(root: unknown, predicate: (node: RenderedNode) => boolean): RenderedNode[] {
  const found: RenderedNode[] = [];
  walk(root, (node) => {
    if (predicate(node)) found.push(node);
  });
  return found;
}

/** Return the first rendered node whose type equals the given component or element name.
 * @param root - rendered tree.
 * @param type - component function or element name.
 * @returns first matching node or undefined. */
export function findByType(root: unknown, type: unknown): RenderedNode | undefined {
  return findAll(root, (node) => node.type === type)[0];
}

/** Serialize a rendered tree to JSON for text assertions.
 * @param node - rendered tree or child.
 * @returns JSON text, or an empty string when the value is undefined. */
export function textOf(node: unknown): string {
  return JSON.stringify(node) ?? '';
}

/** Read an object-valued prop, failing when it is missing or not an object.
 * @param node - rendered node.
 * @param key - prop name.
 * @returns the object-valued prop. */
export function recordProp(node: RenderedNode, key: string): Record<string, unknown> {
  const value = node.props[key];
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${key} must be an object`);
  return value as Record<string, unknown>;
}

/** Read an array-valued prop, failing when it is missing or not an array.
 * @param node - rendered node.
 * @param key - prop name.
 * @returns the array-valued prop. */
export function listProp<T>(node: RenderedNode, key: string): T[] {
  const value = node.props[key];
  assert.ok(Array.isArray(value), `${key} must be an array`);
  return value as T[];
}

/** Read a function-valued prop so a test can invoke it, failing when it is missing or not a function.
 * @param node - rendered node.
 * @param key - prop name.
 * @returns the callback prop. */
export function callbackProp(node: RenderedNode, key: string): (...args: unknown[]) => unknown {
  const value = node.props[key];
  assert.equal(typeof value, 'function', `${key} must be a function`);
  return value as (...args: unknown[]) => unknown;
}
