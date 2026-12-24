# KAN-9: Hotel details endpoint

## Goal

`GET /hotels/:id` returns one hotel with all its public fields plus `distanceKm` from the
City X centre. The web details page (task 10) will call it. Neither this endpoint nor
`GET /hotels/search` exposes a hotel's phone number: the UI does not need it, and calls only
ever go through `placeCall` in `apps/api/src/lib/call-gateway.ts`, which takes a hotel id.

Builds on KAN-5 (`hotels` table, seed, `findHotelById`), KAN-6 (`distanceKm` in
`lib/rank.ts`) and KAN-8 (hotels router, service layering). This is task 5 in
`docs/tasks.md`.

## Scope

### 1. Public response schemas `apps/api/src/routes/public-hotel.ts`

One allowlist schema decides what leaves the API about a hotel. It is built from
`HotelSchema` without `phone`. zod objects strip unknown keys by default, so parsing a full
`Hotel` drops `phone`, and any field added to `Hotel` later stays hidden until someone adds
it here on purpose.

```ts
import { HotelSchema } from '@hotel-agent/mcp-hotel';
import { z } from 'zod';

/** A hotel as the API returns it: every Hotel field except phone, plus distance. */
export const PublicHotelSchema = HotelSchema.omit({ phone: true }).extend({
  /** Great-circle distance from the City X centre, km, not rounded. */
  distanceKm: z.number().nonnegative(),
});
export type PublicHotel = z.infer<typeof PublicHotelSchema>;

/** A search result: a public hotel plus its ranking score (0–1). */
export const PublicRankedHotelSchema = PublicHotelSchema.extend({
  score: z.number().min(0).max(1),
});
export type PublicRankedHotel = z.infer<typeof PublicRankedHotelSchema>;
```

- It lives in `routes/` because it is the HTTP response contract. Services and the db layer
  keep using the full `Hotel` (the call gateway looks hotels up by id internally).
- Responses are built with `.parse()` and not with a type cast, so the phone is removed at
  runtime and not only hidden from the type checker.

### 2. Service `apps/api/src/services/hotel-details.ts`

Same pattern as KAN-8: the use case owns its interfaces and knows nothing about MySQL or
HTTP.

```ts
/** Looks up one hotel by id. */
export interface HotelLookup {
  findHotelById(id: string): Promise<Hotel | null>;
}
export type HotelWithDistance = Hotel & { distanceKm: number };
export type GetHotelDetails = (id: string) => Promise<HotelWithDistance | null>;

export function createHotelDetails(deps: { lookup: HotelLookup; centre: Point }): GetHotelDetails;
```

It returns `null` when the lookup does, and otherwise `{ ...hotel, distanceKm:
distanceKm(hotel, centre) }`, using `distanceKm` from `lib/rank.ts` unchanged. The service
keeps `phone`. Removing it is the route's job, at the HTTP boundary.

### 3. Data access

No change. `findHotelById(pool, id)` in `apps/api/src/db/hotels.ts` already runs the
parameterised `SELECT * FROM hotels WHERE id = ?` and maps the row through `rowToHotel`.

### 4. Routes `apps/api/src/routes/hotels.ts`

`createHotelsRouter` takes both services:

```ts
export interface HotelsRouterDeps {
  searchHotels: SearchHotels;
  getHotelDetails: GetHotelDetails;
}
export function createHotelsRouter(deps: HotelsRouterDeps): Router;
```

**`GET /hotels/:id`**

1. `z.uuid().safeParse(req.params.id)`. A non-UUID cannot match a hotel, so the query is
   skipped and the response is a 404. This matches `GET /bookings/:id`, so a malformed id
   and a missing id look the same.
2. `getHotelDetails(id)` → `null` → **404** `{ "error": "Hotel not found" }` (same wording as
   `POST /bookings` for an unknown hotel).
3. Otherwise **200** with `PublicHotelSchema.parse(hotel)`, a flat object:
   `{ id, name, city, pricePerNight, rating, maxGuests, totalRooms, latitude, longitude,
distanceKm }`.

**`GET /hotels/search`** (changed output only)

Results are mapped through `PublicRankedHotelSchema.parse` before sending. The page fields
(`page`, `pageSize`, `total`, `totalPages`) and the order are unchanged. The query schema,
ranking and paging are unchanged.

**Route order:** `/search` is registered before `/:id`. Otherwise Express would treat
`search` as an id. A test checks this (search still returns 200 with a page).

### 5. Wiring `apps/api/src/app.ts`

```ts
const getHotelDetails = createHotelDetails({
  lookup: { findHotelById: (id) => findHotelById(pool, id) },
  centre: CITY_X.centre,
});
app.use('/hotels', createHotelsRouter({ searchHotels, getHotelDetails }));
```

`createApp({ pool })` keeps its signature.

### 6. Docs

- `docs/tasks.md`: task 5 gets Jira key `KAN-9`. Status becomes Done when merged.
- `docs/decisions.md`: the API never returns hotel phone numbers. There is an allowlist
  public schema, phone is stripped at the HTTP boundary with `.parse()`, and the internal
  `Hotel` keeps `phone` for the gateway.
- `docs/architecture.md`: add `GET /hotels/:id` to the route list and note the public
  hotel schema.

## Out of scope

UI, availability, reviews, images, rounding `distanceKm` for display, caching, a phone
field for any client.

## Acceptance criteria

**Unit tests (no database)**

- `apps/api/src/routes/public-hotel.test.ts`: parsing a seed hotel plus `distanceKm`
  through `PublicHotelSchema` gives an object without `phone` and with every other field.
  The same holds for `PublicRankedHotelSchema` with `score`.
- `apps/api/src/services/hotel-details.test.ts`: with a fake lookup, a found hotel comes
  back with `distanceKm` equal to `distanceKm(hotel, centre)`. A `null` lookup gives `null`.
  The id is passed through unchanged.

**Integration tests**: supertest against `createApp({ pool })` on **`hotel_agent_test`
only**, skipped without `DATABASE_URL_TEST`, with migrations and seed in `beforeAll` (same
setup as the existing hotels tests). Expected values come from `buildSeedHotels()` and
`distanceKm(..., CITY_X.centre)`, not from hard-coded numbers.

1. Existing id (a seed hotel) → 200. The body equals the seed hotel without `phone`, plus
   `distanceKm` close to (`toBeCloseTo`, 6 digits) the expected distance.
2. No phone field anywhere:
   - details: the body has no `phone` key, and its keys are exactly the 10 public fields;
   - search: with `pageSize=50`, no result has a `phone` key.
3. Unknown id → 404 `{ error: "Hotel not found" }`. Covered with a random valid UUID and with
   a non-UUID (`not-a-uuid`).
4. Existing search tests still pass. One existing test, "includes each hotel with its
   phone, score and distance", asserts that results contain `phone`. It changes to expect
   the expected ranked hotel without `phone`. That is the point of this ticket, not a
   regression. `GET /hotels/search` still returns 200 now that `/:id` exists.
5. `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check` pass.

## Resolved

- **Phone:** never in an API response (owner's decision). It stays in the DB and in the
  internal `Hotel` type.
- **Allowlist, not delete:** `omit` + zod's default key stripping, so new internal fields
  are private by default.
- **Malformed id:** 404, not 400, consistent with `GET /bookings/:id`.
- **`distanceKm`:** not rounded, same as search results.
- **Who writes the code:** Claude implements this task (owner's choice), with the
  recommendations above.
