# KAN-8: Hotel search endpoint

## Goal

`GET /hotels/search` returns the hotels in a city that fit the party size and budget, ranked
best deal first by `rankHotels`, one page at a time. The web search page (task 9) and later
the agent will call it. No availability check yet: dates are validated but not used to
filter.

Builds on KAN-5 (`hotels` table, seed hotels, `CITY_X`), KAN-6 (`rankHotels`) and KAN-10
(`createApp({ pool })`, error format). This is task 4 in `docs/tasks.md`.

## Scope

### 1. Query schema `apps/api/src/routes/hotels.ts`

Query params arrive as strings, so the schema parses strings into typed values. It lives
with the route because it is HTTP-specific (strings, defaults); the agent's search tool can
define its own typed input later.

| Param      | Rule                                                             | Default |
| ---------- | ---------------------------------------------------------------- | ------- |
| `city`     | required string, trimmed, 1–100 chars (column is `VARCHAR(100)`) | —       |
| `checkIn`  | required, `z.iso.date()` (real calendar date, `YYYY-MM-DD`)      | —       |
| `checkOut` | required, `z.iso.date()`, must be after `checkIn`                | —       |
| `guests`   | required integer ≥ 1                                             | —       |
| `maxPrice` | optional integer ≥ 1, pennies                                    | none    |
| `page`     | optional integer ≥ 1                                             | 1       |
| `pageSize` | optional integer 1–50                                            | 10      |

```ts
// Digits only, then Number: rejects "", " ", "1.5", "1e3", "-1", "0x10".
// (z.coerce.number() would turn "" and " " into 0.)
const intParam = z.string().regex(/^\d+$/, 'must be a whole number').transform(Number);

export const HotelSearchQuerySchema = z
  .object({
    city: z.string().trim().min(1).max(100),
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
    guests: intParam.pipe(z.number().int().min(1)),
    maxPrice: intParam.pipe(z.number().int().min(1)).optional(),
    page: intParam.pipe(z.number().int().min(1)).default(1),
    pageSize: intParam.pipe(z.number().int().min(1).max(50)).default(10),
  })
  .refine((q) => q.checkOut > q.checkIn, {
    path: ['checkOut'],
    message: 'checkOut must be after checkIn',
  });
```

- Unknown query params are **ignored** (not strict like the bookings body): browsers and
  tools add things like cache-busters, and a GET has no side effects to protect.
- A repeated param (`?city=a&city=b`) arrives as an array and fails `z.string()` → 400.
- `page`/`pageSize` defaults use zod 4's `.default()` on the output type, so a missing
  param becomes `1`/`10` without going through the regex.

### 2. Layers (SOLID)

Three layers, each with one reason to change. The search logic depends on small interfaces
it owns, not on MySQL or Express, so it is unit-tested with fakes.

```
routes/hotels.ts         HTTP: parse query (zod), call the service, map to 200/400
  └─ depends on SearchHotels (a function type)
services/hotel-search.ts Use case: find → rank → paginate. No SQL, no HTTP.
  └─ depends on HotelFinder (interface) and Ranker (function type)
db/hotels.ts             MySQL: findHotels(pool, filter) implements the finder
lib/rank.ts              rankHotels (unchanged), adapted to Ranker in app.ts
lib/paginate.ts          paginate(items, page, pageSize): generic, pure
app.ts                   Composition root: wires pool + CITY_X.centre into the service
```

- **S**ingle responsibility: parsing, the use case, SQL, ranking and paging are separate
  modules.
- **O**pen/closed: a new ranking strategy or data source is a new implementation passed in
  `app.ts`; the service and route do not change.
- **L**iskov: any `HotelFinder` (MySQL, in-memory fake) works as long as it returns hotels
  matching the filter, unordered.
- **I**nterface segregation: the service sees one method (`findHotels`), not the pool or a
  whole repository.
- **D**ependency inversion: `services/hotel-search.ts` defines `HotelFilter`, `HotelFinder`
  and `Ranker`; `db/hotels.ts` imports the `HotelFilter` type from it, not the other way.

### 3. Service `apps/api/src/services/hotel-search.ts`

```ts
export interface HotelFilter {
  city: string;
  guests: number;
  maxPrice?: number;
}
export interface HotelFinder {
  findHotels(filter: HotelFilter): Promise<Hotel[]>;
}
export type Ranker = (hotels: readonly Hotel[]) => RankedHotel[];
export type SearchHotelsInput = HotelFilter & { page: number; pageSize: number };
export type HotelSearchResult = Page<RankedHotel>; // from lib/paginate.ts
export type SearchHotels = (input: SearchHotelsInput) => Promise<HotelSearchResult>;

export function createHotelSearch(deps: { finder: HotelFinder; rank: Ranker }): SearchHotels;
```

`lib/paginate.ts`:

```ts
export interface Page<T> {
  results: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export function paginate<T>(items: readonly T[], page: number, pageSize: number): Page<T>;
```

`total = items.length`, `totalPages = Math.ceil(total / pageSize)`,
`results = items.slice((page - 1) * pageSize, page * pageSize)`.

### 4. Data access `apps/api/src/db/hotels.ts`

```ts
/** Hotels matching the filter, unordered. City match is case-insensitive. */
export async function findHotels(pool: Pool, filter: HotelFilter): Promise<Hotel[]>;
```

- Parameterised SQL, built from fixed fragments only:
  `SELECT * FROM hotels WHERE city = ? AND max_guests >= ?` plus
  `AND price_per_night <= ?` when `maxPrice` is given.
- Case-insensitive because the table collation is `utf8mb4_0900_ai_ci` (case- and
  accent-insensitive), so `city = ?` already matches `city x` and `CITY X`. No `LOWER()`,
  which would stop MySQL using an index on `city` if one is added later.
- Every row goes through `rowToHotel` (DECIMAL strings → numbers, zod-validated).
- No `LIMIT`/`OFFSET` in SQL: ranking needs the whole filtered set (min-max normalisation
  depends on every hotel in it), so paging happens after ranking. Fine at 30 hotels; see
  Resolved for when this would change.

### 5. Route `GET /hotels/search` and wiring

`createHotelsRouter(searchHotels: SearchHotels)` in `apps/api/src/routes/hotels.ts`,
mounted at `/hotels`. The router never sees the pool.

1. `HotelSearchQuerySchema.safeParse(req.query)`; failure → **400** `{ error }` using the
   first zod issue (same format as bookings).
2. `searchHotels({ city, guests, maxPrice, page, pageSize })` → **200** with the result
   `{ results, page, pageSize, total, totalPages }`. Results include `phone` (fake,
   drama-range numbers; display only, calls still go only through `placeCall`).

`createApp({ pool })` keeps its signature and builds the service:

```ts
const searchHotels = createHotelSearch({
  finder: { findHotels: (filter) => findHotels(pool, filter) },
  rank: (hotels) => rankHotels(hotels, CITY_X.centre),
});
app.use('/hotels', createHotelsRouter(searchHotels));
```

Edge cases:

- Unknown city or nothing matches → 200, `results: []`, `total: 0`, `totalPages: 0`.
- `page` past the last page → 200 with `results: []` and the real `total`/`totalPages`
  (not a 400 or 404: the client can see where the pages end).
- Scores are relative to the filtered set, so the same hotel can score differently under
  different filters. This is how `rankHotels` is defined and is intended.

### 6. Shared error helper

`describeIssue` moves from `routes/bookings.ts` to `apps/api/src/lib/describe-issue.ts` so
both routers use it. No behaviour change; bookings tests prove it.

### 7. Docs

- `docs/tasks.md`: task 4 gets Jira key `KAN-8`; status Done when merged.
- `docs/decisions.md`: layered search (route → service → finder) with dependency
  inversion; rank-then-paginate in memory; ignore unknown query params; case-insensitive
  city via collation.
- `docs/architecture.md`: mention the search route and the `services/` layer.

## Out of scope

Availability and room counts (dates are validated only), a hotel details endpoint, UI,
sorting options, past-date rules, caching.

## Acceptance criteria

**Unit tests (no database)**

- `apps/api/src/routes/hotels.test.ts`: `HotelSearchQuerySchema` applies defaults; rejects
  `"1.5"`, `""`, `"-1"` for `guests` and `2027-02-30` for `checkIn`.
- `apps/api/src/lib/paginate.test.ts`: first, middle, partial last and past-the-end pages;
  empty list gives `totalPages: 0`.
- `apps/api/src/services/hotel-search.test.ts`: with a fake finder and fake ranker, the
  filter is passed through unchanged, the finder's hotels go to the ranker, and the ranked
  list is paginated.

**Integration tests** in `apps/api/src/routes/hotels.test.ts`, supertest against
`createApp({ pool })` on **`hotel_agent_test` only**, skipped without `DATABASE_URL_TEST`
like `bookings.test.ts`. `beforeAll` runs migrations and seeds. Expected lists are computed
in the test as `rankHotels(buildSeedHotels().filter(...), CITY_X.centre)`, so tests check
real ids and order, not just shapes. Base query: `city=City X&checkIn=2027-01-10&
checkOut=2027-01-13&guests=1`.

1. Valid search → 200; `results` sorted by `score` descending; ids equal the first 10 of
   the expected ranked list.
2. `maxPrice` → every result has `pricePerNight <= maxPrice`; `total` equals the expected
   filtered count (and is less than 30, so the filter really removed hotels).
3. `guests=4` → every result has `maxGuests >= 4`; `total` matches the expected count.
4. `page=2&pageSize=5` → ids equal items 6–10 of the expected ranked list.
5. `total` and `totalPages` are correct for the default query (30, 3) and for a filtered
   query with a partial last page.
6. Unknown city → 200, `results: []`, `total: 0`, `totalPages: 0`. Also `city=city x`
   (lower case) returns the same as `City X`.
7. Each → 400 with a non-empty `error` string (one `it.each` case each): missing `city`;
   `checkIn=2027-13-01`; `checkOut` equal to `checkIn`; `checkOut` before `checkIn`;
   `pageSize=51`; `guests=0`; missing `guests`.
8. `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check` pass;
   existing bookings tests still pass after the `describeIssue` move.

## Resolved

- **Who writes the code:** Claude implements this task (owner's choice).
- **Phone in results:** kept; results are `RankedHotel[]` as-is.
- **Query schema location:** with the route (HTTP-specific parsing).
- **Architecture:** SOLID layering as in section 2 (owner's request).

- **Rank then paginate in memory:** required by the ticket; ranking needs the full filtered
  set. If the table grows to thousands of hotels, revisit (e.g. pre-filter harder or store a
  score).
