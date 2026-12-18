# Python audit

`scripts/audit-python.mjs` runs the mechanically checkable rules of
`coding-standards` over a Python project. It reads `.py` source text and
`AGENTS.md` files; nothing in the project is executed and no file is modified.

## Usage

```sh
node <skill-dir>/scripts/audit-python.mjs <project-dir>
node <skill-dir>/scripts/audit-python.mjs <project-dir> --json
node <skill-dir>/scripts/audit-python.mjs <project-dir> --line-length 99
node <skill-dir>/scripts/audit-python.mjs <project-dir> \
  --agents-index /path/to/dsh-skills/skills/coding-standards/scripts/agents-index.mjs
```

Options:

- `--json`: print `{ ok, problems, warnings, summary }`.
- `--agents-index <path>`: override the `agents-index.mjs` script path. The
  default is the sibling `coding-standards/scripts/agents-index.mjs`.
- `--line-length <n>`: code line limit, default 79. Comments and docstrings
  stay at 72, as PEP 8 specifies.
- `--help`: usage and exit codes.

Problem lines use `file:line: rule (source-skill) message`:

```text
src/service.py:3: python-imports (coding-standards) wildcard import; import the names explicitly
src/service.py:18: python-naming (coding-standards) class "bad_class" should use CapWords
```

Problems go to stdout and warnings to stderr with a `warning: ` prefix.
`--json` puts both lists in one object. Exit codes: `0` clean (warnings
allowed), `1` problems found, `2` usage or environment error.

```json
{
  "ok": false,
  "problems": [
    {
      "file": "src/service.py",
      "line": 5,
      "rule": "no-any",
      "skill": "coding-standards",
      "message": "uses Any type; use object and narrow it"
    }
  ],
  "warnings": [],
  "summary": { "problems": 1, "files": 4 }
}
```

`summary.files` is the number of `.py` files inspected. Test files are
included.

## Rules

Every finding has `skill` set to `coding-standards`.

| Rule | Checks |
| --- | --- |
| `source-file-length` | A `.py` file above 400 physical lines, including tests. Reported at line 401. |
| `no-any` | `typing.Any` or `typing_extensions.Any` in annotations or expressions, including an imported alias and a `typing.Any` attribute. Use `object` and narrow it. |
| `agents-index` | A folder with two or more `.py` files or any `.py` above 200 lines must have `AGENTS.md`; missing descriptions and drift from `agents-index.mjs --check` are reported. Missing or unusable `agents-index` or its interpreter exits 2 as an environment error. |
| `python-line-length` | Code lines above `--line-length`; comment and docstring lines above 72. |
| `python-indentation` | A tab in leading whitespace outside a string, or a block indent that is not a multiple of four spaces. Inconsistent mixed indentation is a syntax error and is reported as `python-syntax`. |
| `python-trailing-whitespace` | Space or tab at the end of a line. |
| `python-imports` | Wildcard `from module import *`, multiple modules in one `import`, and a top-level import after non-import module code. |
| `python-naming` | Functions, methods and arguments outside `snake_case`; classes outside `CapWords`; instance methods whose first argument is not `self`; `classmethod` whose first argument is not `cls`; one-character names `l`, `O` and `I`. Dunder methods and `staticmethod` are exempt from the receiver check. |
| `python-exceptions` | A bare `except:` without a type. |
| `python-singletons` | `== None`, `!= None` and `not ... is` forms that should use `is None` or `is not None`. |
| `python-lambda-assignment` | Binding a lambda directly to a name with `=` or an annotated assignment. |
| `python-boolean-comparison` | Comparing a value with `True` or `False` using `==`, `!=`, `is` or `is not`. |
| `python-type-check` | Comparing `type(value)` directly instead of using `isinstance`. |
| `python-syntax` | A parse or tokenizer error, reported with line and column. AST checks for that file are skipped and the file is reported once. |

## Limits

- The audit is a static check, not a full PEP 8 linter. It does not check
  operator spacing, blank lines, line wrapping, import grouping and ordering,
  missing docstrings, exception class suffixes, exception chaining, return
  consistency, empty-sequence truthiness or control flow in `finally`.
  Use a formatter and a full linter for those, plus a type checker for types.
- It does not read `pyproject.toml` or Ruff configuration. A project that
  adopts a wider code line limit passes `--line-length`; comments and
  docstrings remain at 72.
- `# noqa` anywhere in a comment on a line suppresses that line's style
  findings. It does not suppress `python-syntax`, `source-file-length` or
  `agents-index`. There is no per-rule `# noqa` code list.
- The parser runs under the interpreter selected by `PYTHON`, then `python3`,
  then `python`. Python 3.10 or newer is required. Missing Python is an
  environment error (exit 2), not a finding.
- The `agents-index` rule counts only `.py` files for its threshold, then runs
  `agents-index.mjs --check` only on the folders that qualify or already
  carry a managed index. A single small Python file at the project root does
  not require an index. In a mixed project, a selected folder that also has
  JS/TS files makes the generator require TypeScript.
- Files under `.git`, `node_modules`, `.venv`, `venv`, `__pycache__`,
  `.mypy_cache`, `.pytest_cache`, `.ruff_cache`, `build`, `dist`, `coverage`,
  `vendor` and `.tox` are ignored. `.pyi` type stubs are not Python source
  modules for this audit.
- All checks are static and no target code is imported or executed. A syntax
  error produces a problem; it never runs a module to inspect it.

## Running from the skill

```sh
# From a dsh-skills checkout, against any Python project
node skills/coding-standards/scripts/audit-python.mjs /path/to/project

# The index step it calls, runnable on its own
node skills/coding-standards/scripts/agents-index.mjs /path/to/project --check --recursive
```

The audit complements [python.md](python.md). Start with the standards, apply
the fix in the same edit task when the project is being changed, and use the
audit before closing the work. For DSH plugin projects, use
`dsh-plugin-standards` and its `audit-plugin.mjs` instead; that audit covers
the browser UI and package rules for JS/TS plugins.

## Files

- `scripts/audit-python.mjs`: CLI, option parsing and exit codes.
- `scripts/python-audit/check.mjs`: file discovery, 400-line ceiling, analyzer
  orchestration and result aggregation.
- `scripts/python-audit/index.mjs`: Python folder threshold and
  `agents-index.mjs` invocation.
- `scripts/python/analyze.mjs`: Node wrapper that resolves Python and sends
  file text as JSON.
- `scripts/python/analyze.py`: Python entry point that parses text with `ast`
  and `tokenize` and prints JSON.
- `scripts/python/functions.py`: function extraction for the `AGENTS.md`
  index.
- `scripts/python/style.py`: PEP 8 and house-style findings.
- `scripts/python/rules.py`: `Any`, exception, comparison, lambda and naming
  AST rules used by `style.py`.
