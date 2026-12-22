# Host services and plugin typing

A DSH plugin runs inside Cordis and reaches the host through the context
passed to `apply(ctx, rawConfig)`. The host context carries typed services
(`ctx.agents`, `ctx.tools`, `ctx.webServer`) and generic lookups through
`ctx.get(name)`. This reference covers the minimal context interface a plugin
declares, the typed accessor for `ctx.get`, the shapes of the host services a
plugin commonly touches, when a boundary cast is justified, the ambient
declaration for an untyped dependency, and how to narrow the context in tests.

The companion `coding-standards` skill owns the general TypeScript rules; this
reference applies them to the DSH host boundary.

## Checked version

Checked against DSH 0.3.0-rc.1, from the declarations bundled with the
installed `@deepseek-ai/dsh` package (`node_modules/@deepseek-ai/*/lib/types/`).
Those declarations describe internal host types and may change between DSH
releases. Re-read the installed `.d.ts` files after upgrading DSH before
changing a service interface, a method signature, or a cast. When the
installed declaration and this reference disagree, the installed declaration
wins.

## Minimal plugin context

Do not import the full Cordis `Context` for `apply`. Model only the fields the
plugin reads, so the entry point can be typed, tested and kept free of `any`.
A plugin that imports host types declares those packages in
`peerDependencies` and pins the same packages in `devDependencies` (see
[Dependencies and type-only imports](#dependencies-and-type-only-imports)).

```ts
import type { Agent, AgentHandle, AgentOptions } from '@deepseek-ai/dsh-agent';
import type { SessionId } from '@deepseek-ai/dsh-session';

/** Agents service surface the plugin calls; only the methods it uses. */
export interface AgentRegistryLike {
  get?(id: SessionId): Agent | undefined;
  list?(): readonly Agent[];
  create(options: {
    readonly sessionId: SessionId;
    readonly meta?: { readonly cwd?: string; readonly agentPreset?: string };
    readonly agentOptions?: AgentOptions;
  }): Promise<AgentHandle>;
  resume(options: { readonly resumeSessionId: SessionId }): Promise<AgentHandle>;
}

/** Minimal route registration surface when the plugin does not import WebServer. */
export interface WebServerLike {
  register?(route: {
    kind: 'exact' | 'prefix';
    path: string;
    handler: (req: unknown, res: unknown) => void | Promise<void>;
  }): (() => void) | void;
}

/** Narrow Cordis surface of apply(ctx, rawConfig). */
export interface PluginContext {
  /** Required when the entry declares `inject = ['agents']`. Optional otherwise. */
  readonly agents: AgentRegistryLike;
  get?(name: string): unknown;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  effect?(callback: () => (() => void) | void, label?: string): unknown;
  inject?(deps: readonly string[], callback: (scope: PluginContext) => void): unknown;
  logger?: { warn?(message: string): void };
  readonly tools?: { register?(tool: unknown): (() => void) | void };
  readonly webServer?: WebServerLike;
}
```

- **Required versus optional `agents`.** A plugin that cannot work without the
  agents service exports `export const inject = ['agents'];` and types
  `agents` as required. A plugin that still has work to do when the service is
  absent types `readonly agents?: AgentRegistryLike;` and guards before use.
  Do not list an optional service in `inject`: a required dependency holds the
  whole entry pending in profiles where that service never loads.
- **Optional methods.** Keep `get`, `on`, `effect`, `inject`, `logger`,
  `tools` and `webServer` optional so a test double or a host without that
  service still typechecks. Narrow the optional function with `typeof` or `?.`
  before calling it.
- **Type only what is read.** `logger` above models the one severity method
  the plugin calls; add `info`, `error`, `debug` only when used. The host
  logger is callable for a named logger (`ctx.logger('name').warn(...)`) and
  keeps a buffer; [live-reload.md](live-reload.md) covers the buffer shape.
- **Events.** Type listeners as `(...args: unknown[]) => void` and narrow the
  payload inside, or add one overload for the single event the plugin
  consumes. The host passes a waterfall continuation as an extra argument on
  hook events; model it in the listener type when the plugin calls `next`.
- **`rawConfig`.** The loader passes the parsed configuration. Type the
  parameter as `unknown` (or the schema type exported from `config.ts`) and
  read volatile fields through the Config module; see
  [settings-pages.md](settings-pages.md). Schemastery can materialize absent
  nested fields on a `z.object` entry before the plugin reads the config; see
  [settings-pages.md](settings-pages.md#partial-config-entries-and-schemastery-defaults).
- **Real types or local protocols.** When the plugin declares the host
  package and wants the full contract, use the imported type directly, for
  example `readonly agents: AgentRegistry;` or `readonly webServer?: WebServer;`.
  Otherwise model the methods it calls as in `AgentRegistryLike`. A real
  `AgentRegistry` satisfies the narrower protocol structurally.

## Typing ctx.get

The Cordis declaration exposes `get(name: string, strict?: boolean): any` for
unknown keys. The narrow `get?(name: string): unknown` above turns every result
into `unknown`; never annotate a call site with `any` or cast inline. Keep one
typed accessor in the plugin and resolve every lookup through it:

```ts
/** Read one optional host service from the narrow plugin context. */
export function readService<T>(ctx: PluginContext, name: string): T | undefined {
  if (typeof ctx.get !== 'function') return undefined;
  const value = ctx.get(name);
  return value === null || value === undefined ? undefined : (value as T);
}
```

`readService` is the single boundary where `unknown` becomes a service type.
`T` is either the imported service type, when the plugin depends on the
package, or a structural interface owned by the plugin. Either way the result
is still optional and is guarded at the call site; with a local interface,
keep members optional or narrow them so a partial service or an older host
fails soft:

```ts
/** Only what the plugin reads from ctx.sessionTitle. */
interface SessionTitleLike {
  get?(session: unknown): { readonly title?: unknown } | null | undefined;
}

const titleService = readService<SessionTitleLike>(ctx, 'sessionTitle');
const rawTitle = titleService?.get?.(session);
const title = typeof rawTitle?.title === 'string' ? rawTitle.title.trim() : '';
```

- **Narrow optional methods.** Check `typeof service.method === 'function'`
  before invoking a method that may be missing, or use `?.`. A partial record
  returned by a test double or an older host then follows the same fallback
  path as an absent service.
- **Prefer a property check when the cast would hide a required shape.** For a
  service whose result drives side effects, validate the methods or fields the
  code reads before using them instead of trusting `T`.
- **Models only what is read.** A local interface does not redeclare the whole
  host class; a field read by the plugin is typed as the narrow type it is
  used as (`string`, a union, or `unknown` narrowed by a guard).
- **Call methods on the service object.** Keep the receiver when a method is
  extracted for a guard (`const register = service?.register`) and invoke it
  with `register.call(service, ...)`; a detached class method loses `this`.
  A cast to a function type detaches the method the same way:
  `const listModels = llm.listModels as (providerId: string) => Promise<ModelInfo[] | undefined>;`
  followed by `await listModels(provider.id)` calls with no receiver. Host
  services such as `LlmRuntime.listModels` are class methods that call
  `this.registration(provider)`, so each call fails with
  `Cannot read properties of undefined (reading 'registration')`. Keep the
  method-call form on the service object
  (`await llm.listModels(provider.id)`), bind explicitly
  (`llm.listModels.bind(llm)` or `.call(...)`), or wrap the call in an arrow
  that closes over the service (`(id) => llm.listModels?.(id)`). Do not
  extract a method purely to satisfy an optional-member protocol; model the
  member as an optional method called on the object, as `AgentRegistryLike.get?`
  does above.
- **Never `any`.** The plugin audit rejects `: any`, `as any`, `any[]` and
  generic or union uses; see [plugin-audit.md](plugin-audit.md). Use `unknown`
  with a guard or explore a structural interface.

### Waiting for a service that may mount later

A service is not guaranteed to exist when `apply` runs. `ctx.inject(['name'],
callback)` runs the callback now when the service is present and later when it
mounts. Register resources inside the callback and clean them up through
`ctx.effect`, so a reload disposes them:

```ts
export const inject = ['agents'];

export function apply(ctx: PluginContext, rawConfig?: unknown): void {
  /** Register the route and return its disposer. */
  const mount = (scope: PluginContext): void => {
    const webServer = scope.webServer ?? readService<WebServerLike>(scope, 'webServer');
    const register = webServer?.register;
    if (typeof register !== 'function') return;
    scope.effect?.(
      () =>
        register.call(webServer, {
          kind: 'prefix',
          path: '/api/my-plugin',
          handler: () => {},
        }),
      'my-plugin: route',
    );
  };
  // webServer may mount after this plugin; inject waits for it.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], mount);
  } else {
    // A context double without inject, or a host that already has the service.
    mount(ctx);
  }
}
```

A context double in tests may call the callback immediately with itself; see
[Typing the context in tests](#typing-the-context-in-tests). A route or tool
registered without `ctx.effect` survives a remount and can collide with the new
generation; see [live-reload.md](live-reload.md).

## Service table

| Context key | Package and exported types | Surface the plugin reads | Local interface? |
|---|---|---|---|
| `agents` | `@deepseek-ai/dsh-agent`: `AgentRegistry`, `Agent`, `AgentHandle`, `AgentOptions`, `CreateAgentOptions`, `ResumeAgentOptions`; `SessionId` from `@deepseek-ai/dsh-session` | `get(id)`, `list()`, `create(options)`, `resume(options)`, `createFromData`, `currentInitiator`, `withInitiator`, `turnBoundaryOf` | Only the methods called; domain shapes can still import `Agent` and `SessionId` |
| `sessionPersistence` | `@deepseek-ai/dsh-session-persistence`: `SessionPersistence`, `SessionPersistenceSnapshot`, `SessionHandle`, `SessionAccess`; `SessionHeader` from `@deepseek-ai/dsh-session` | `list()`, `stat(id)`, `open(id, access)`, `flush()` | Yes when only `list` or `stat` is read and the package is not a dependency |
| `workspaceRegistry` | `@deepseek-ai/dsh-workspace`: `WorkspaceRegistry`, `Workspace`, `WorkspaceId` | `resolveByPath(path)`, `list()`, `get(id)`, `archivedSessionIds`, archive and pin methods | Yes when only `archivedSessionIds` is filtered |
| `sessionTitle` | `@deepseek-ai/dsh-session-title`: `SessionTitleService`, `SessionTitleSnapshot` | `get(session)`, `rename(session, title)`, `refresh(session, signal?)` | Yes when only reading the title |
| `userQuestions` | `@deepseek-ai/dsh-user-questions`: `UserQuestionService`, `AskUserQuestionRequest`, `AskUserQuestionAnswer`, `AskUserQuestionItem`, `AskUserQuestionOption`, `AskUserQuestionAnswerItem` | `ask(request)`, `askTimed(...)`, `answer(...)`, `attachWait(...)` | Yes when only calling `ask` |
| `attachments` | `@deepseek-ai/dsh-attachment`: `AttachmentStore`, `SaveImageAttachment`, `ImageAttachmentRef`, `SaveFileAttachment`, `FileAttachmentRef`, `StoredImageAttachment`, `AttachmentAdmissionPart` | `saveImage`, `saveImages`, `validateImage`, `readImage`, `saveFile`, `saveFileStream`, `admitPromptContent`, `imageLimits`, `isAttachmentError` | Yes when saving one image or file |
| `llm` | `@deepseek-ai/dsh-llm`: `LlmRuntime`, `LlmProviderInfo`, `LlmModelInfo`, `GenerateOptions`, `UserMessage`, `ContentBlock`, `createUserMessage` | `listProviders()`, `listModels(provider)`, `stream(options)` | Yes when only building a model catalog |
| `webServer` | `@deepseek-ai/dsh-host-webserver`: `WebServer`, `WebRoute`, `WebResourceRoute`, `WebAuthenticationRule` | `register(route)`, `registerUpgrade`, `registerFallback`, `tapIndex`, `getOrigin()` | Yes for a single handler; a minimal route shape avoids the package dependency |
| `tools` | `@deepseek-ai/dsh-tools`: `ToolsService`, `ToolRegistry`, `ToolDefinition`, `defineTool`, `ToolRunContext` | `register(tool)`, `get(name, scope?)`, `getAll(scope?)`, `execute(input)` | Yes when only registering; use `defineTool` when defining tools |
| `agentDefaultModel` | `@deepseek-ai/dsh-agent-default-model`: `AgentDefaultModelConfig`; `ModelSelection` from `@deepseek-ai/dsh-agent` | `currentSelection()`, `saveSelection(next)` | Yes when only reading the fallback selection |

## Service shapes and snippets

The snippets show the declarations as of 0.3.0-rc.1 in the narrowest useful
form. A plugin that declares the package uses the imported types; a plugin
that does not declares a local structural interface with the fields it reads.
Each snippet assumes the context property carries the service type or a local
interface with the same required signature; when a member is optional in the
local protocol, guard it with `typeof` or call it with `?.` first.
Each snippet resolves an optional service through `readService`, which
returns `undefined` when the service is absent. A plugin whose
`PluginContext` declares a service property directly, such as `tools` or
`webServer`, can read `ctx.<name>` and guard it the same way. `ctx.agents` is
shown as the required direct property.

### agents

`@deepseek-ai/dsh-agent` exports the `AgentRegistry` service class (also the
default export), the `Agent` live handle, `AgentHandle`, `AgentOptions`,
`CreateAgentOptions`, `ResumeAgentOptions`, `AgentFactory` and `ModelSelection`.
`SessionId` is exported by `@deepseek-ai/dsh-session` as both a branded type
and a constructor function.

```ts
import type { Agent, AgentHandle, AgentOptions } from '@deepseek-ai/dsh-agent';
import { SessionId } from '@deepseek-ai/dsh-session';

const agent: Agent | undefined = ctx.agents.get(SessionId(id));
const live: readonly Agent[] = ctx.agents.list();
const handle: AgentHandle = await ctx.agents.create({
  sessionId: SessionId(id),
  meta: { cwd, agentPreset: 'default' },
  agentOptions: { provider, model } satisfies AgentOptions,
});
// The owner disposes the handle; it stops the loop and unwinds the scope.
await handle.dispose();
```

- `Agent` exposes `id`, `session`, `options`, `model`, `inbox`, `status`, `ctx`
  and the driving methods `cancel`, `whenIdle`, `runMaintenance`, `send`,
  `followup`, `steer` and `inject`. The inbox methods take a full `UserMessage`
  built with `createUserMessage`; never pass a raw string.
- `AgentOptions` carries `provider?`, `model?`, `reasoningEffort?` and
  `maxTokens?`. `create` takes `sessionId` and optional `meta` (`cwd`,
  `parentSession`, `isSeeded`, `origin`, `delegationDepth`, `agentPreset`),
  `agentOptions`, `seed`, `parentSource`, `signal` and `setup`. `resume` takes
  `resumeSessionId`, `agentOptions`, `signal` and `setup`.
- `SessionId` is a runtime value: `SessionId(id)` brands a string. Keep the
  `import` (not `import type`) where the constructor is called.
- A plugin that does not depend on the package declares an `AgentRegistryLike`
  protocol as in [Minimal plugin context](#minimal-plugin-context).

### sessionPersistence

`@deepseek-ai/dsh-session-persistence` exports the abstract
`SessionPersistence` service, `SessionPersistenceSnapshot`, `SessionHandle`,
`SessionAccess` (`'read' | 'write'`) and `SessionHeader` (re-exported from
`@deepseek-ai/dsh-session`).

```ts
import type { SessionHeader, SessionId } from '@deepseek-ai/dsh-session';
import type {
  SessionHandle,
  SessionPersistence,
  SessionPersistenceSnapshot,
} from '@deepseek-ai/dsh-session-persistence';

const persistence = readService<SessionPersistence>(ctx, 'sessionPersistence');
const snapshots: readonly SessionPersistenceSnapshot[] = (await persistence?.list()) ?? [];
const snapshot = await persistence?.stat(SessionId(id));
const header: SessionHeader | undefined = snapshot?.header;
const handle: SessionHandle | undefined = await persistence?.open(SessionId(id), 'read');
if (handle) {
  try {
    const { events } = await handle.read();
    // ...
  } finally {
    await handle.close();
  }
}
```

- `list()` returns the snapshots the backend observes; `stat(id)` returns
  `undefined` when the session does not exist. `open(id, access)` rejects when
  the session is missing, and `access: 'write'` rejects while another owner
  holds write ownership; `access: 'read'` works alongside a writer.
- `SessionPersistenceSnapshot` carries `header`, `revision`,
  `formatStatus?` (`'current' | 'migration-required'`), `eventCount?`,
  `sizeBytes?` and `location?`. `SessionHeader` carries `version`, `id`,
  `createdAt`, `cwd?`, `parentSession?`, `isSeeded`, `origin?`,
  `delegationDepth?` and `agentPreset?`.
- `SessionHandle` has `id`, `header`, `inheritedEventCount`, `access`, `read`,
  `append`, `flush` and `close`. Reading a stored session needs only `open`
  and `read`; close the handle in a `finally` block.
- Local structural version when the package is not a dependency: make `list?`
  and `stat?` optional and shape each snapshot as `{ readonly header?: ... }`
  with only the header fields read. The real `list` returns snapshots directly,
  not strings.

### workspaceRegistry

`@deepseek-ai/dsh-workspace` exports `WorkspaceRegistry`, `Workspace`,
`WorkspaceId` (type and constructor) and the session activity types.

```ts
import type { SessionId } from '@deepseek-ai/dsh-session';
import { WorkspaceId } from '@deepseek-ai/dsh-workspace';
import type { Workspace, WorkspaceRegistry } from '@deepseek-ai/dsh-workspace';

const registry = readService<WorkspaceRegistry>(ctx, 'workspaceRegistry');
const workspace: Workspace | undefined = await registry?.resolveByPath(path);
const byId: Workspace | undefined = registry?.get(WorkspaceId(id));
const all: readonly Workspace[] = registry?.list() ?? [];
const archived: readonly SessionId[] = registry?.archivedSessionIds ?? [];
```

- `resolveByPath(path)` resolves an existing workspace for a directory path
  and returns `undefined` when none matches. `get(id)` and `list()` read the
  registry synchronously. `archivedSessionIds` is a getter over the
  registry-global archive set.
- `Workspace` carries `id`, `path`, `title`, `createdAt`, `updatedAt`,
  `sessionIds`, `getSessionHeaders()`, `setTitle`, `attachSession`,
  `insertSessionBefore`, `detachSession` and `status()`.
- A plugin that only filters archived sessions can model
  `{ readonly archivedSessionIds?: readonly string[] }` locally and skip the
  dependency. Normalize the ids to strings before comparing.

### sessionTitle

`@deepseek-ai/dsh-session-title` exports `SessionTitleService`,
`SessionTitleSnapshot`, `SessionTitleProvider`, `SessionTitleSource` and the
normalization helpers.

```ts
import type { SessionTitleService, SessionTitleSnapshot } from '@deepseek-ai/dsh-session-title';

const titleService = readService<SessionTitleService>(ctx, 'sessionTitle');
const snapshot: SessionTitleSnapshot | undefined = titleService?.get(agent.session);
const title = snapshot?.title ?? '';
const renamed = titleService?.rename(agent.session, 'Release notes');
```

- `get(session)` returns the current snapshot, or `undefined` before a title
  exists; `rename(session, title)` returns the new snapshot and `refresh`
  recomputes one. In 0.3.0-rc.1 `get` always returns a snapshot object, not a
  string. A local interface that also accepts a string is only for a plugin
  supporting an older host; normalize it to `.title`.
- `SessionTitleSnapshot` extends the event data with `eventSeq` and
  `updatedAt`: `title`, `messageSeqs`, `source` (`fallback`, `provider` or
  `user`). A local read-only interface needs only
  `get?(session: unknown): { readonly title?: unknown } | null | undefined`.

### userQuestions

`@deepseek-ai/dsh-user-questions` exports the `UserQuestionService` service
(note the singular service name) and the question types. The context key is
`userQuestions`.

```ts
import type {
  AskUserQuestionAnswer,
  AskUserQuestionRequest,
  UserQuestionService,
} from '@deepseek-ai/dsh-user-questions';

const request: AskUserQuestionRequest = {
  questions: [
    {
      id: 'confirm',
      question: 'Apply the change?',
      header: 'Confirm',
      options: [{ label: 'Yes', description: 'Write the change.' }, { label: 'No' }],
      multiSelect: false,
    },
  ],
  ...(agent ? { agent } : {}),
  signal,
};
const questions = readService<UserQuestionService>(ctx, 'userQuestions');
const answer: AskUserQuestionAnswer | undefined = await questions?.ask(request);
const selected: readonly string[] = answer?.answers[0]?.selected ?? [];
const custom: string | undefined = answer?.answers[0]?.custom;
```

- `ask(request)` returns `Promise<AskUserQuestionAnswer>`. An answer item has
  `id`, `selected` and optional `custom`; empty `selected` with no `custom`
  means the user skipped that question. Wrap the call in `try`/`catch` and
  honor `signal`.
- `AskUserQuestionRequest` extends the request event: `questions` (an
  `AskUserQuestionItem[]`), optional `agent`, optional `signal`, and optional
  `wait` (`{ callId, timed?: boolean }`). The item fields are `id`, `question`,
  `detail?`, `header?`, `options?`, `multiSelect?` and `intent?`. An option is
  `{ label, description? }`.
- **Relation to `ask_user_question`.** The shipped tool is a consumer of this
  same seam. `@deepseek-ai/dsh-tool-ask-user` declares
  `inject = ['tools', 'userQuestions']`, registers the `ask_user_question`
  tool with `defineTool`, and delegates to `ctx.userQuestions.ask({ ...,
  wait: { callId } })` (or `askTimed` in timed mode). The service emits the
  `user-questions/request` event that the Web answer card answers. A plugin
  may resolve the service with `readService` and call `ask` directly to reuse
  that card, or register its own tool with `defineTool` and delegate. The tool
  parameter is `multi_select`, while the service field is `multiSelect`; map
  between them at the tool boundary.
- A plugin that does not depend on the package models only
  `ask?(request: unknown): Promise<unknown>` and narrows `answers` at the call
  site.

### attachments

`@deepseek-ai/dsh-attachment` exports the abstract `AttachmentStore` service,
the attachment types and the attachment error guards. The context key is
`attachments`.

```ts
import type {
  AttachmentAdmissionPart,
  AttachmentStore,
  FileAttachmentRef,
  ImageAttachmentRef,
  SaveFileAttachment,
  SaveImageAttachment,
  StoredImageAttachment,
} from '@deepseek-ai/dsh-attachment';

const attachments = readService<AttachmentStore>(ctx, 'attachments');
if (attachments) {
  const image: SaveImageAttachment = { data: bytes, mediaType: 'image/png', name: 'photo.png' };
  await attachments.validateImage(image);
  const ref: ImageAttachmentRef = await attachments.saveImage(image);
  const stored: StoredImageAttachment = await attachments.readImage(ref);
  const fileInput: SaveFileAttachment = { data: bytes, name: 'notes.txt' };
  const file: FileAttachmentRef = await attachments.saveFile(fileInput);
  const parts: AttachmentAdmissionPart[] = [
    { type: 'image', attachment: ref, encodedBytes: bytes.length },
  ];
  const admitted = await attachments.admitPromptContent(parts);
}
```

- `saveImage(input)` stores one image and returns `ImageAttachmentRef` with
  `attachmentId`, `mediaType`, `bytes`, `width`, `height`, optional `name` and
  `originalDimensions`. `saveImages` stores a batch. `validateImage` checks the
  input against `imageLimits` without storing. `readImage(ref, signal?)`
  returns `StoredImageAttachment` (`ref` plus `data`). `saveFile(input)`
  accepts `{ data: Uint8Array, name? }` and returns `FileAttachmentRef`
  (`attachmentId`, `name`, `bytes`); `saveFileStream` takes an async iterable.
- `ImageMediaType` is `'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'`.
  `admitPromptContent` accepts `AttachmentAdmissionPart` values (`text`,
  `image` with encoded data, `image` with an `ImageAttachmentRef` plus
  `encodedBytes`, `file` with a `FileAttachmentRef`) and returns
  `AdmittedPromptContentPart[]`. Failures are `AttachmentError`; use
  `isAttachmentError(error)` to narrow them.
- A plugin that only saves one image can model
  `saveImage?(input: { data: Uint8Array; mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; name?: string }): Promise<{ attachmentId: unknown; mediaType: unknown; bytes: unknown; width: unknown; height: unknown; name?: unknown }>`
  locally and treat `attachmentId` as an opaque value.

### llm

`@deepseek-ai/dsh-llm` exports the `LlmRuntime` service, the provider and
model catalog types (`LlmProviderInfo`, `LlmModelInfo`), the message types and
`createUserMessage`. The context key is `llm`.

```ts
import type {
  LlmModelInfo,
  LlmProviderInfo,
  LlmRuntime,
  UserMessage,
} from '@deepseek-ai/dsh-llm';
import { createUserMessage } from '@deepseek-ai/dsh-llm';

const llm = readService<LlmRuntime>(ctx, 'llm');
const providers: LlmProviderInfo[] = llm?.listProviders() ?? [];
const provider = providers[0];
if (llm && provider) {
  const models: LlmModelInfo[] = await llm.listModels(provider.id);
  const model = models[0];
  const message: UserMessage = createUserMessage({
    content: [{ type: 'text', text: 'Hello' }],
    source: { kind: 'user' },
  });
  if (model) {
    for await (const chunk of llm.stream({
      provider: provider.id,
      model: model.id,
      messages: [message],
      signal,
    })) {
      // ...
    }
  }
}
```

- `listProviders()` returns `LlmProviderInfo[]` with `{ id, name }`;
  `listModels(provider)` returns `Promise<LlmModelInfo[]>` with `{ provider,
  id, name, description?, inputModalities?, badge? }`. Guard against an empty
  catalog before indexing; `listModels` fails when no adapter owns the
  provider. Call it on the service object as `llm.listModels(provider.id)`;
  the class method reads `this.registration`, so a cast to a function type or
  any other detached copy fails.
- `stream(options)` takes `GenerateOptions`: `provider`, `model`, `messages`,
  optional `system`, `tools`, `toolHistory`, `temperature`, `maxTokens`,
  `stop`, `signal`, `reasoningEffort`, `sessionId` and `purpose`. Pass
  `sessionId` when the call belongs to a session; the agent loop stamps it on
  its own requests.
- Message types are `UserMessage`, `AssistantMessage`, `ToolResultMessage`,
  `ContentBlock` (text, reasoning, image, file, tool call blocks), `MessageId`
  and `ToolCallId`; `createUserMessage`, `createAssistantMessage`,
  `createToolResultMessage` and `createSystemMessage` build them. `UserMessage`
  is also re-exported by `@deepseek-ai/dsh-session`. Under
  `verbatimModuleSyntax`, import types with `import type` and the builder
  functions as values.
- A catalog-only plugin can declare local interfaces with
  `listProviders?(): readonly { readonly id?: unknown }[] | null | undefined`
  and `listModels?(provider: string): Promise<readonly { readonly id?: unknown }[]>`,
  and normalize the id to a string. The 0.3.0-rc.1 objects use `id` and
  `name`; do not read `model` unless the plugin also supports an older host.

### webServer

`@deepseek-ai/dsh-host-webserver` exports the `WebServer` service, `WebRoute`,
`WebResourceRoute`, `WebUpgradeRoute`, `WebFallback`,
`WebAuthenticationRule` and `WebAuthPolicy`.

```ts
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WebResourceRoute, WebRoute, WebServer } from '@deepseek-ai/dsh-host-webserver';

const route: WebRoute = {
  kind: 'prefix',
  path: '/api/my-plugin',
  handler: (req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  },
};

const resourceRoute: WebResourceRoute = {
  kind: 'exact',
  path: '/api/my-plugin/status',
  resource: async () => Response.json({ ok: true }),
};

const webServer = readService<WebServer>(ctx, 'webServer');
if (webServer) {
  const dispose: () => void = webServer.register(route);
  // ...
}
```

- `register(route)` accepts a `WebRoute` or a `WebResourceRoute` and returns a
  disposer. `WebRoute` has `kind` (`'exact' | 'prefix'`), `path`, `handler(req,
  res, peer?)` and optional `auth`. `WebResourceRoute` has the same fields with
  `resource(request, peer?) => Promise<Response>` instead of `handler`. `auth`
  is a `WebAuthenticationRule`: `'anonymous' | 'required' | 'deny'` or a
  function returning one.
- Register inside `ctx.effect` (or `scope.effect` inside `ctx.inject`) so the
  disposer runs on remount; a raw registration survives and collides with the
  next generation. See [live-reload.md](live-reload.md).
- A route handler that uses `IncomingMessage` and `ServerResponse` needs the
  Node types (`"types": ["node"]` in `tsconfig.build.json`, with `@types/node`
  in `devDependencies`). A plugin with a local interface can instead type
  `handler(req: unknown, res: unknown)` and narrow, or declare a structural
  `{ writeHead?(status: number, headers: Record<string, string>): void; end?(body?: string): void }`.

### tools

`@deepseek-ai/dsh-tools` exports the `ToolsService` class (also exported as
`ToolRuntime`), the `ToolRegistry` interface, `ToolDefinition` and
`defineTool`. The context key is `tools`.

```ts
import { defineTool } from '@deepseek-ai/dsh-tools';
import type { ToolDefinition, ToolsService } from '@deepseek-ai/dsh-tools';

const definition: ToolDefinition = defineTool({
  name: 'my_tool',
  description: 'Echo one value.',
  parameters: {
    value: { type: 'string', required: true, description: 'Value to echo.' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: { echoed: { type: 'string', required: true } },
    },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  },
  async execute(args, exec) {
    // args is inferred from parameters; exec.agent, exec.signal and
    // exec.callId describe the calling run.
    return { echoed: args.value };
  },
});

const tools = readService<ToolsService>(ctx, 'tools');
const dispose: (() => void) | undefined = tools?.register(definition);
```

- `ToolsService` implements `ToolRegistry`: `register(tool)` returns a
  disposer, `get(name, scope?)` and `getAll(scope?)` read the visible set, and
  `execute(input: ToolBatchInput)` runs a batch. `guard`, `include`, `restrict`,
  `setRoot` and `setHosts` manage composition.
- `defineTool` validates `parameters` and `output.schema` through its specs;
  the `execute` arguments are inferred from `parameters`, so do not annotate
  them with a wider type or cast them. `render(args, value)` returns
  `ContentBlock[]`. `ToolRunContext` extends the execution record with
  `callId`, `signal`, `agent?`, `arguments`, `deferContext(context)` and
  `concludeTurn()`.
- `ToolRegistry` is the narrow type to accept in a helper that only registers
  or reads tools. A plugin with a local interface can model
  `{ register?(tool: unknown): (() => void) | void }` when it registers a
  definition built elsewhere. Register tools through `ctx.effect` or a scope so
  a remount removes them; a new tool appears in the next session, not in an
  already running one.

### agentDefaultModel

`@deepseek-ai/dsh-agent-default-model` exports `AgentDefaultModelConfig`
(also the default export) with `currentSelection()` and `saveSelection(next)`.
`ModelSelection` is exported by `@deepseek-ai/dsh-agent`, not by this package.
The context key is `agentDefaultModel`.

```ts
import type { ModelSelection } from '@deepseek-ai/dsh-agent';
import type { AgentDefaultModelConfig } from '@deepseek-ai/dsh-agent-default-model';

const defaults = readService<AgentDefaultModelConfig>(ctx, 'agentDefaultModel');
const selection: ModelSelection | undefined = defaults?.currentSelection();
const fallback =
  selection?.provider && selection.model
    ? { provider: selection.provider, model: selection.model }
    : undefined;
```

- `ModelSelection` is `{ provider: string; model: string; reasoningEffort?:
  ReasoningEffortId }`. The configuration fields behind it are volatile, so
  `currentSelection()` reflects live edits; guard against empty `provider` or
  `model` before using the result as a route. `saveSelection(next)` persists a
  complete selection and returns `Promise<void>`.
- A local interface when the package is not a dependency:
  `{ currentSelection?(): { readonly provider?: unknown; readonly model?: unknown } | null | undefined }`,
  then normalize both fields to strings.

## Dependencies and type-only imports

A plugin that imports types from a DSH host package states the runtime
contract in `peerDependencies` with `"*"` and pins an exact copy in
`devDependencies` for standalone `tsc` and tests. Copy the pattern from
[build-and-ci.md](build-and-ci.md):

```json
{
  "peerDependencies": {
    "@deepseek-ai/dsh-agent": "*",
    "@deepseek-ai/dsh-session": "*",
    "@deepseek-ai/dsh-tools": "*"
  },
  "devDependencies": {
    "@deepseek-ai/dsh-agent": "0.3.0-rc.1",
    "@deepseek-ai/dsh-session": "0.3.0-rc.1",
    "@deepseek-ai/dsh-tools": "0.3.0-rc.1"
  }
}
```

- Add the host package to both lists whenever the plugin imports its types;
  `skipLibCheck: true` covers declarations those packages reach internally,
  not the plugin's own import.
- Under `verbatimModuleSyntax: true` (set in `tsconfig.base.json`), a type-only
  import must be written `import type { Agent } from '@deepseek-ai/dsh-agent';`
  so no runtime import is emitted for a type that is not a dependency of the
  built output.
- A runtime import (`defineTool`, `SessionId(...)`, `createUserMessage`,
  `WorkspaceId(...)`) stays a value import. Keep those packages in
  `peerDependencies` and `devDependencies` too, because the host supplies them
  at runtime.
- Do not add a host package whose types are not imported. A local structural
  interface is cheaper than a peer dependency when the plugin reads one method.

## Boundary casts

`as unknown as` is justified at a host boundary the plugin cannot type from an
import. Keep it rare, and never use `any` in place of a cast.

Justified cases:

1. **Untyped host boundary.** A host value or event arrives as `unknown` or as
   Cordis `any` and the plugin adapts it to a local structural interface after
   checking it. Example: an event payload narrowed to a loose event interface
   whose fields are all optional.
2. **The `globalThis` symbol table.** Process-wide state keyed by a unique
   symbol needs a typed record view:

   ```ts
   const LIVE_SOCKET = Symbol.for('kara.chat-gateway.live-socket');
   const globalRegistry = globalThis as unknown as Record<symbol, WhatsAppDriver | null | undefined>;
   ```

   Use a `Symbol.for` key with the package name so unrelated plugins do not
   collide, and clear the slot on teardown.
3. **An adapter converting a validated payload.** The plugin builds or
   validates the object itself and hands it to a host type it cannot import or
   that is merge-extensible:

   ```ts
   function imageBlock(ref: ImageAttachmentRef): ContentBlock {
     // The block shape is fixed here; the cast only reaches the host union.
     return { type: 'image', attachment: ref } as unknown as ContentBlock;
   }
   ```

Rules:

- One cast per boundary, inside one function or adapter whose name says what
  it adapts. Do not repeat casts at call sites; route service lookups through
  `readService` instead.
- Put a short comment above the cast that names why the type is unknown at
  that point and what makes the cast safe (a guard already ran, the object was
  built here, the host contract is documented).
- Guard external values before casting. Check the properties the plugin reads
  or run the schema; a rejected value takes the fallback path. Add a test for
  both the valid and the invalid shape.
- Never cast raw tool arguments or user input to a concrete type. The tool
  schema or a guard validates them first.
- Never write `as any`, `: any`, `<any>` or `any[]`. Use `unknown` plus a guard
  or a structural interface. The `no-any` rule in
  [plugin-audit.md](plugin-audit.md) fails the build on those forms.

## Ambient declarations for untyped dependencies

A runtime dependency with no types and no `@types/<package>` produces TS7016
when imported. Add a minimal ambient declaration under `src/` that declares
only the surface the plugin uses, as with `qrcode-terminal`:

```ts
// src/drivers/qrcode-terminal.d.ts
declare module 'qrcode-terminal' {
  interface QrOptions {
    small?: boolean;
  }
  interface QrTerminal {
    generate(text: string, options?: QrOptions, callback?: (rendered: string) => void): void;
  }
  const qr: QrTerminal;
  export default qr;
}
```

The runtime import stays normal and the declaration carries no runtime
import. Keep the `.d.ts` file free of top-level imports, which would turn it
into a module augmentation instead of an ambient declaration:

```ts
import qrcode from 'qrcode-terminal';

qrcode.generate(qr, { small: true }, (rendered) => {
  // ...
});
```

- Put the file under `src/` (for example `src/drivers/qrcode-terminal.d.ts`)
  so `tsconfig.build.json` includes it through `include: ["src/**/*.ts"]` and
  the Host build typechecks both the declaration and its import. A file under
  `test/` or the repository root is not part of the Host build.
- Match the module specifier exactly as it is imported (`'qrcode-terminal'`,
  no path prefix). Declare only the options and methods the plugin calls; do
  not copy the whole upstream API or use `any` in the declaration.
- If the dependency ships its own types or an `@types/<package>` package,
  prefer those instead. `skipLibCheck: true` in `tsconfig.base.json` covers
  declaration internals of other packages; it does not resolve a missing
  module.
- The per-folder `AGENTS.md` generator in the `coding-standards` skill skips
  `.d.*` files, so the ambient declaration needs no index entry. The folder
  still follows the index threshold for its other source files; the
  `coding-standards` reference `agents-index.md` covers the threshold and the
  generator.

## Typing the context in tests

The Host entry can be exercised without a DSH process: build a fake context
object typed as the plugin's `PluginContext`, with an `agents` stub and a
`get(name)` that returns partial service records, call `apply(ctx, rawConfig)`,
and assert the observable effects (live agents created, tools or routes
registered, fallbacks taken). No host service or socket is needed.

```ts
import type { AgentHandle } from '@deepseek-ai/dsh-agent';
import { apply } from '../dist/index.js';
import type { PluginContext } from '../src/types.ts';

/** Partial service records the plugin reads through ctx.get. */
const services: Record<string, unknown> = {
  sessionPersistence: {
    list: async () => [{ header: { id: 'session-1', cwd: '/work', createdAt: 1 } }],
  },
  agentDefaultModel: {
    currentSelection: () => ({ provider: 'test-provider', model: 'test-model' }),
  },
};

const created: string[] = [];
const disposers: Array<() => void> = [];

const ctx: PluginContext = {
  agents: {
    get: () => undefined,
    list: () => [],
    create: async (options) => {
      created.push(String(options.sessionId));
      // The plugin reads only dispose and the session header in this test.
      return {
        agent: { session: { header: { id: options.sessionId } } },
        dispose: async () => {},
      } as unknown as AgentHandle;
    },
    resume: async () => {
      throw new Error('resume is not used in this test');
    },
  },
  get: (name) => services[name],
  effect: (callback) => {
    const dispose = callback();
    if (typeof dispose === 'function') disposers.push(dispose);
  },
  inject: (_deps, callback) => {
    callback(ctx);
  },
  logger: { warn: () => {} },
};

apply(ctx, {});
// Assert what the plugin did: created session ids, registered tools, and so on.
// Then run every disposer to prove teardown works.
for (const dispose of disposers) dispose();
```

- **Design the protocol for the double.** Keep the service interfaces narrow
  with optional methods, as in [Minimal plugin context](#minimal-plugin-context),
  so the fake needs only the fields the code path reads. A partial record from
  `get(name)` such as `{ list }` with no `stat` also exercises the optional
  method fallback.
- **When the protocol uses imported host classes**, the fake cannot fill every
  member of `Agent` or `AgentRegistry`. Either implement the methods the path
  calls and cast the double once at the harness boundary
  (`ctx as unknown as RuntimeContext`), or, better, type the context property
  as the narrow local protocol and keep the cast out of the test. A cast in
  the harness follows the boundary rules above: one place, with a comment, and
  the tested methods implemented.
- **`effect` in a double** should call the callback and record the returned
  disposer, then the test runs the disposers. A double that returns the
  callback's result without invoking it never exercises registration or
  cleanup.
- **`inject` in a double** should call the callback immediately with the same
  double, so the test covers both the injected path and the direct fallback.
- Tests live under `test/` in TypeScript and run on Node 24 type stripping.
  Import types with `import type`, avoid emitted enums and use the `.ts`
  specifiers allowed by `tsconfig.test.json`; see
  [build-and-ci.md](build-and-ci.md). The Host self-test imports the built
  `../dist/index.js`, so `pretest` builds `dist/` first; a type-only import in
  a test can point at `src/` types. `.ts` specifiers are for type-only and
  test-file imports only; runtime imports use the built `../dist/*.js` (see
  [the Node 24 section of build-and-ci.md](build-and-ci.md#node-24-type-stripping-for-tests)).
- **Make one double receiver-dependent for every host service method you
  call.** A double whose method is an arrow closure ignores `this`, so it
  stays green when the plugin detaches the method. For each host service
  method the plugin invokes, include at least one double whose method calls
  `this`, as a class or object does:

  ```ts
  interface ModelInfo {
    readonly id: string;
    readonly name: string;
  }

  /** Class double whose method goes through `this`, like LlmRuntime.listModels. */
  class LlmDouble {
    constructor(private readonly models: ReadonlyMap<string, readonly ModelInfo[]>) {}

    private registration(providerId: string): readonly ModelInfo[] {
      return this.models.get(providerId) ?? [];
    }

    async listModels(providerId: string): Promise<readonly ModelInfo[]> {
      return this.registration(providerId);
    }
  }
  ```

  With `llm` backed by `LlmDouble`, a detached call such as
  `const listModels = llm.listModels as (id: string) => Promise<readonly ModelInfo[]>;`
  then `await listModels(providerId)` fails in the test with
  `Cannot read properties of undefined (reading 'registration')`, before the
  settings panel shows the failure. A double that defines
  `listModels: async (id) => [...]` as an arrow closure has no `this` and
  passes for the detached call, which hides the bug.
- **Booting the real registry and prompt.** When a test needs the real
  `ToolRegistry`, `SystemPrompt` sections or batch dispatch, use the bare
  composition in [host-testing.md](host-testing.md): a minimal
  `sessionProjections` stub, a native root passed to `setRoot`, and batch
  tool calls. The context double above remains the right tool for `apply`
  entry logic.

## Related references

- [build-and-ci.md](build-and-ci.md): TypeScript layout, tsconfig roles,
  peer and dev dependency pins, and lockfile hygiene.
- [plugin-audit.md](plugin-audit.md): the `no-any` and folder-index rules the
  audit enforces.
- [references/host-testing.md](host-testing.md): booting a real `ToolRegistry`
  and `SystemPrompt` in Host integration tests, batch dispatch and cleanup.
- [live-reload.md](live-reload.md): `ctx.effect` cleanup, `ctx.logger` and
  remount behavior.
- [settings-pages.md](settings-pages.md): volatile `Config` fields and the
  settings namespace.
