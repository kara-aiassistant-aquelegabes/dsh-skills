# Per-folder AGENTS.md index

An `AGENTS.md` in a folder is a function index plus any short note an agent
needs to navigate that folder without reading every file.

## When to create one

Create the index when the folder contains two or more source files or any
source file above 200 lines. Create it earlier when finding a function
would otherwise mean reading a whole file.

Source files include TypeScript, JavaScript, and any other language where
named functions can be located by line. Skip folders that hold only data,
configuration, or generated output.

## Format

One `## Index` section and one table per source file. List functions in
file order.

```markdown
# src/auth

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
```

Rules for the table:

- One row per named function: function declarations, named function
  expressions, named arrow functions, and class methods written as
  `Class.method`.
- Internal functions are included, not only exports.
- Anonymous callbacks and inline lambdas are excluded.
- `Lines` is the 1-based inclusive range in the final file, start to end.
- `Parameters` copies the parameter list with types when the language has
  them, and says `none` when the function takes no parameters.
- `Description` is one sentence about what the function does.
- A file with no functions is left out; types-only or constants-only files
  can be mentioned in one line above the tables if that helps navigation.

## Maintenance

Update the index in the same change that adds, removes, renames, or
re-signatures a function, or that moves its line range. Verify the ranges
against the final file after the edit; line numbers shift whenever code
above them changes. A stale index is a defect and gets fixed the next time
the folder is touched.

The DSH loader reads every `AGENTS.md` above the working directory into
context automatically. Keep the file to the index and short notes. Put
project-wide instructions in the root `AGENTS.md` and link to the folder
indexes from there rather than repeating the tables.
