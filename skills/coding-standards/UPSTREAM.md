# Upstream

- Source: https://github.com/affaan-m/ECC/blob/d29cf651c795869f733669c33e3d33dfd8307d10/skills/coding-standards/SKILL.md
- Project: https://github.com/affaan-m/ECC
- Commit: `d29cf651c795869f733669c33e3d33dfd8307d10`, the last commit to touch
  `skills/coding-standards/SKILL.md` at import time (2026-08-12)
- License: MIT, Copyright (c) 2026 Affaan Mustafa

## What changed

This skill is derived from the ECC skill, not a verbatim copy. Changes made
for this repository:

- The 552-line `SKILL.md` was split into a shorter `SKILL.md` and on-demand
  files under `references/`.
- ECC-only references (`frontend-patterns`, `backend-patterns`, `api-design`
  skill, `rules/common/coding-style.md`) were removed so the skill stands on
  its own.
- House defaults were added: the 400-line ceiling and 200-350 target, the
  TypeScript preference with a feasibility check and question for
  JavaScript-only projects, the `config.json` extraction rule, and the
  per-folder `AGENTS.md` function index.
- The compliance behaviour was added: read-only encounters ask before
  porting, active edit tasks port touched files in the same change, with the
  JavaScript-only TypeScript port as the exception that always asks.
- Examples were updated to modern syntax (import attributes, `Error` cause,
  `safeParse`) and the files were rewritten in the repository's style.
- A companion note points DSH plugin browser UI to `dsh-plugin-standards`, and
  the compliance procedure combines violations from other applicable skills
  into one reading pass and one question.
- The `config.json` rule was narrowed to immutable, non-user-managed
  configuration, and a `config.ts`/`config.js` configuration module was
  documented for user-managed settings, verified against DSH plugin config
  schemas and the Host settings service.
- A bundled `agents-index.mjs` script generates and checks the per-folder
  `AGENTS.md` function index from TypeScript and JavaScript source files.
- Python support was added from PEP 8 and PEP 257: a `references/python.md`
  baseline with house rules, a `scripts/audit-python.mjs` static audit with a
  shared Python standard-library analyzer, and Python source support in
  `agents-index.mjs` for `.py` files, docstrings and leading comments.
- Rust support was added: the skill points Rust code to the `rust-skills`
  companion, and `agents-index.mjs` extracts free functions, impl and trait
  methods, nested and module functions, doc comments, parameters and line
  ranges from `.rs` files through `scripts/agents-index/rust.mjs`.
