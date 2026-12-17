# Live reload and upgrades

A plugin already loaded in a running DSH host keeps the module and package
entry it resolved at boot. Installing a new release and touching the profile
patch can remount the plugin in place, but a changed package entry path is a
restart boundary. This reference covers that failure, how to verify which
generation is running, how to read the host logger when a reload fails
silently, and the cleanup after an upgrade.

## Changing main or exports

`main` and `exports` are read from `package.json` when the host first resolves
the plugin. Node's ESM package.json cache keeps that boot-time entry for the
lifetime of the process, so a running host can still ask for the old path
after a reinstall has moved the package to a new one. DSH HMR remounts changed
modules; it does not reliably re-resolve a changed package entry.

The observed case was a release that moved the entry from `lib/index.js` to
`dist/index.js`. After the profile pin was updated and reinstalled, the old
plugin instance stopped and HMR failed to import the replacement:

```text
warn [hmr] systemone-tools (@kara/dsh-systemone-tools): failed to import: Error: ENOENT: no such file or directory, open '.../node_modules/@kara/dsh-systemone-tools/lib/index.js'
```

The installed `package.json` already pointed `main` at `dist/index.js`. The
old instance had been disposed before the import failed, so the plugin was
left unmounted: no mount record appeared and the shell risk gate went silent.
A fresh host process resolves `dist/index.js` normally.

Two ways out when the entry path changes:

1. **Restart the host.** This is the reliable path. The new process reads the
   current `package.json` and resolves the new entry.
2. **Keep the live process running with a temporary bridge** at the old cached
   path inside the installed package. For the `lib/index.js` to
   `dist/index.js` move:

```js
// <profile>/node_modules/@kara/dsh-systemone-tools/lib/index.js
// Temporary bridge in the installed package only.
export * from '../dist/index.js';
```

   Re-export every named export the plugin entry provides, and add
   `export { default } from '../dist/index.js';` if the entry has a default
   export. The bridge must use the module format the cached old entry used.
   HMR imports the cached file URL directly, so `exports` in `package.json`
   does not stand in the way. Write the bridge in the installed package
   directory the error names, following the profile's symlink if pnpm links
   the package.

The bridge satisfies only the current process. A reinstall or update that
overwrites the installed package removes it, and the next reload fails the
same way. After the host restarts, delete the bridge: the fresh process reads
`main` and `exports` from `package.json` and no longer needs it.

Avoid changing an entry path in a patch release. When a release does move it,
call that out in the changelog and release notes so the operator knows a
restart (or a bridge) is required. If an old path must stay importable for
other consumers, ship a real compatibility file in the package instead of a
profile-only bridge.

## Verify the loaded generation

Do not treat the absence of visible errors as proof that the upgrade took.
A failed remount can dispose the old instance and never mount a replacement,
leaving no error in the UI while tools and routes stop responding. Verify the
loaded generation directly:

- **Mount record.** A plugin that owns a log and appends a mount line is the
  clearest signal. For `@kara/dsh-systemone-tools` the record is a JSONL entry
  such as:

```json
{"kind":"mount","version":"1.9.0",...}
```

  Read the newest line from the plugin's configured log directory and confirm
  `version` matches the tag just installed. A missing new record, or a record
  with the previous version, means the running process is not on the new
  generation. Plugins without a mount record should expose an equivalent
  version readout (an HTTP route, CLI output, or the settings page) and the
  upgrade check should read it.
- **Version output or route.** When the plugin has a route that reports its
  version, call it after the reload and compare it with the installed tag.
- **The behavior the release changed.** Exercise the new field or tool in the
  way the changelog describes; a mount record proves the code loaded, not that
  a route or tool list was replaced.
- **Routes registered without `ctx.effect`.** A remount removes the old
  instance's effects but not a raw registration left outside them. Register a
  route through `ctx.effect` so its disposer runs on reload; otherwise a new
  mount can fail against the duplicate-route guard while the old handler keeps
  answering.
- **New tools need a new session.** The host assembles the tool list per
  session. A remounted plugin's new tool appears in the next session, not in
  the one that was already running.

## Inspect a failed reload

When the mount record never appears and the visible terminal is quiet, read
the host logger before changing plugin code. In Cordis the logger service is
reachable as `ctx.logger`; warnings from the HMR and loader paths land there.
For the 1.9.0 upgrade the buffer showed the `ENOENT` for the old entry path
after it had been missed in the normal output.

### The host logger buffer

`ctx.logger` is a `LoggerService` that keeps the last structured messages in
memory. `bufferSize` is 1000 and the oldest records are dropped when the
buffer overflows. Each record has this shape:

```ts
interface Message {
  sn: number        // sequence number
  ts: number        // epoch ms
  name: string      // logger name
  type: 'error' | 'info' | 'warn' | 'debug'
  level: number
  args: any[]       // raw arguments; an Error sits in args when one was logged
  fiber?: WeakRef<unknown>
}
```

To read it on a running host:

1. Open the Node inspector on the host process. Sending `SIGUSR1` to the Node
   process (`kill -USR1 <pid>`) opens the inspector on loopback port 9229 by
   default; starting the host under `node --inspect` works too. Attach a
   debugger (`chrome://inspect` or `node inspect localhost:9229`).
2. Obtain a reference to the root `ctx`. Any plugin's `ctx` reaches the same
   `LoggerService` instance, so a breakpoint in a plugin's `apply` or in the
   HMR reload code is enough to get one.
3. Evaluate a filter, expanding errors so their stack and path are visible:

```js
ctx.logger.buffer
  .filter((m) => m.type === 'warn' || m.type === 'error')
  .slice(-20)
  .map((m) => [m.name, m.type, ...m.args.map((a) => (a instanceof Error ? a.stack ?? a.message : a))]);
```

The buffer holds messages that reached the built-in exporter, so `warn` and
`error` records are the reliable signals; a logger configured above `info`
does not keep lower-level chatter. A reload failure typically leaves entries
from the `hmr` logger. The host's own log output and terminal print the same
warnings; search for these strings:

- `failed to import`
- `failed to reload plugin at`
- `restart required:`
- `changed modules keep running their previous code until a restart:`

The error's `ENOENT` path is the cached entry the running process tried to
open. Compare it with `main` and `exports` in the installed package's
`package.json`; if they differ, the process is still resolving the old path
and needs a restart or a bridge.

### ctx.logger shape

In Cordis, `LoggerService` is callable and also exposes the severity methods
directly:

```ts
const logger = ctx.logger;
logger.warn('something happened');

ctx.logger('my-logger').warn('something happened');
```

Both forms work: `ctx.logger('name')` returns a named `Logger` with `.warn`,
`.info`, `.error` and `.debug`, while `ctx.logger.warn(...)` logs through the
logger derived from the current fiber. Use the direct `.warn`, `.info`,
`.error`, `.debug` form consistently across the plugin and its tests. A
release once changed every caller from `ctx.logger('name')` to
`ctx.logger.warn` as the explanation for a failed live mount, and the mount
still failed because the real cause was the cached `ENOENT`. Before changing
logger access, inspect the logger buffer and host logs and name the error
that is actually present.

## Upgrade checklist

1. Build and commit `dist/`, regenerate a clean `package-lock.json`, and pass
   CI as described in [build-and-ci.md](build-and-ci.md).
2. Compare `main` and `exports` with the previously installed release. If
   either entry path moved, plan for a restart or a temporary bridge, and note
   it in the changelog and release notes.
3. Update the profile pin to `github:<owner>/<repo>#v<version>` and run the
   profile install.
4. If the entry path changed, restart the host, or create the bridge at the
   cached path in the installed package and trigger the remount. If the path
   did not change, let HMR remount normally.
5. Verify the new generation by its mount record, its version route, or the
   changed behavior. Do not accept the absence of errors as verification.
6. Read the host logger buffer and host logs for `failed to import`,
   `failed to reload plugin`, and `restart required`; read the plugin's own
   log when it has one.
7. Check that routes and tools come from the new generation: routes disposed
   through `ctx.effect` register cleanly, and new tools appear in a new
   session.
8. After the restart, delete any temporary bridge from the installed package
   and confirm the fresh process resolves the new entry without it. Keep the
   bridge out of the repository and out of the tagged package.
