# Testing and review

## Test structure

Each test arranges the input, acts on the code under test, and asserts one
observable result. Keep the three parts visible.

```typescript
test('calculates similarity correctly', () => {
  // Arrange
  const vector1 = [1, 0, 0]
  const vector2 = [0, 1, 0]

  // Act
  const similarity = calculateCosineSimilarity(vector1, vector2)

  // Assert
  expect(similarity).toBe(0)
})
```

The test name states the behavior and the condition. A reader should know
what broke without opening the test.

```typescript
// Good
test('returns empty array when no markets match query', () => { })
test('throws error when OpenAI API key is missing', () => { })
test('falls back to substring search when Redis unavailable', () => { })

// Bad
test('works', () => { })
test('test search', () => { })
```

Test behavior through the public interface. A test that reaches into
private state locks down the implementation and breaks on a harmless
refactor.

Python tests use pytest. Name files `test_*.py`, keep the same arrange,
act, assert structure, use `pytest.raises` with the specific exception, and
share fixtures through `conftest.py`. Python test modules, fixtures modules
and harnesses follow the same 400-line ceiling and folder index rules as the
source; see [python.md](python.md).

## Test suite layout

Hand-written test code counts toward the 400-line ceiling and the test folder
index. Split a growing suite instead of letting one test file cross the
ceiling:

- `harness.ts` holds the setup, factories and shared helpers used by every
  case. It follows the same ceiling and its helpers move to their own modules
  when it approaches 400 lines.
- Shared types live next to the harness, for example in `harness.types.ts` or
  a `types.ts` module imported by the scenario files.
- Scenario modules group related cases, one export per case group, in files
  under 400 lines. Name them for the scenario, such as `selftest-tool-fit.ts`
  or `client-cases.ts`.
- A thin `*.test.ts` entry imports the scenario modules and registers the
  tests. It stays small and contains no scenarios of its own.
- Fixture data lives in JSON or JSONL files next to the suite. Fixture data is
  exempt from the ceiling; test code is not.

```text
test/
  harness.ts             # Setup, factories and shared helpers
  harness.types.ts       # Shared scenario types
  client-cases.ts        # Client scenarios, one export per case group
  fixture-data.jsonl     # Fixture data, exempt from the ceiling
  client.test.ts         # Thin entry that registers the scenarios
```

For a DSH plugin browser client, `dsh-plugin-standards` ships
`assets/client-test-harness.ts` as a starting point; copy it into the plugin's
`test/` folder and apply the same split once it approaches the ceiling.

Every named helper in the harness, a scenario module or a returned factory
function needs a leading summary comment, because the folder `AGENTS.md` index
records a description for each row. A test folder with two or more source
files or a file above 200 lines gets that index under the same threshold as
any other source folder.

## Hermetic executable fixtures

A test that executes a program must carry its own executable. The development
container and the CI runner do not ship the same runtimes, binaries or PATH
entries, so a test that works on one machine can still fail on the other.

Use one of these fixtures when a test runs a program:

- `process.execPath`, the Node binary already running the test, with an inline
  script or a script file the test writes.
- A temporary executable created by the test and given mode `0o755` with
  `chmod`, for example through `chmod(executable, 0o755)`.
- An explicit stub that returns the recorded behavior the test asserts.

Never point a test that executes a program at a runtime or binary assumed to
exist in the development container or the CI runner. That includes `python3`,
`bash`, `sh`, `gh`, `psql` and `ssh`.

A test that only exercises path resolution may use arbitrary literal paths and
temporary files or symlinks. Such a test must not claim that a candidate is
installable because it exists on the author's host. Assert what the fixture
sets up: the literal path strings it passes in, the symlinks it creates, and
the real paths those symlinks resolve to.

When a real host binary is genuinely part of the contract, skip that case with
an explicit reason when the binary is absent, or keep the check in a manual
checklist. The automated suite must not depend on it.

### Worked example

Build the executable inside the test. `process.execPath` covers an inline Node
script, and a script file with mode `0o755` covers a command the test invokes
by path:

```typescript
import { execFile } from 'node:child_process'
import { chmod, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

test('runs an inline Node script through process.execPath', async () => {
  const inline = 'console.log("fixture-ok")'
  const { stdout } = await run(process.execPath, ['-e', inline])

  expect(stdout.trim()).toBe('fixture-ok')
})

test('runs a temporary executable created by the test', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'fixture-'))
  const executable = path.join(directory, 'fake-tool')
  const body = `#!${process.execPath}\nconsole.log('fixture-ok')\n`
  await writeFile(executable, body)
  await chmod(executable, 0o755)

  const { stdout } = await run(executable, [])

  expect(stdout.trim()).toBe('fixture-ok')
})
```

### Why a host runtime breaks in CI

An integration test in `dsh-vault-secrets` enabled the allowlist's `python3`
entry and ran a Python one-liner through `secret_exec`. It passed locally
because this container has `/root/.local/python/bin/python3`. In the GitHub
Actions Node 24 job that path does not exist. The only remaining candidate was
`/usr/bin/python3`, a symlink to `/usr/bin/python3.14`. The allowlist requires
a candidate's `realpath` to equal the configured path, so it rejected the
candidate. The meaningful part of the CI error:

```text
"python3" is not usable: /usr/bin/python3: resolves to /usr/bin/python3.14, not to the configured /usr/bin/python3; use the real path.
```

The local run was green because an earlier candidate satisfied the lookup
before the symlink candidate was reached. The CI run was red because the
first candidates were missing and the configured path did not equal its own
realpath. The test measured the host, so it was green on the author's machine
and red on the runner.

The fix removed the Python step and ran a Node script through
`process.execPath`. A temporary executable created by the test works the same
way. In both cases the executable exists on every supported host and its
behavior comes from the test fixture, so the result does not depend on PATH,
on installed runtimes or on how `/usr/bin/python3` is linked.

### Path resolution against execution

A path-resolution unit test never runs a candidate. It feeds literal path
strings and temporary symlinks to the resolver and asserts the returned path
or error. Arbitrary literals such as `/opt/tools/python3` are fine there,
because no file has to exist for the resolver to map it.

A test that actually executes a binary crosses into process spawning. From
that point it must use a hermetic executable. A path that exists on the
author's host proves nothing about the runner, and a passing local test says
nothing about the CI job.

## Code smells

### Long functions

A function over 50 lines is a split candidate. Split it into steps that each
have a name.

```typescript
// Bad: one function does validation, transformation and persistence
function processMarketData() {
  // 100 lines of code
}

// Good
function processMarketData() {
  const validated = validateData()
  const transformed = transformData(validated)
  return saveData(transformed)
}
```

### Deep nesting

More than three levels of conditional nesting hides the normal path. Use
early returns.

```typescript
// Bad: five levels
if (user) {
  if (user.isAdmin) {
    if (market) {
      if (market.isActive) {
        if (hasPermission) {
          // Do something
        }
      }
    }
  }
}

// Good
if (!user) return
if (!user.isAdmin) return
if (!market) return
if (!market.isActive) return
if (!hasPermission) return
```

### Magic numbers

An unexplained number moves to a named constant. If the value is tunable or
changes by environment, it belongs in `config.json` under the rule in
`SKILL.md`.

```typescript
// Bad
if (retryCount > 3) { }
setTimeout(callback, 500)

// Good
const MAX_RETRIES = 3
const DEBOUNCE_DELAY_MS = 500

if (retryCount > MAX_RETRIES) { }
setTimeout(callback, DEBOUNCE_DELAY_MS)
```

## Review checklist

Check the code you are reviewing against these items:

- Names describe what the value holds or the function does.
- Functions have one job, stay under 50 lines where practical, and nest no
  more than three levels.
- Objects and arrays are updated without mutating the old value.
- Errors are caught at the boundary, preserve the cause, and are not
  swallowed.
- Independent async work runs in parallel.
- TypeScript has no `any`; boundary inputs are typed as `unknown` and
  narrowed.
- No hand-written source or test file is above 400 lines, including harnesses,
  helpers and scenario modules; a file near the ceiling already needs a split.
- Python files follow PEP 8, public APIs carry type annotations without
  `typing.Any`, public modules, classes and functions have docstrings, and
  pytest tests name the behavior and condition.
- No file has five or more tunable constants, an environment-dependent
  value, or a duplicated setting that should be in `config.json`.
- A folder with two or more source files or a file above 200 lines, including
  a test folder, has an `AGENTS.md` index whose line numbers match the files.
- Every named test helper, including nested functions, returned function
  expressions and object-literal stubs, has a leading summary comment and an
  indexed row.
- Public functions, types and constants have JSDoc that says why and how to
  call them.
- Tests describe behavior with descriptive names.
- Tests that execute programs use hermetic executables (for example
  `process.execPath` or a temporary executable created by the test), never a
  host runtime or binary assumed to exist.
- Comments explain why, not what.

When the review is part of an active edit task, port the violations in the
files the task touches in the same change. In a read-only review, ask with
`ask_user_question` whether to port them, as described in `SKILL.md`.
