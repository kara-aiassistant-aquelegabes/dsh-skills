# Host integration tests

The context double in [host-services.md](host-services.md#typing-the-context-in-tests)
covers a plugin's `apply` logic without a runtime. A test that needs real tool
registration, `SystemPrompt` sections or batch dispatch through `ctx.tools`
boots a bare Cordis composition with the real `SystemPrompt` and `ToolRuntime`
packages. This reference shows the composition, what each piece prevents, the
batch call shape, and how to dispose and clean up. It runs offline and needs
no DSH profile, source checkout or network.

Checked against DSH 0.3.0-rc.1 and Node 24 type stripping, matching the
declarations in `node_modules/@deepseek-ai/*/lib/types/`.

## Dependencies

Pin the exact host version in `devDependencies`:

```json
{
  "devDependencies": {
    "@deepseek-ai/dsh-app-boot": "0.3.0-rc.1",
    "@deepseek-ai/dsh-system-prompt": "0.3.0-rc.1",
    "@deepseek-ai/dsh-tools": "0.3.0-rc.1",
    "@deepseek-ai/dsh-skill": "0.3.0-rc.1"
  }
}
```

- `dsh-app-boot` exports `boot`.
- `dsh-system-prompt` exports `SystemPrompt` and `TOOL_ORDER_REST`.
- `dsh-tools` exports `ToolRuntime` and the `ToolDefinition` and `ToolRegistry`
  types.
- `dsh-skill` exports `SkillRegistry`. Keep it only when the mounted bundle
  declares the `skills` service or the test drives the skills registry; remove
  it when nothing in the test imports it.

The composition uses only these packages, Node builtins (`node:fs`,
`node:os`, `node:path`) and the test runner. It reads no DSH source checkout
and makes no network request.

## Session projections stub

`SystemPrompt` declares `static inject = ['sessionProjections']`. Without a
provider for that service it stays pending and never provides `systemPrompt`,
so `ToolRuntime`, which declares `static inject = ['systemPrompt']`, stays
pending too. Provide a minimal service before mounting the prompt plugin:

```ts
/** Minimal `sessionProjections` stub that lets SystemPrompt activate. */
export const SESSION_PROJECTIONS_STUB = Object.freeze({
  register: async () => ({ stateOf: () => undefined, dispose: () => {} }),
});
```

`register` returns a handle with `stateOf` and `dispose`. The stub answers
`undefined` for every projection lookup, which is the surface the prompt
service needs in a bare composition.

## Native registry root

`ToolsService` activates without a root, but `get`, `getAll` and `execute`
select a root and throw `ToolRegistryUnavailableError` when none is selected.
Create a minimal native root and call `registry.setRoot(root)` after mounting
`ToolRuntime`:

```ts
import type { ToolDefinition, ToolRegistry } from '@deepseek-ai/dsh-tools';

/** Minimal native registry root: a name map plus included registries. */
export function createNativeRoot(): ToolRegistry {
  const entries = new Map<string, ToolDefinition>();
  const included: Pick<ToolRegistry, 'get' | 'getAll'>[] = [];
  return {
    register(tool) {
      entries.set(tool.name, tool);
      return () => {
        entries.delete(tool.name);
      };
    },
    include(registry) {
      included.push(registry);
      return () => {
        const index = included.indexOf(registry);
        if (index >= 0) included.splice(index, 1);
      };
    },
    get(name) {
      return entries.get(name) ?? included.find((registry) => registry.get(name) !== undefined)?.get(name);
    },
    getAll() {
      const all = new Map<string, ToolDefinition>();
      for (const entry of entries.values()) all.set(entry.name, entry);
      for (const registry of included) {
        for (const entry of registry.getAll()) if (!all.has(entry.name)) all.set(entry.name, entry);
      }
      return [...all.values()];
    },
  };
}
```

`setRoot` returns an effect disposer. Disposing the booted context removes the
selection, so the test helper does not need to call it by hand.

## Complete composition example

`boot` takes a bin name, an absolute config path, an optional patch list and a
prepare callback. The config file is a minimal Cordis entry list: write
`[]\n` to `cordis.yml` under a temporary directory. Services mount from the
prepare callback, so the YAML file stays empty.

`settings` is the config object passed to `host.plugin(MountedBundle, settings)`.
Keep its keys to the ones declared in the plugin's `Config` schema and its
leaves as plain values (records, arrays, strings, booleans, numbers). The DSH
loader passes config through a guarded host proxy that tolerates only declared
fields, while a bare boot may not surface the same error for an extra key;
keeping the test settings to declared keys keeps the composition close to the
loader path. See
[settings-pages.md](settings-pages.md#partial-config-entries-and-schemastery-defaults)
for partial entries that keep absent fields absent.

```ts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boot } from '@deepseek-ai/dsh-app-boot';
import { SystemPrompt, TOOL_ORDER_REST } from '@deepseek-ai/dsh-system-prompt';
import { ToolRuntime } from '@deepseek-ai/dsh-tools';
import type { ToolDefinition, ToolRegistry } from '@deepseek-ai/dsh-tools';
import MountedBundle from '../dist/index.js';

/** The boot context type the composition hands back. */
export type BootContext = Awaited<ReturnType<typeof boot>>;

/** Minimal `sessionProjections` stub that lets SystemPrompt activate. */
export const SESSION_PROJECTIONS_STUB = Object.freeze({
  register: async () => ({ stateOf: () => undefined, dispose: () => {} }),
});

/** Prompt service as a class plugin so Cordis supplies its Config defaults. */
class Prompt extends SystemPrompt {
  static override Config = SystemPrompt.Config.default({ toolOrder: [TOOL_ORDER_REST] });
}

/** Tool registry as a class plugin, mounted after the prompt service. */
class Registry extends ToolRuntime {}

/** Minimal native registry root: a name map plus included registries. */
export function createNativeRoot(): ToolRegistry {
  const entries = new Map<string, ToolDefinition>();
  const included: Pick<ToolRegistry, 'get' | 'getAll'>[] = [];
  return {
    register(tool) {
      entries.set(tool.name, tool);
      return () => {
        entries.delete(tool.name);
      };
    },
    include(registry) {
      included.push(registry);
      return () => {
        const index = included.indexOf(registry);
        if (index >= 0) included.splice(index, 1);
      };
    },
    get(name) {
      return entries.get(name) ?? included.find((registry) => registry.get(name) !== undefined)?.get(name);
    },
    getAll() {
      const all = new Map<string, ToolDefinition>();
      for (const entry of entries.values()) all.set(entry.name, entry);
      for (const registry of included) {
        for (const entry of registry.getAll()) if (!all.has(entry.name)) all.set(entry.name, entry);
      }
      return [...all.values()];
    },
  };
}

/** One raw model call the test sends to the registry batch. */
export interface CallBlock {
  readonly type: 'tool-call';
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

/** Batch input of one model call, with plain string call ids. */
export interface BatchInput {
  readonly calls: readonly CallBlock[];
  readonly signal: AbortSignal;
}

/** Execution outcome the tests read from the registry. */
export interface Outcome {
  readonly isError?: boolean;
  readonly value?: unknown;
  readonly error?: { readonly message?: string } | null;
  readonly content?: readonly { readonly type?: string; readonly text?: string }[];
}

/** Narrow tools service surface the harness calls. */
export interface ToolsServiceLike {
  setRoot(root: unknown): unknown;
  get(name: string): unknown;
  execute(input: BatchInput): Promise<{
    readonly results: readonly { readonly callId?: string; readonly result?: Outcome }[];
  }>;
}

/** What one composition exposes to the tests. */
export interface Composition {
  readonly ctx: BootContext;
  readonly root: string;
}

/** Boot the prompt, the registry and the bundle under test on a bare config. */
export async function compose(overrides: Record<string, unknown> = {}): Promise<Composition> {
  const root = mkdtempSync(join(tmpdir(), 'plugin-test-'));
  const configPath = join(root, 'cordis.yml');
  writeFileSync(configPath, '[]\n');
  const settings: Record<string, unknown> = {
    enabled: true,
    ...overrides,
  };
  try {
    const ctx = await boot('plugin-test', configPath, [], async (host) => {
      host.provide('sessionProjections', SESSION_PROJECTIONS_STUB);
      await host.plugin(Prompt);
      await host.plugin(Registry);
      const tools = host.get('tools') as unknown as ToolsServiceLike | undefined;
      if (tools === undefined) throw new Error('plugin-test: the tools service did not mount');
      tools.setRoot(createNativeRoot());
      // Cordis reads static inject and static Config off the class, as the
      // loader does at startup.
      await host.plugin(MountedBundle, settings);
    });
    return { ctx, root };
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

/** Dispose the booted context and remove its temporary config directory. */
export async function cleanup(run: Composition): Promise<void> {
  try {
    await run.ctx.fiber.dispose();
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
}
```

- `class Prompt extends SystemPrompt` with
  `SystemPrompt.Config.default({ toolOrder: [TOOL_ORDER_REST] })` gives the
  prompt plugin its schema defaults, as the loader does for a class plugin.
  `TOOL_ORDER_REST` must appear once in `toolOrder`; omitting `toolOrder` uses
  lexicographic order.
- `class Registry extends ToolRuntime` mounts the tools service after the
  prompt service settles.
- `host.get('tools')` reads the booted service and `setRoot(createNativeRoot())`
  selects the native root before any tool is dispatched.
- `host.plugin(MountedBundle, settings)` mounts the built bundle as the class
  it ships. Cordis reads `static inject` and `static Config` off the class, as
  the loader does at startup, so the class plugin under test must carry them
  when it declares them.
- The temporary `cordis.yml` holds only `[]\n`; it exists because `boot`
  requires an absolute config path and loads the empty entry list.

## What fails without each piece

- No `sessionProjections` stub: `SystemPrompt` never activates, so
  `ctx.get('systemPrompt')` and `ctx.get('tools')` stay `undefined`. Boot does
  not throw; the registry simply never appears.
- No `Prompt` mounted: `ToolRuntime` waits on the `systemPrompt` service and
  `ctx.get('tools')` stays `undefined`.
- No `setRoot`: the tools service mounts but has no root; `get`, `getAll` and
  `execute` throw `ToolRegistryUnavailableError`.
- Single-call shape instead of batch: `tools.execute({ name, arguments })` is
  not a `ToolBatchInput`. Dispatch expects `{ calls: [...], signal }`; the
  wrong shape fails with `ToolBatchExecutionError` before the tool runs.
- Undeclared config property: the DSH loader passes plugin config through a
  guarded host proxy that tolerates only fields declared by the `Config`
  schema, while a bare boot may mount with an extra key and hide the mismatch.
  Keep `settings` to declared keys and pass plain leaf values.
- Temporary config directory left behind: every `boot` needs a real
  `cordis.yml` path, so the helper creates a directory under `tmpdir()`. Skip
  `rmSync(root, { recursive: true, force: true })` and the directories pile up
  in the temp directory after every test.

## Dispatching a tool call

`tools.execute` takes a `ToolBatchInput`: an array of `tool-call` blocks and an
`AbortSignal`. The runtime sends that shape for the model; a test sends the
same shape directly. The `call` helper below narrows the booted tools service
and returns one outcome:

```ts
/** Call one tool through the registry, as the model would. */
export async function call(
  ctx: BootContext,
  name: string,
  args: Record<string, unknown>,
): Promise<Outcome> {
  const registry = ctx.get('tools') as unknown as ToolsServiceLike | undefined;
  if (registry === undefined) throw new Error('test: the tools service did not mount');
  const batch = await registry.execute({
    calls: [
      {
        type: 'tool-call',
        id: 'call_1',
        name,
        arguments: JSON.stringify(args),
      },
    ],
    signal: new AbortController().signal,
  });
  const outcome = batch.results[0]?.result;
  if (outcome === undefined) throw new Error('the batch settled without a result');
  return outcome;
}
```

- `arguments` is the JSON-encoded string of the arguments object.
- `id` is the call id the runtime echoes as `callId` on the matching entry of
  `batch.results`; several calls in one batch keep that correspondence.
- Read the tool result from `batch.results[0].result`:
  - `isError` tells success from failure.
  - `value` carries the tool's declared output value.
  - `error` carries `{ message }` when the call failed.
  - `content` carries the model-facing rendered blocks, typically text blocks
    built by the tool's `render` function.

## Disposal and cleanup

The booted context exposes its Cordis fiber. `await ctx.fiber.dispose()`
unloads every mounted plugin and runs the registered effect disposers,
including tool registrations, prompt sections and the selected root.
`cleanup` disposes the context and removes the temporary config directory,
even when disposal rejects:

```ts
/** Dispose the booted context and remove its temporary config directory. */
export async function cleanup(run: { readonly ctx: BootContext; readonly root: string }): Promise<void> {
  try {
    await run.ctx.fiber.dispose();
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
}
```

Call `cleanup` from `finally` in every test or from `afterEach`/`after`. When
`boot` fails during prepare, the `compose` example already removed the temp
directory before rethrowing, so cleanup only sees successful runs.

## Related references

- [host-services.md](host-services.md): minimal `PluginContext`, typed
  `ctx.get` accessors, host service shapes, boundary casts and the plain
  context double for unit tests.
- The `coding-standards` skill covers test structure, harness layout and
  keeping test fixtures hermetic; load it for the test folder rules that apply
  alongside this composition.
