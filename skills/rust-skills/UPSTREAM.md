# Upstream

- Source: https://github.com/leonardomso/rust-skills/tree/0e94a9e517cb2539bfd30694f5d785f610c27374
- Project: https://github.com/leonardomso/rust-skills
- Commit: `0e94a9e517cb2539bfd30694f5d785f610c27374`, upstream `metadata.version` 1.7.0 (2026-11-26)
- License: MIT, Copyright (c) 2025 Leonardo Maldonado. The license text is kept in `LICENSE`.

## What changed

This skill is derived from the upstream repository at the commit above. The
local changes are limited to `SKILL.md`; every file under `rules/`,
`references/pragmatic-rust-guidelines.md` and `LICENSE` is byte-identical to
the pinned commit and is listed with its SHA-256 in `UPSTREAM.sha256`.

- `SKILL.md` adds the `## Companion skill` section that loads
  `coding-standards` with the `skill` tool, states that this skill owns the
  Rust rules while `coding-standards` remains the shared floor, links
  `references/pragmatic-rust-guidelines.md`, and says what to do when the
  baseline skill is not installed.
- `SKILL.md` replaces the single-file install fallback that fetched rules from
  `raw.githubusercontent.com/leonardomso/rust-skills/master/rules/<id>.md`
  with a statement that all rules ship in `rules/` and must not be fetched
  from the network.
- `SKILL.md` appends the required `## When this skill fails` section.
- The upstream `SKILL.md` SHA-256 at the pinned commit is
  `10c1046a55c8cde1428b29a4896e900f1f86fddf93f9f5963dac76fca9c1503d`;
  `SKILL.md` is excluded from `UPSTREAM.sha256` because of the edits above.

## Not vendored

- `checks/` (Python and Cargo compile-check harness, `Cargo.toml`,
  `Cargo.lock`, `src/lib.rs`, `rust-toolchain.toml`)
- `.github/workflows/ci.yml`
- `README.md`, `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, `CHANGELOG.md`

They are repository maintenance files; the skill does not need them, and the
Cargo harness would fetch crates. Upstream CI compile-checked the examples at
the pinned commit with Rust 1.100.0; our `UPSTREAM.sha256` and
`test/rust-skills.test.mjs` ensure the shipped rule bytes match that commit.

## Audit

All 289 blobs at the pinned commit were inspected on 2026-12-27 before
vendoring. No binaries, install scripts, network client calls, hidden Unicode,
prompt injection or credential payloads were found. The only executable code
upstream is the excluded `checks/` harness. No upstream file was executed.

## Updating

1. Read the new upstream commit and inspect its tree for unexpected files or
   code before copying anything.
2. Replace `rules/`, `references/pragmatic-rust-guidelines.md` and `LICENSE`
   with the files from the new commit.
3. Reapply the three `SKILL.md` edits: the `## Companion skill` section
   (including the pragmatic guidelines link), the no-network sentence, and
   the final `## When this skill fails` section.
4. Regenerate `UPSTREAM.sha256` for `rules/`, `references/` and `LICENSE`, and
   record the new upstream `SKILL.md` SHA-256 and commit in this file.
5. Run `npm test` in the dsh-skills checkout and open a pull request.
