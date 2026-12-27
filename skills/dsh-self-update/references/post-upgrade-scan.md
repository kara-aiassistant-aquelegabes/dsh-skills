# Post-upgrade scan reference

Detailed commands, expected results, and triage notes for `dsh-self-update`. `/app/data/dsh-upgrade/RUNBOOK.md` remains the canonical procedure; this file supplies the verification detail and the lessons from the 0.3.0-rc.1 and 0.4.0-rc.1 upgrades.

## 1. Run counter and state

Run the counter before any other check:

```sh
node /root/.dsh/skills/dsh-self-update/scripts/record-run.mjs --runtime <target-version>
```

Expected output: `self-update run #N (runtime <version>)` with `N >= 1` and exit code 0; when a previous run exists it is followed by ` (from <previous-runtime>)`. `--from` overrides the previous runtime; without it the previous `lastRuntime` is used. The state directory is chosen in this order: `--state-dir`, `DSH_SELF_UPDATE_STATE_DIR`, `$DSH_HOME/self-update`, `/root/.dsh/self-update`.

- `usage.json` holds `{"version":1,"run":N,"lastRunAt":"<iso>","lastRuntime":"<version>","lastFromRuntime":"<version>|null"}`.
- `runs.ndjson` gets one appended line `{"run":N,"at":"<iso>","runtime":"<version>","fromRuntime":"<version>|null"}`.
- Concurrent invocations are serialized by a `usage.lock` directory; a corrupt ledger exits 3 without changing either file.

Exit 0 means the run was recorded. Exit 1 means an environment or lock problem, 2 a usage error, 3 a corrupt ledger. Never hand-edit the ledger; report a failure and retry only after fixing the cause.

## 2. Snapshot and environment

```sh
tar -C /root/.dsh -czf /app/data/dsh-upgrade/pre-fix-<target-version>-<ts>.tgz \
  profiles/web/cordis.patch.yml profiles/web/package.json profiles/web/pnpm-lock.yaml \
  profiles/web/compatibility.json profiles/headless/cordis.patch.yml \
  storages/workspace.json storages/schedule.json upgrade/progress.md
sha256sum /app/data/dsh-upgrade/pre-fix-<target-version>-<ts>.tgz > /app/data/dsh-upgrade/pre-fix-<target-version>-<ts>.sha256
```

Check the rehydrated bits:

```sh
git --version; ssh -V; ps --version; ls /etc/ssl/certs | wc -l; cat /etc/timezone
```

Expected after a recreate: `git`, `OpenSSH`, `procps`, more than 100 CA entries, `America/Sao_Paulo`. Missing bits usually mean the image is new and the rehydrate was skipped. Run `apt-get update` first, then `/root/.local/rehydrate.sh` as RUNBOOK says. Check the GitHub credential with `secret_exec` (`program: "gh"`, item `github-pat-kara`, field `password`, argv `["api","user","--jq",".login"]`); the plain `gh` hosts token may be stale. Never expose the token.

## 3. Scan commands

### verify.mjs

```sh
node /app/data/dsh-upgrade/verify.mjs --expect-runtime <target-version>
```

Exit 0 with every check green. The checks cover runtime/Node versions, profile composition, installed bundles, recursive child-plugin resolution (including nested `cordis:group` configs), prompt variables, boot-log denials, stack errors, broken presets, `entry did not activate` lines, rehydrate bits, session buckets, session headers against declared presets, live session list, and the live preset roster. Run it right after a restart, before the GUI consumes the launch token; if the probe token is refused, non-probe checks still run and the probe check reports SKIP.

### probe.mjs presets

```sh
node /app/data/dsh-upgrade/probe.mjs presets
```

Expected: one `ok <id>` line per preset and `11 presets, 0 broken` (exit 0). A broken line names the child row and the reason, for example `never started`. In 0.4 the four persona presets failed because nested delegation rows for `@deepseek-ai/dsh-workflow-ptc` and `@deepseek-ai/dsh-tool-workflow` no longer existed. Remove those rows and their now-useless `workflowEngine` isolate, keep the preset id and the subagent rows, and confirm the roster again.

### probe.mjs sessions

```sh
node /app/data/dsh-upgrade/probe.mjs sessions
```

Expected: a total and a `formatStatus` count. At the 0.4 upgrade the baseline was 463 sessions, 351 `current` and 112 `migration-required`; agents spawned during the scan add more. The 112 are historical `session.v3.jsonl.zstd` files; `@deepseek-ai/dsh-session-format-v3-to-v4` supports them and the first write open publishes the v4 successor while leaving the v3 file intact. Sessions recorded on a broken preset cannot resume until that preset is repaired. Do not edit session logs; test one current and one v3 session in the GUI.

### audit.mjs

```sh
node /app/data/dsh-upgrade/audit.mjs --target <target-version> --out /root/.dsh/upgrade/compatibility-<target-version>.md
```

Expected: every bundle classified; only bundles with an unmet `engines.dsh` (or DSH peer range) and unresolved `@deepseek-ai/*` imports are flagged. `audit.mjs` always writes its report to `--out` (default `/root/.dsh/upgrade/compatibility.md`); there is no stdout-only mode. For a strictly read-only check, replicate the bundle loop with `evaluatePluginCompatibility` in memory or write the report to a temporary path. An exact-version exemption in `compatibility.json` is risk acceptance, not a fix, and must name the exact plugin version and runtime version of what is actually installed or pinned; an exemption for a different version matches nothing. Remove entries for versions that are no longer installed.

### plugin_manager and boot log

```sh
grep -nE 'skipping profile bundle|did not activate|pending \(|failed|never started|Error' /app/.dsh-web.log
```

Look for `dsh: skipping profile bundle`, `dsh: warning: ... did not activate`, following `id (module): pending|failed|never started` lines, and lines such as `pending (waiting for service: timer)`. Use `plugin_manager` with `list_bundles` and `list_plugins` to confirm loaded versions and fiber state. A pending row whose plugin injects the old service key is not fixed by a reload; fix the code, release, pin, install, and restart. The raw log also contains the single-use launch token on its `dsh web` line: never paste or echo that line or the token.

A restart from the plugin market starts a new `dsh web` process and writes its stdout/stderr to `/tmp/dsh-market-restart-<timestamp>.out.log` and `.err.log` (plus `.recovery.json`); `/app/.dsh-web.log` stays stale with the old boot lines and its launch token is invalid. `verify.mjs` and `probe.mjs` pick the newest active log among `/app/.dsh-web.log` and `/tmp/dsh-market-restart-*.out.log` (override with `DSH_WEB_LOG` or `DSH_PROBE_LOG`); verify names the selected log in the denial check detail. Read the token from the active log if the GUI has not consumed it, or rely on the existing GUI cookie.

### Nested child resolution and sessions

`verify.mjs` now walks nested `cordis:group` config arrays and preset plugin lists, and reads the highest-versioned session log header per directory to compare `agentPreset` against declared presets. If a future failure escapes it, reproduce with an equivalent dump-config walk before editing the profile. Sessions without `agentPreset` (for example headless one-shots) are allowed; unknown preset ids are not.

### Headless, models, compaction, storage

- `dsh --profile headless --dump-config >/dev/null` must exit 0. The headless profile has no custom presets and is used by benchmark/test harnesses.
- Check `llm-pi-ai` providers in both profiles against the pi-ai catalog guide for that release. Custom routes with their own `api`, `baseURL`, and `models` (for example `command-code-goat`) do not use removed built-in catalog entries; do not rename them blindly. Check `agent-default-model` and `modelOverrides`.
- Inspect every `@deepseek-ai/dsh-compaction-basic` row against the guide. `compactionRetries` is rejected; `retainTail` defaults to quoting recent dialogue; the pressure trigger no longer deducts the output cap. An explicit `thresholdRatio` such as `0.65` stays valid if the configured model windows satisfy the `minSummaryTokens` rule.
- Read the `unit.version` of `/root/.dsh/storages/workspace.json` and `schedule.json`. At 0.4 both are version 3; an earlier runtime refuses the rewritten file, so do not plan a downgrade without the pre-migration copies. Inspect task records as they actually are: in this container the three tasks are rrule-only (`id`, `kind`, `title`, `prompt`, `rrule`, `scheduledAt`) with no `target`, `workspaceId`, or `sessionId` field, which is healthy. When a task or webhook creates a new session, its create target must name a `workspaceId`, not a directory `cwd`; do not add fields absent from the stored records.

## 4. Failure catalog from 0.3 and 0.4

| Symptom | Cause | Check | Fix |
|---|---|---|---|
| Presets missing, broken badge, old sessions refuse to resume | Child row names a package or subpath the runtime no longer exports; in 0.4 the rows sat inside a `cordis:group` and were `workflow-ptc`/`tool-workflow` | `probe.mjs presets`; recursive child resolution | Remove the invalid rows and their isolate; keep preset ids and valid child rows; confirm roster |
| `dsh: skipping profile bundle` | Bundle `engines.dsh` rejects the running runtime | Boot log, `evaluatePluginCompatibility` | Upgrade to a release that accepts the runtime; else park or grant an exact-version exemption and smoke test |
| `entry did not activate` / `pending (waiting for service: ...)` | Plugin injects a renamed service; in 0.4 `timer` became `std:timer` | Boot log, plugin source `inject`, guide `cordis-std-timer` | Change `inject` (and `ctx.timer` reads) to `std:timer`; test; release; pin; restart |
| Old sessions listed as `migration-required` | Historical v3 logs not yet opened | `probe.mjs sessions`; header version | Expected; open one to migrate; never edit logs |
| A new-session task lost its workspace | Storage v3 uses `workspaceId`, not `cwd` | `schedule.json` `unit.version`; the create target when present | Reassign through DSH schedule tools if a task names a deleted workspace; rrule-only tasks have no target field |
| Model picker loses entries | Built-in pi-ai catalog removed IDs or lowered caps | Guide `pi-ai-1-11-model-catalog`; profile `modelOverrides` | Replace removed IDs or configure a custom route with proven protocol |
| `git`/`ssh`/`ps` absent, CA empty, `gh` TLS error | Rehydrate not run after a recreate | `git --version`, `ls /etc/ssl/certs \| wc -l` | `apt-get update`, then `/root/.local/rehydrate.sh`; verify `gh` via vault |
| `verify.mjs` all green while children are dead | Walker only checked top-level plugin lists | Read `verify.mjs` walker | Make it recursive over group configs, boot activation lines, and session headers; rerun |
| Boot log looks stale after a plugin-market restart | Market restart spawns a new `dsh web` and logs to `/tmp/dsh-market-restart-*.out.log`; `/app/.dsh-web.log` is untouched | Verify's denial check names the selected log; inspect `/tmp` files | Verify/probe pick the newest active log; use the token from the new `.out.log` or the GUI cookie |

## 5. Parallel work split

Use the shared task board with disjoint write scopes. Keep read-only scans parallel with edits, and set dependencies where work needs a rehydrated git/gh or a merged release.

| Workstream | Scope | Notes |
|---|---|---|
| Profile fix | `/root/.dsh/profiles/web/cordis.patch.yml`, `compatibility.json` | No package pins or lockfile |
| Owned plugin fix | One repository per task | Issue first, branch from `origin/development`, PR, CI, release, then report the tag |
| Verification tooling | `/app/data/dsh-upgrade/verify.mjs`, `audit.mjs`, RUNBOOK, DSH README | Rerun before/after the profile fix |
| Skill/docs | `/app/data/projects/dsh-skills/`, installed skill copy | Release governed by that repository |
| Lead integration | Profile `package.json`, `pnpm-lock.yaml`, `pnpm install`, progress ledger | Only the lead installs pins and asks for the single container restart |

The container restart is performed by the operator from the host. Never kill PID 1 (proxy) or PID 2 (DSH web). After the restart, run `verify.mjs` and `probe.mjs` before opening the GUI.
