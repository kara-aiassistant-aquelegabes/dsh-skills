# Python standards

Apply these rules to `.py` files. The baseline is [PEP 8](https://peps.python.org/pep-0008/)
for style and [PEP 257](https://peps.python.org/pep-0257/) for docstrings, with the
house rules from `SKILL.md`. Project configuration and explicit user
instructions win over the defaults here. PEP 8 itself says consistency with
the surrounding code and readability outrank a rule, so do not break
compatibility for a style point.

## Layout and formatting

- Indent with four spaces per level. Never mix tabs and spaces.
- Keep code lines at 79 characters and comments and docstrings at 72. A team
  may agree on a wider code limit up to 99; comments and docstrings stay at
  72. Pass the project's limit to the audit with `--line-length`.
- Use implicit continuation inside parentheses, brackets and braces before a
  backslash. Hanging indents add a level and keep arguments off the first
  line when they are not aligned vertically.
- Put two blank lines around top-level functions and classes, and one blank
  line around methods inside a class.
- Use one statement per line. Avoid compound statements such as
  `if ready: run()` and semicolon-separated statements.
- Write UTF-8 and omit the encoding declaration. Use non-ASCII only where it
  adds meaning.
- Pick one quote character and stay consistent. Use the other quote to avoid
  escapes, and always use `"""` for triple-quoted strings and docstrings.

## Imports

- Put imports at the top, after the module docstring and any `from __future__`
  imports, and before module constants and other code.
- Group imports in this order: standard library, third-party, local
  application. Separate groups with a blank line.
- Import one module per line. `from subprocess import Popen, PIPE` may list
  several names from one module.
- Prefer absolute imports. Explicit relative imports are acceptable in a
  complex package where an absolute path repeats the package name.
- Avoid `from module import *`. Import the names explicitly, or use it only
  when republishing a documented public interface.
- Put module dunders such as `__all__` and `__version__` after the docstring,
  after `from __future__` imports and before ordinary imports.

## Whitespace and line breaks

- No space immediately inside brackets or braces, before a comma, semicolon
  or colon, before a call or index parenthesis, or around a slice colon when
  a parameter is omitted. For slices with expressions on both sides, use the
  same spacing on both sides.
- Surround binary operators with one space: assignment, augmented
  assignment, comparisons, boolean operators and `not`. Do not align
  assignments with extra spaces.
- Do not put spaces around `=` for a keyword argument or for an unannotated
  default. With an annotation, write `value: int = 1`.
- Use spaces around `->` in a return annotation and write `name: Type`.
- Put a single space after `#` in comments. An inline comment is separated
  from the statement by at least two spaces.
- Avoid trailing whitespace everywhere, including blank lines.

A formatter such as Ruff format or Black applies most of this section. Keep
its configuration in the project and run it in CI; review the remaining
choices by reading the code.

## Comments and docstrings

- Comments explain why, not what. Keep them current; a stale comment is worse
  than none.
- Write block comments as complete sentences, starting with a capital letter
  unless the first word is an identifier. Write them in English like the rest
  of the repository.
- Use inline comments sparingly. They state a non-obvious reason and do not
  repeat the statement.
- Write docstrings for public modules, classes, functions and methods. A
  non-public method still gets a short comment when its intent is not clear.
- Follow PEP 257: a one-line docstring closes on the same line; a multi-line
  docstring has a summary line, a blank line, details, and closing `"""` on
  its own line.

```python
def load_session(token: str) -> Session | None:
    """Return the session for a token, or None when it is absent."""
    return self._sessions.get(token)
```

## Naming

| Item | Convention |
| --- | --- |
| Package and module | Short lowercase names; underscores only when they aid readability |
| Class | `CapWords`, with leading underscores for internal classes |
| Exception | `CapWords`; add the `Error` suffix when it signals an error |
| Function, method, variable | `snake_case` |
| Constant | `UPPER_CASE_WITH_UNDERSCORES` |
| Type variable | Short `CapWords`, such as `T` or `AnyStr`; `_co` and `_contra` suffixes when needed |
| Instance method first argument | `self` |
| Class method first argument | `cls` |
| Non-public attribute or method | One leading underscore |
| Name clashing with a keyword | One trailing underscore, such as `class_` |

- Do not use `l`, `O` or `I` as one-character names.
- Use ASCII identifiers and English words.
- Use double leading underscores only for name mangling in a class designed
  for inheritance.
- `mixedCase` is allowed only where the surrounding legacy code already uses
  it.
- Expose simple public attributes directly. Use properties when behavior must
  run on access, and keep that behavior side-effect free where practical.
- Declare the public API with `__all__` when a module has a deliberate public
  surface.

## Programming recommendations

- Compare with `None` using `is` and `is not`, never `==` or `!=`. Use
  `x is not None` rather than `not x is None`.
- Let empty sequences be falsey: write `if items:` and `if not items:`
  instead of comparing `len(items)` with zero.
- Use `isinstance(value, Type)` instead of comparing `type(value)`.
- Use `str.startswith` and `str.endswith` instead of slicing a prefix or
  suffix.
- Do not compare a boolean with `True` or `False` using `==`, `!=`, `is` or
  `is not`; test the value directly.
- Assign a lambda to a name only when it must be embedded in an expression;
  a named function uses `def`, which gives tracebacks and tools a real name.
- Derive exceptions from `Exception`, not `BaseException`. Catch the specific
  exception you can handle; a bare `except:` also catches `KeyboardInterrupt`
  and `SystemExit`. When catching everything for cleanup or logging, use
  `except Exception:` or re-raise.
- Chain exceptions with `raise NewError(...) from error` so the cause is
  preserved. Use `from None` only when the old cause is noise, and carry the
  details the caller needs into the new exception.
- Keep the `try` body at the minimum that can raise the handled error. Put
  code that should run only after success in `else`.
- Use `with` for files, locks, sockets and other resources. A context manager
  does one job: acquire or release. Use a separate transaction method when
  the block does more.
- Be consistent in `return`: a function either returns a value on every path
  or returns none on every path. Do not use `return`, `break` or `continue`
  inside `finally`; they cancel active exceptions.
- Build long strings with `"".join(parts)`, not repeated `+=` inside a loop.
- Do not write string literals that depend on trailing whitespace.

## House rules for Python

### Type annotations

Annotate public function and method parameters and return values, module
constants that cross module boundaries, and class attributes that other code
uses. Use PEP 484 syntax, including `X | None` on Python 3.10+, `list[str]`
and `Callable`. Keep a type checker, mypy with `strict = true` or pyright, in
CI for new code.

Do not use `typing.Any`. It turns type checking off for everything it reaches,
just as `any` does in TypeScript. Use `object` at a boundary and narrow it
with checks, `isinstance`, a protocol or a schema. `Any` is not allowed in
annotations, casts or imported aliases.

```python
from typing import Protocol, runtime_checkable


@runtime_checkable
class HasName(Protocol):
    name: str


def greet(value: object) -> str:
    if isinstance(value, HasName):
        return f"hello {value.name}"
    return "hello"
```

### Immutability and errors

Treat data as immutable by default. Use tuples, `frozenset` and frozen
dataclasses for values that do not change, return new lists from transforms,
and never use a mutable value as a default argument. Mutate at a boundary you
own deliberately, such as a large buffer, and comment why.

Handle errors where they happen and preserve the cause with `raise ... from`.
A caught error is logged, re-raised, or returned as a typed error result;
silently ignoring it is a defect.

### Files, configuration and tests

- The 400-line ceiling and the per-folder `AGENTS.md` index apply to Python
  code and to hand-written tests, harnesses and fixtures modules. Split a
  suite with `conftest.py` or a shared support module and thin `test_*.py`
  entries; see [testing-and-review.md](testing-and-review.md).
- `config.json` holds immutable, non-user-managed settings. Read it through
  one validated loader and import the typed object; keep secrets in the
  environment or a vault. User-managed settings belong in a typed `config.py`
  module, validated at startup, not in `config.json`.
- A project layout that works for a package is:

```text
src/
  package/
    __init__.py
    service.py
tests/
  conftest.py
  test_service.py
pyproject.toml
```

- Use pytest. Name tests `test_*.py`, state the behavior and condition in the
  name, follow arrange, act, assert, and use `pytest.raises` with a specific
  exception. Keep fixture data in JSON, JSONL or temporary files, not in
  long string literals.

## Validation

Use the bundled static audit for the house rules and the unambiguous PEP 8
checks:

```sh
node <skill-dir>/scripts/audit-python.mjs <project-dir>
node <skill-dir>/scripts/audit-python.mjs <project-dir> --json
node <skill-dir>/scripts/agents-index.mjs <project-dir> --check --recursive
```

The audit checks the 400-line ceiling, `Any`, folder indexes, line length,
indentation, trailing whitespace, wildcard and late imports, naming,
`except:`, singleton comparisons, lambda assignments, boolean comparisons,
direct `type()` comparisons and syntax errors. It does not replace a full
linter or type checker. Use Ruff for the entire PEP 8 rule set and formatting,
and mypy or pyright for types:

```toml
[tool.ruff]
line-length = 79
target-version = "py310"

[tool.ruff.lint]
select = ["E", "W", "F", "I", "N", "B", "UP", "SIM"]

[tool.mypy]
strict = true
```

Adjust `target-version` to the project's declared Python version. Run
`ruff check .`, `ruff format --check .`, the type checker and `pytest` in CI.
The bundled audit accepts `--line-length` for a project that adopts a wider
code limit; comments and docstrings remain checked at 72. A trailing
`# noqa` suppresses line-level findings from the bundled audit for that line.
See [python-audit.md](python-audit.md) for every rule and limitation.
