# TypeScript and JavaScript standards

Apply these rules in every TypeScript or JavaScript file. The house rules
for file length, `config.json`, folder indexes and non-compliant code are in
`SKILL.md`.

## Naming

Variables, constants and parameters name the value they hold.

```typescript
// Good: the name carries the meaning
const marketSearchQuery = 'election'
const isUserAuthenticated = true
const totalRevenue = 1000

// Bad: the name forces the reader to look at the value
const q = 'election'
const flag = true
const x = 1000
```

Functions are verbs or verb phrases. Boolean functions read as predicates.

```typescript
// Good
async function fetchMarketData(marketId: string) { }
function calculateSimilarity(a: number[], b: number[]) { }
function isValidEmail(email: string): boolean { }

// Bad
async function market(id: string) { }
function similarity(a, b) { }
function email(e) { }
```

## Immutability

Treat data as immutable by default. Create new values with spread syntax
or a copy method instead of mutating an existing binding.

```typescript
// Good
const updatedUser = {
  ...user,
  name: 'New Name'
}

const updatedItems = [...items, newItem]
const sortedMarkets = [...markets].sort((a, b) => b.volume - a.volume)

// Bad
user.name = 'New Name'
items.push(newItem)
markets.sort((a, b) => b.volume - a.volume)
```

Mutation at a boundary you own on purpose, such as a large buffer, needs a
comment that says why.

## Error handling

Check failures at the boundary. Keep the original error as the cause so a
caller can see what failed.

```typescript
// Good
async function fetchData(url: string): Promise<unknown> {
  try {
    const response = await fetch(url)

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }

    return await response.json()
  } catch (error) {
    console.error('Fetch failed:', error)
    throw new Error('Failed to fetch data', { cause: error })
  }
}

// Bad
async function fetchData(url: string) {
  const response = await fetch(url)
  return response.json()
}
```

A catch block does not hide the failure. Log it, rethrow it, or return a
typed error result. A silent catch is a defect.

## Async and await

Run independent asynchronous work in parallel.

```typescript
// Good
const [users, markets, stats] = await Promise.all([
  fetchUsers(),
  fetchMarkets(),
  fetchStats()
])

// Bad: three independent requests in a row
const users = await fetchUsers()
const markets = await fetchMarkets()
const stats = await fetchStats()
```

Use `await` inside `try`, not a floating promise. When a call needs a
timeout or cancellation, pass an `AbortSignal` instead of racing a timer.

## Type safety

Model the real shape of the data and keep unions narrow. `any` turns off
the checker for everything it reaches.

```typescript
// Good
interface Market {
  id: string
  name: string
  status: 'active' | 'resolved' | 'closed'
  createdAt: Date
}

function getMarket(id: string): Promise<Market> {
  // Implementation
}

// Bad: any removes every guarantee
function getMarket(id: any): Promise<any> {
  // Implementation
}
```

When input crosses a boundary and the type is not known yet, accept
`unknown`, narrow it with checks or a schema, and only then use the typed
value. In a JavaScript file, document the expected shape with JSDoc types
when the project has no TypeScript build.

## Comments and JSDoc

Comments explain why, not what. The code already says what.

```typescript
// Good: explains a non-obvious decision
// Use exponential backoff to avoid overwhelming the API during outages
const delay = Math.min(1000 * Math.pow(2, retryCount), 30000)

// Bad: repeats the code
// Increment counter by 1
count++
```

Document every exported function, type and constant that another module
calls.

```typescript
/**
 * Searches markets using semantic similarity.
 *
 * @param query - Natural language search query
 * @param limit - Maximum number of results (default: 10)
 * @returns Array of markets sorted by similarity score
 * @throws {Error} If the search service fails
 *
 * @example
 * ```typescript
 * const results = await searchMarkets('election', 5)
 * console.log(results[0].name)
 * ```
 */
export async function searchMarkets(
  query: string,
  limit: number = 10
): Promise<Market[]> {
  // Implementation
}
```

### Porting JSDoc-annotated JavaScript

When a module being ported to TypeScript already carries JSDoc types,
convert the mechanical subset first instead of retyping it by hand:

```sh
node <skill-directory>/scripts/jsdoc-to-ts.mjs [--dry-run|--check] [--object-type <Name>] <file|directory>...
```

The converter inserts annotations at AST positions on function
declarations, methods and arrow-function constants. It converts
primitives, `Array<T>` and `T[]`, literal unions, and optional
parameters (`[name]` and `[name=default]`). Everything else stays
byte-identical, no file is renamed, and every unconvertible function
is reported on stderr as `file:line: name: reason` and left untouched.
`--dry-run` prints the punch list and the files it would change
without writing; `--check` additionally exits 1 while rewrites are
pending or punch-list items remain.

JSDoc `Object` and `object` become `Record<string, unknown>`. When the
project has one domain interface that those annotations stand for,
pass it once with `--object-type Session` (a qualified name such as
`Types.Session` also works). Use that only when a single shape
dominates; otherwise leave the `Record` mapping and fix the shape by
hand.

Then fix the punch-list remainder against the project's own type
modules: replace complex object shapes and untyped context objects
with the interfaces they describe, type function parameters with real
signatures, and fill in the missing JSDoc types. Rerun with `--check`
until it exits 0, then rename the files and work through the remaining
compiler errors.
