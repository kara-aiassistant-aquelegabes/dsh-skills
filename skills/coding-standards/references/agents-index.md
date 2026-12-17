# Per-folder AGENTS.md index

An `AGENTS.md` in a folder is a function index plus any short note an agent
needs to navigate that folder without reading every file.

## When to create one

Create the index when the folder contains two or more source files or any
source file above 200 lines. Create it earlier when finding a function
would otherwise mean reading a whole file.

Source files include TypeScript, JavaScript, and any other language where
named functions can be located by line. Skip folders that hold only data,
configuration, or generated output. The generator follows this threshold in
recursive mode; a folder passed explicitly is always processed.

## Generate the index

Use the bundled script instead of writing the tables by hand. `<skill-dir>` is
the directory reported when the skill loads:

```sh
node <skill-dir>/scripts/agents-index.mjs <folder> --write
node <skill-dir>/scripts/agents-index.mjs <folder> --check
```

- `--write` creates or updates the `AGENTS.md` of each folder.
- `--check` compares without writing and fails when the file is stale or a
  description is missing.
- `--recursive` walks subfolders and processes those with two or more direct
  source files, a file above 200 lines, or an existing managed block.
- `--help` prints usage. The modes `--write` and `--check` are mutually
  exclusive.

Exit codes: `0` success, `1` drift, parse error or missing description, `2`
invalid usage or missing TypeScript. The script needs Node 20 or newer and the
classic `typescript` compiler API (the 5.9.x line pinned by this repository;
TypeScript 7's different API is rejected). The package must be resolvable from
the target project or the skill checkout. Running `npm install` in the
`dsh-skills` clone installs the pinned version.

The tool is split into `scripts/agents-index.mjs` for the CLI and file writes,
`scripts/agents-index/parse.mjs` for AST extraction, and
`scripts/agents-index/markdown.mjs` for tables, escaping and managed blocks.

The script indexes `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and
`.cjs` files. It skips `.d.*`, minified files and directories named
`node_modules`, `.git`, `dist`, `build`, `coverage` and `vendor`. Other
languages keep the manual table format below.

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
name as its heading. If a folder has no indexable functions, the managed block
is removed and the rest of the file survives; the script never deletes
`AGENTS.md`.

### Descriptions

- Prefer the first sentence of the JSDoc or leading comment directly above the
  declaration. For a function assigned to a variable, read the comment above
  the variable declaration. Directive comments such as `eslint-*`, `@ts-*`,
  `c8`, `istanbul`, `v8`, `prettier-ignore`, `TODO` and `FIXME` are ignored.
- Otherwise keep the description already in the `AGENTS.md` table for that
  file and function.
- Otherwise write `TODO: describe this function.` and exit with code 1.
  Add a leading summary comment or edit the description in `AGENTS.md` and run
  the script again; the edited description is preserved on the next run.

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
  expressions, arrow functions assigned to a variable, class methods, the
  constructor as `Class.constructor`, and accessors as `Class.get name` and
  `Class.set name`.
- Nested functions and methods use a qualified path: `outer.inner`,
  `Class.method.inner`. Internal functions are included, not only exports.
- Anonymous callbacks, inline lambdas, overload signatures without a body,
  `declare` and abstract members, and object literal methods are excluded.
- `Lines` is the 1-based inclusive range in the final file, start to end.
  Leading comments are excluded. A function assigned to a variable starts at
  the declaration statement.
- `Parameters` copies the parameter list with types when the language has
  them, and says `none` when the function takes no parameters.
- `Description` is one sentence about what the function does.
- A file with no functions is left out; types-only or constants-only files
  can be mentioned in one line above the tables if that helps navigation.

## Maintenance

Run the script with `--write` in the same change that adds, removes, renames,
or re-signatures a function, or that moves its line range. Run `--check` before
closing the task; line numbers shift whenever code above them changes. A stale
index is a defect and gets fixed the next time the folder is touched.

The DSH loader reads every `AGENTS.md` above the working directory into
context automatically. Keep the file to the index and short notes. Put
project-wide instructions in the root `AGENTS.md` and link to the folder
indexes from there rather than repeating the tables.
