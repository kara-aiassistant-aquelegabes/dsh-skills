# React standards

These rules apply to React code in TypeScript projects. The house rules in
`SKILL.md` still win: a component file above 400 lines is split by
responsibility, and a folder with two or more source files gets an
`AGENTS.md` index.

## Component structure

Type the props and give every optional prop a default when one makes sense.

```typescript
// Good
interface ButtonProps {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
  variant?: 'primary' | 'secondary'
}

export function Button({
  children,
  onClick,
  disabled = false,
  variant = 'primary'
}: ButtonProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`btn btn-${variant}`}
    >
      {children}
    </button>
  )
}

// Bad: untyped props and no defaults
export function Button(props) {
  return <button onClick={props.onClick}>{props.children}</button>
}
```

Keep a component focused on one job. Extract a hook for the data and
behavior, and a child component for a repeated or complex section, before
the file grows past the 400-line ceiling.

## Custom hooks

A hook name starts with `use`, and the hook owns one concern.

```typescript
export function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value)

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value)
    }, delay)

    return () => clearTimeout(handler)
  }, [value, delay])

  return debouncedValue
}

// Usage
const debouncedQuery = useDebounce(searchQuery, 500)
```

Every effect returns a cleanup when it subscribes, starts a timer or opens
a connection. Keep the dependency list honest; do not disable the lint rule
to hide a missing dependency.

## State management

Use a functional update when the next state depends on the previous state,
and keep state as local as the data allows.

```typescript
// Good
const [count, setCount] = useState(0)
setCount(prev => prev + 1)

// Bad: the value can be stale in async scenarios
setCount(count + 1)
```

Derive values that can be computed from props or state during render
instead of storing a second copy in state. Lift state to the nearest common
parent only when two branches need it.

## Conditional rendering

Prefer early returns or short `&&` expressions over a chain of ternaries.

```typescript
// Good
if (isLoading) return <Spinner />
if (error) return <ErrorMessage error={error} />
return <DataDisplay data={data} />

// Bad: nested ternary chain
return isLoading ? <Spinner /> : error ? <ErrorMessage error={error} /> : data ? <DataDisplay data={data} /> : null
```

## Memoization and lazy loading

Memoize an expensive computation or a callback whose identity matters to a
memoized child. Do not wrap every value in `useMemo` or every function in
`useCallback`.

```typescript
// Good: sort copies the array before sorting
const sortedMarkets = useMemo(() => {
  return [...markets].sort((a, b) => b.volume - a.volume)
}, [markets])

const handleSearch = useCallback((query: string) => {
  setSearchQuery(query)
}, [])
```

Load a heavy component only when it renders.

```typescript
import { lazy, Suspense } from 'react'

const HeavyChart = lazy(() => import('./HeavyChart'))

export function Dashboard() {
  return (
    <Suspense fallback={<Spinner />}>
      <HeavyChart />
    </Suspense>
  )
}
```
