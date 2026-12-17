# API design standards

## REST conventions

Use the HTTP method for the operation and the noun for the resource.

```text
GET    /api/markets              # List all markets
GET    /api/markets/:id          # Get one market
POST   /api/markets              # Create a market
PUT    /api/markets/:id          # Replace a market
PATCH  /api/markets/:id          # Update part of a market
DELETE /api/markets/:id          # Delete a market

GET /api/markets?status=active&limit=10&offset=0
```

Keep the response shape consistent across routes.

```typescript
interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
  meta?: {
    total: number
    page: number
    limit: number
  }
}
```

Return the right status code with the body:

```typescript
// Success
return Response.json({
  success: true,
  data: markets,
  meta: { total: 100, page: 1, limit: 10 }
})

// Error
return Response.json({
  success: false,
  error: 'Invalid request'
}, { status: 400 })
```

## Input validation

Validate every request body at the route boundary with a schema. Do not
trust the type of `await request.json()`.

```typescript
import { z } from 'zod'

const CreateMarketSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().min(1).max(2000),
  endDate: z.string().datetime(),
  categories: z.array(z.string()).min(1)
})

export async function POST(request: Request): Promise<Response> {
  const body: unknown = await request.json()
  const parsed = CreateMarketSchema.safeParse(body)

  if (!parsed.success) {
    return Response.json({
      success: false,
      error: 'Validation failed',
      details: parsed.error.issues
    }, { status: 400 })
  }

  // parsed.data is typed and validated
  return createMarket(parsed.data)
}
```

The schema lives next to the route or in a shared schema module. Share the
inferred type with callers instead of writing the interface a second time.

## Database queries

Select only the columns the response uses. A `select('*')` drags large
payloads through the network and couples every caller to the table layout.

```typescript
// Good
const { data } = await supabase
  .from('markets')
  .select('id, name, status')
  .limit(10)

// Bad
const { data } = await supabase
  .from('markets')
  .select('*')
```

Paginate list endpoints and keep the limit bounded. A list endpoint with no
limit is a defect, not a performance detail. Return the fields the caller
needs in `meta`, and avoid leaking internal database ids or error text to
clients.
