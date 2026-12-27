---
name: dsh-self-update
description: Use when DSH has been upgraded, restarted, or recreated and profiles, presets, sessions, plugins, models, compaction, schedules, or workspaces may be broken; triggers include broken agent presets after restart, plugin rows that did not activate, nested child-plugin resolution failures, session format migration, storage version errors, incompatible third-party plugins, and post-upgrade verification.
---

# DSH self-update

Run the post-upgrade diagnosis and repair for this DSH container. Use it every time DSH upgrades, restarts, or is recreated, even when the boot looks clean. A clean boot is not the finish line: a profile composes while a preset child row is dead, a plugin loads and later fails on a missing service, and an old session cannot resume.

Load `dsh-doc` for runtime API facts and upgrade guides, and `dsh-upgrade-plugin` when an installed plugin is refused or blocked. Those skills are companions; if one is not in the catalog, continue with this skill and say so.

## Mandatory run counter

Every invocation MUST begin with this command, before any scan or fix:

```sh
node /root/.dsh/skills/dsh-self-update/scripts/record-run.mjs --runtime <target-version>
```

The script atomically increments the integer `run` in `${DSH_HOME:-/root/.dsh}/self-update/usage.json`, appends `{run, at, runtime, fromRuntime}` to `runs.ndjson`, and prints `self-update run #N (runtime <version>)`, followed by ` (from <previous>)` when a previous run exists. `--from` overrides the previous runtime; otherwise the previous `lastRuntime` is used. Use the run number in the progress entry and in every report heading. One invocation increments once; a second scan in the same session increments again. Never edit the ledger by hand. If the script fails, report the error and do not claim that the run was recorded. The run counter is independent of the repository version.

## Read first

- `/app/data/dsh-upgrade/RUNBOOK.md`: canonical procedure, golden rules, and triage table.
- `/root/.dsh/upgrade/progress.md`: earlier upgrades and parked items.
- The installed upgrade guides at `/usr/local/lib/node_modules/@deepseek-ai/dsh/docs/upgrade-guide/README.md`; read every guide from the exact previous version up to the target, not only the newest section.
- The detailed scan checklist and 0.3/0.4 failure catalog in [references/post-upgrade-scan.md](references/post-upgrade-scan.md).
- `/app/.dsh-web.log`, or `/tmp/dsh-market-restart-*.out.log` when the restart came from the plugin market: the `dsh web` line carries a single-use launch token (`?token=...`). Never print, paste, or commit that token; redact it in commands and reports. `verify.mjs` and `probe.mjs` select the newest active log; the stale file's token no longer works.

## Phases

1. **Count and snapshot.** Record the run number, then snapshot the files you may change under `/app/data/dsh-upgrade/` (profile patch, package pins, lockfile, compatibility.json, workspace/schedule storage, progress). Do not include session logs in the tarball; session migration preserves the v3 source.
2. **Environment.** Check `git`, `ssh`, `ps`, the CA bundle, timezone, and `gh` through `secret_exec` with the vault item. If the container was recreated, run `apt-get update` and `/root/.local/rehydrate.sh` as the RUNBOOK describes; if approvals block that, hand the exact commands to the operator.
3. **Scan.** Run the checks and keep the raw output: `verify.mjs --expect-runtime`, `probe.mjs presets`, `probe.mjs sessions`, `audit.mjs --target <version> --out <report>` (it writes a report), `plugin_manager list_bundles` and `list_plugins`, the boot log, recursive child resolution, session headers against declared presets, the headless profile, model and compaction config, and storage/schedule versions. [references/post-upgrade-scan.md](references/post-upgrade-scan.md) has the commands and expected results.
4. **Classify and fix.** Work by subsystem:
   - Profiles and presets: remove child rows the target runtime no longer exports, keep preset ids and personas so sessions that recorded them can resume, reload, and confirm the roster. Do not remove a whole preset to silence a broken row.
   - Sessions: never edit session logs. Fix the recorded preset; a supported historical format migrates on the first write open. Count affected sessions from their headers and test one current and one old session.
   - Plugins we maintain: open an issue first, branch from `origin/development`, fix, test, pull request, CI green, merge, release from `development` to `main`, annotated tag, GitHub Release, then pin and install. Follow the plugin governance flow.
   - Third-party plugins: upgrade only to a release that accepts the running runtime; otherwise park the bundle or grant an exact-version exemption with explicit risk acceptance and smoke tests. An exemption key must name the installed or pinned version and the exact runtime; an exemption for another version matches nothing. Clean stale exemptions. Never edit third-party code.
   - Environment, models, compaction, schedules, workspaces: verify against the guides before changing config; do not add `engines.dsh` or change thresholds blindly.
5. **Parallelize with Agent Teams.** Put tasks on the shared board with disjoint write scopes: one owner for the profile patch and compatibility.json, one per repository, one for verification tooling and docs, and the lead for profile pins, lockfile, install, and integration. Read-only scans can run alongside edits. Release work depends on the rehydrated environment and GitHub credential. One owner runs `pnpm install` per profile. A container restart is a host action by the operator; never kill PID 1 or PID 2.
6. **Verify.** After a restart, run `verify.mjs` and `probe.mjs` before opening the GUI. Then confirm the preset roster, boot log, plugin inventory, one operation per loaded plugin, one old session, the scheduled tasks, and (when available) the GUI. Run `node /app/data/plugin-governance/layout.mjs --check` and `node /app/data/plugin-governance/sync.mjs --check`.
7. **Record.** Update `/root/.dsh/upgrade/progress.md` with the run number, previous and target versions, findings by severity, fixes with file paths, verification output, and remaining risks. Update the RUNBOOK or the DSH README when behavior, paths, or commands changed.

## References

- [Post-upgrade scan reference](references/post-upgrade-scan.md): commands, expected results, triage tables from 0.3 and 0.4, and the parallel work split.
- `scripts/record-run.mjs`: mandatory auto-increment CLI; state files under `${DSH_HOME:-/root/.dsh}/self-update/`.
- `dsh-upgrade-plugin` and `dsh-doc` are companion skills. Reference them by catalog name only.

## When this skill fails

| Symptom | What to do |
|---|---|
| `record-run.mjs` fails | Report the exact error and do not proceed or claim a recorded run; fix the ledger or permissions first. |
| `verify.mjs` is green but presets or plugins still fail | Run `probe.mjs presets` and check the boot log and nested child resolution; fix `verify.mjs` first so the next run catches it. |
| A plugin is refused or stays pending | Load `dsh-upgrade-plugin`; fix our plugin and release, or park/exempt a third-party plugin with explicit risk acceptance and smoke tests. |
| Sessions refuse to resume | Fix the preset recorded in the session header; never edit session logs; verify migration on one old session. |
| `git`, `ssh`, `ps`, or CAs are missing | Run the rehydrate procedure from RUNBOOK after `apt-get update`; hand the exact commands to the operator if the environment blocks it. |
| A restart is required | Ask the operator to restart the container; never kill PID 1 or PID 2; rerun verify before opening the GUI. |
| A gate or credential refuses a write | Stop, keep the exact command and error, report it, and do not bypass or expose tokens. |
| This skill is missing a failure mode or gives wrong advice | Capture one lesson with `learning-loop` if available, fix the skill in `dsh-skills` by issue and pull request, and update the installed copy from the released version. |
