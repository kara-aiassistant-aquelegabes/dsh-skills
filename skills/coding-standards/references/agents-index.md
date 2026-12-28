# Per-folder AGENTS.md index

An `AGENTS.md` in a folder is a function index plus any short note an agent
needs to navigate that folder without reading every file.

## When to create one

Create the index when the folder contains two or more source files or any
source file above 200 lines. Create it earlier when finding a function
would otherwise mean reading a whole file. The threshold lives once in
`scripts/agents-index/threshold.mjs` and is shared by `agents-index.mjs`, the
Python audit and the plugin audit.

Source files include TypeScript, JavaScript, Python and Rust. Test modules count
as source files: a test folder with two or more source files or a file above
200 lines gets its own `AGENTS.md` index. Fixture data such as JSON and JSONL
files is not a source file, and folders that hold only those files are
skipped. A folder of source files that meets the threshold but has no named
functions still gets an index: its managed block lists the data-only source
files instead of tables. The generator follows this threshold in recursive
mode; a folder passed explicitly is always processed, and a single small
data-only folder passed explicitly gets no block.

Large test suites follow the split pattern in
[testing-and-review.md](testing-and-review.md).

## Generate the index

Use the bundled script instead of writing the tables by hand. `<skill-dir>` is
the directory reported when the skill loads:

```sh
node <skill-dir>/scripts/agents-index.mjs <folder> --write
node <skill-dir>/scripts/agents-index.mjs <folder> --check
```

- `--write` creates or updates the `AGENTS.md` of each folder, including a
  qualifying data-only folder. With `--recursive` it also maintains the
  folder-index links in root and ancestor `AGENTS.md` files.
- `--check` compares without writing and fails when the file is stale or
  missing, or a description is missing. With `--recursive` it also fails when
  a folder-index link is missing or a folder-indexes block is stale.
- `--fill-from-comments` is valid only together with `--write`; combined
  with `--check` or used without `--write` it exits `2` as a usage error.
  It harvests a one-line summary for a function missing a description and
  inserts it as a `/** ... */` comment in the source (see Descriptions).
  JavaScript and TypeScript only; Python and Rust files are never rewritten.
- `--recursive` walks subfolders and processes those with two or more direct
  source files, a file above 200 lines, or an existing managed block. It also
  resolves the root and maintains or validates the folder-index link blocks
  described in [Folder-index links](#folder-index-links).
- `--typescript <path>` loads the compiler from that directory. The path may
  be a project directory, a `node_modules` directory, or the `typescript`
  package directory. It takes precedence over `AGENTS_INDEX_TYPESCRIPT`.
- `--help` prints usage. The modes `--write` and `--check` are mutually
  exclusive.

The `AGENTS_INDEX_TYPESCRIPT` environment variable takes the same path when
`--typescript` is absent.

Exit codes: `0` success, `1` drift, missing index, missing or stale
folder-index link, parse error or missing description, `2` invalid usage or
missing TypeScript or Python. The script
needs Node 20 or newer and the classic `typescript` compiler API (the 5.9.x
line pinned by this repository; TypeScript 7's different API is rejected). The
package is resolved from `--typescript`, then `AGENTS_INDEX_TYPESCRIPT`, then
the target project, the current directory and this skill checkout. Before
failing, it checks sibling `dsh-skills` clones at `<ancestor>/dsh-skills` and
`<ancestor>/projects/dsh-skills` for each ancestor of the target folders and
the current directory. Running `npm install` in the `dsh-skills` clone installs
the pinned version.

Python files use a separate parser that runs under Python 3.10 or newer. The
script resolves the interpreter from `PYTHON`, then `python3`, then `python`.
Python-only folders never load the TypeScript compiler. A folder mixing Python
with JavaScript or TypeScript needs both interpreters, and an unavailable one
makes the run exit `2` with an actionable message. The `PYTHON` environment
variable is the override when the default command is not the interpreter the
project uses.

Rust files use a bundled dependency-free Node scanner that reads the source
text and never runs `rustc`. It needs neither TypeScript nor Python, so
Rust-only folders never load the TypeScript compiler. A mixed folder loads only
the parsers its file extensions need.

### Installed skill copy

An installed copy such as `~/.dsh/skills/coding-standards` has no
`node_modules`. When the target project also has no TypeScript dependency, run
the generator from a `dsh-skills` clone with its dependencies installed:

```sh
cd <clone>
npm install
node skills/coding-standards/scripts/agents-index.mjs <project> --check
```

A reproducible one-liner from a clone that already ran `npm install`:

```sh
cd <clone> && node skills/coding-standards/scripts/agents-index.mjs <project> --check
```

The installed copy works without changing directory when `--typescript` or
`AGENTS_INDEX_TYPESCRIPT` names a directory that holds the compiler, for
example the clone root, its `node_modules` directory or its `typescript`
package directory:

```sh
node ~/.dsh/skills/coding-standards/scripts/agents-index.mjs <project> --check --typescript <clone>
AGENTS_INDEX_TYPESCRIPT=<clone> node ~/.dsh/skills/coding-standards/scripts/agents-index.mjs <project> --check
```

When a sibling clone with installed dependencies sits next to the target
project or the current directory, the installed copy finds it with no extra
flag. When resolution fails, the error exits `2`, names `--typescript` and
`AGENTS_INDEX_TYPESCRIPT`, and prints an exact command from the detected clone
(or a clone-relative example when none is found).

The tool is split into `scripts/agents-index.mjs` for the CLI and file writes,
`scripts/agents-index/parse.mjs` for TypeScript and JavaScript AST
extraction, `scripts/agents-index/typescript.mjs` for compiler resolution,
`scripts/agents-index/rust-lexer.mjs` for Rust tokenization, comments and
delimiter validation, `scripts/agents-index/rust.mjs` for Rust function,
method, trait, nested and module extraction and doc-comment descriptions,
`scripts/agents-index/markdown.mjs` for tables, escaping, data-folder notes
and managed blocks, `scripts/agents-index/folder-links.mjs` for recursive
root resolution and folder-index link maintenance and checks,
`scripts/agents-index/threshold.mjs` for the shared source extensions,
ignored directories, line counting and folder threshold, and the shared
`scripts/python/` analyzer for Python extraction.

The script indexes `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`,
`.cjs`, `.py` and `.rs` files. It skips `.d.*` and minified JavaScript files,
`.pyi` stubs, and directories named `node_modules`, `.git`, `dist`, `build`,
`coverage`, `vendor`, `__pycache__`, `.venv`, `venv`, `.mypy_cache`,
`.pytest_cache`, `.ruff_cache`, `.tox` and `target`. The `target` directory is
Rust build output and is never indexed. Other languages keep the manual table
format below.

The script writes a managed block:

```markdown
<!-- agents-index:begin -->
## Index
...
<!-- agents-index:end -->
```

Everything outside the markers, including manual notes and the file heading,
is preserved. An existing `## Index` section without markers is replaced by
the managed block and its descriptions are reused. A new file gets the folder
name as its heading. If a folder has no indexable functions and does not meet
the threshold, the managed block is removed and the rest of the file survives;
the script never deletes `AGENTS.md`. A folder that meets the threshold with
no named functions gets a data-folder note that lists its sorted source files:

```markdown
<!-- agents-index:begin -->
## Index

No named functions; data-only source files: `en.ts`, `pt.ts`.
<!-- agents-index:end -->
```

### Descriptions

- Prefer the first sentence of the JSDoc or leading comment directly above the
  declaration. Accepted placements:
  - a function assigned to a variable: comment above the variable declaration;
  - a named function expression in an object property, as in
    `SegmentedTabs: function SegmentedTabs() {}`: comment above the property;
  - a named function expression returned from a function, as in
    `return function record(...) {}`, `return async function handler(...) {}`
    or a parenthesized form: comment above the `return` statement.
  Directive comments such as `eslint-*`, `@ts-*`, `c8`, `istanbul`, `v8`,
  `prettier-ignore`, `TODO` and `FIXME` are ignored.
- For a Python function or method, use the first sentence of its docstring.
  Without a docstring, use a leading `#` comment directly above the first
  decorator or the `def` line. Directive comments such as `noqa`,
  `type: ignore`, `pylint:`, `fmt:`, `TODO` and `FIXME` are ignored.
- For a Rust function, method or trait default method, use the first sentence
  of a `///` doc comment, a `/** ... */` block doc comment, or a leading `//`
  comment directly above the item. Attributes may sit between the comment and
  the item. Directive comments such as `clippy`, `allow(...)`, `TODO` and
  `FIXME` are ignored.
- Anonymous functions, anonymous callbacks and object shorthand methods stay
  excluded. Every named function, including nested test helpers, returned
  function expressions and object-literal stubs, needs a leading summary
  comment or an edited description in `AGENTS.md`.
- Otherwise keep the description already in the `AGENTS.md` table for that
  file and function.
- Otherwise write `TODO: describe this function.` and exit with code 1.
  Add a leading summary comment or edit the description in `AGENTS.md` and run
  the script again; the edited description is preserved on the next run.

With `--write --fill-from-comments`, a function that would otherwise be
missing gets a first draft harvested from the comments already in the file,
in this order:

- the `@returns` text of its leading comment block, when that block has no
  prose summary (only tags such as `@param` and `@returns`). The inserted
  one-line comment goes above that block, so the next run reads it as the
  leading summary.
- the nearest detached comment block above the declaration, separated from
  it by more than one newline, when the function has no leading comment.
  The inserted one-line comment goes directly above the declaration.

The fill runs after parsing and before the index is rendered, so line
ranges already reflect the inserted lines. A description already stored in
the table is kept and the source is left untouched, as is a function whose
leading comment already yields a description. Functions with no harvestable
comment are listed on stderr as `no harvestable comment for <file>:<name>`
and still fail as missing. `--check` is unchanged: it never fills, and still
fails when a description is absent, even if one could be harvested. Python and
Rust files are out of scope for the fill.

## Format

One `## Index` section and one table per source file. List functions in
file order.

```markdown
# auth

<!-- agents-index:begin -->
## Index

### `login.ts`

| Function | Lines | Parameters | Description |
| --- | --- | --- | --- |
| `login` | 12-48 | `email: string, password: string` | Verifies credentials and returns a session token. |
| `readSession` | 50-71 | `token: string` | Loads and validates a session by token. |
| `SessionStore.prune` | 73-91 | `now: Date` | Drops sessions expired at `now` and returns the removed count. |

### `session-store.ts`

| Function | Lines | Parameters | Description |
| --- | --- | --- | --- |
| `SessionStore.get` | 10-24 | `token: string` | Returns the stored session or `undefined`. |
| `SessionStore.save` | 26-41 | `session: Session` | Persists a session and returns its token. |
<!-- agents-index:end -->
```

Rules for the table:

- One row per named function: function declarations, named function
  expressions (including object-property values and returned expressions),
  arrow functions assigned to a variable, class methods, the constructor as
  `Class.constructor`, and accessors as `Class.get name` and
  `Class.set name`.
- In Python, include `def` and `async def`, nested functions and methods, and
  dunder methods under their real names such as `Class.__init__`. Lambdas and
  `.pyi` stubs have no rows.
- In Rust, include free functions with modifiers such as `pub`, `pub(...)`,
  `async`, `unsafe`, `const` and `extern "ABI"`, methods inside `impl` blocks
  qualified by the last path segment of the target type (`Type.method`,
  including `impl<T> Type<T>` and `impl Trait for Type`), default methods
  inside `trait` blocks with a body (`Trait.method`), nested functions
  (`outer.inner`) and functions inside `mod` blocks (`module.function`, nested
  modules joined with `.`). Trait method declarations without a body, closures,
  function declarations in `extern` blocks and macro-generated functions have
  no rows, and macros are never expanded.
- Nested functions and methods use a qualified path: `outer.inner`,
  `Class.method.inner`. Internal functions are included, not only exports,
  including nested test helpers and returned factory functions.
- Anonymous callbacks, inline lambdas, overload signatures without a body,
  `declare` and abstract members, and object shorthand methods are excluded.
- `Lines` is the 1-based inclusive range in the final file, start to end.
  Leading comments are excluded. A function assigned to a variable starts at
  the declaration statement; a named function expression in a property or
  return statement starts at the `function` keyword.
- In Python, the range starts at the first decorator when the function has
  one, otherwise at the `def` or `async def` line, and ends at the last body
  line. Leading comments are excluded.
- In Rust, the range starts at the `fn` keyword line and ends at the closing
  brace line of the body. Leading comments and attributes are excluded.
- `Parameters` copies the parameter list with types when the language has
  them, and says `none` when the function takes no parameters.
- Python parameters are normalized to one line with positional-only `/`,
  `*args`, keyword-only `*`, `**kwargs`, annotations and defaults. A default
  on an annotated parameter uses spaces around `=`.
- Rust parameters are normalized to one line, including patterns and types,
  such as `mut value: u32, name: &str`. Generics and `where` clauses stay out
  of the Parameters column, and an empty list says `none`.
- `Description` is one sentence about what the function does.
- A file with no functions is left out; types-only or constants-only files
  can be mentioned in one line above the tables if that helps navigation.
  When no file in the folder has functions and the folder meets the threshold,
  the data-folder note replaces the tables.

## Folder-index links

With `--recursive`, the script manages links to generated folder indexes in
root and ancestor `AGENTS.md` files. A folder index is an `AGENTS.md` with the
`agents-index` managed block. The root file itself is never listed as a
folder index under itself.

A recursive run resolves the root from its first explicit target. When
`git -C <target> rev-parse --show-toplevel` succeeds, the repository top-level
is the root. Otherwise, or when git is unavailable, the first target path is
the root. Later explicit targets use that same root, and the folders collected
under it form the set the block manages.

The managed block uses these markers:

```markdown
<!-- folder-indexes:begin -->
## Folder indexes

- [<root-relative index path>](<target relative to the block file>)
<!-- folder-indexes:end -->
```

Each entry has the form
`- [<root-relative path>/AGENTS.md](<target relative to this file>)`. Link
text is always the root-relative path of the index with posix slashes, sorted
by that path. The link target is relative to the directory of the `AGENTS.md`
that contains the block. For an index in `src/classify`, the root entry has
link text `src/classify/AGENTS.md` and target `src/classify/AGENTS.md`, while
a nested `src/AGENTS.md` keeps the same link text and uses target
`classify/AGENTS.md`.

`--write --recursive` processes the folder indexes first and then maintains
the block. It creates the root `AGENTS.md` with a `# <root folder name>`
heading and the block when at least one descendant folder index exists. It
adds the block to every existing ancestor `AGENTS.md` along the path of a
generated folder index, and updates or removes blocks that became stale in
other existing files. Manual notes and hand-written link lists outside the
block are preserved; an existing block is updated in place and a missing one
is appended after a blank line. The block coexists with the folder's own
`agents-index` block. Only one of the two markers present in a file is an
error. When no descendant folder index remains, the block is removed.

`--check --recursive` builds the folder-index set from the disk without
writing. For each index, excluding the root file itself, it finds the nearest
ancestor directory strictly above the index that has an `AGENTS.md` and
requires a markdown link in that file whose target resolves to the index. A
manual link outside the managed block is accepted, with `./`, `../` or a
root-relative target, resolved from the containing file and normalized. When
no ancestor `AGENTS.md` exists, the root `AGENTS.md` must link the index. Every
existing folder-indexes block must also match the expected entries: a missing
or stale entry fails with exit code `1` and a message that names the file and
the index, and suggests `agents-index.mjs --write --recursive`.

A non-recursive run keeps its previous behavior: it only manages the folder's
own `agents-index` block and leaves folder-index links untouched.

## Maintenance

Run the script with `--write` in the same change that adds, removes, renames,
or re-signatures a function, or that moves its line range. Run `--check` before
closing the task; line numbers shift whenever code above them changes. A stale
index is a defect and gets fixed the next time the folder is touched.

The DSH loader reads every `AGENTS.md` above the working directory into
context automatically. Keep the file to the index and short notes. Put
project-wide instructions in the root `AGENTS.md` and let
`--write --recursive` maintain the folder-index link block instead of listing
folder indexes by hand. Hand-written notes and manual link lists outside the
block are preserved. Run `--check --recursive` before closing the task; it
fails when a generated folder index is not linked from its nearest ancestor
or its block is stale.
