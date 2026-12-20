# KAN-6: Ranking function

## Goal

A pure function that orders hotels from best to worst deal, using rating, price and distance
from a centre point. Task 4 (`GET /hotels/search`) will use it to order results. No database,
no HTTP, no I/O.

Builds on KAN-4 (`Hotel` type) and KAN-5 (seed hotels, `CITY_X.centre`).

**Who writes what:** the project owner writes the implementation in `rank.ts` (learning
TypeScript). Claude writes this spec, the tests and a stub `rank.ts` whose functions throw
`"not implemented"`, then reviews the implementation.

## Scope

### 1. Module `apps/api/src/lib/rank.ts`

Exports:

```ts
import type { Hotel } from '@hotel-agent/mcp-hotel';

/** A position in decimal degrees. Same shape as CITY_X.centre and the Hotel fields. */
export interface Point {
  latitude: number;
  longitude: number;
}

export type RankedHotel = Hotel & { score: number; distanceKm: number };

export const RANK_WEIGHTS = { rating: 0.4, price: 0.35, distance: 0.25 } as const;

export function distanceKm(a: Point, b: Point): number;
export function rankHotels(hotels: readonly Hotel[], centre: Point): RankedHotel[];
```

Because `Hotel` has `latitude` and `longitude`, a `Hotel` is also a valid `Point`, so
`distanceKm(hotel, centre)` works without copying fields.

### 2. `distanceKm(a, b)`

- Haversine great-circle distance in kilometres, Earth radius **6371 km** (the same value as
  `seed.ts`).
- Not rounded.
- Symmetric: `distanceKm(a, b) === distanceKm(b, a)` (within floating-point tolerance).
- Same point gives `0`.

### 3. `rankHotels(hotels, centre)`

For each hotel, compute three raw values: `rating`, `pricePerNight`, and
`distanceKm(hotel, centre)`.

**Normalise** each factor to 0–1 across the given list (min-max):

| Factor   | Better is | Normalised value                      |
| -------- | --------- | ------------------------------------- |
| rating   | higher    | `(rating - min) / (max - min)`        |
| price    | lower     | `(max - pricePerNight) / (max - min)` |
| distance | lower     | `(max - distanceKm) / (max - min)`    |

So the best hotel on a factor gets 1 and the worst gets 0.

**All equal on a factor** (`max === min`, including a list of one hotel): every hotel gets
**1** for that factor. Nobody is worse than anyone else, and this is what makes a single
hotel score 1.

**Score** = `0.4 × rating + 0.35 × price + 0.25 × distance` (normalised values, weights from
`RANK_WEIGHTS`). Because the weights sum to 1, the score is always in `[0, 1]`.

**Rounding:** the score is rounded to 6 decimal places with
`Math.round(score * 1e6) / 1e6`, and the rounded value is both returned and used for sorting.
So two hotels whose scores differ only by floating-point noise (~1e-15) count as tied and go
to the tie-breaks, instead of the noise deciding the order.

**Output:**

- A new array of `RankedHotel`: each item is the original hotel's fields plus `score` and
  `distanceKm` (the raw km, not the normalised value).
- Sorted by `score` descending. Ties (equal rounded scores) are broken by lower
  `pricePerNight`, then by `id` ascending using plain string comparison (`a.id < b.id`), not
  `localeCompare`, so the order does not depend on locale.
- The input array and the hotel objects in it are not mutated.
- Empty list returns `[]`.
- Duplicate hotels (same `id`) are not removed; they are ranked like any others.

**Input trust:** hotels are already validated by `HotelSchema` (from the database or
`buildSeedHotels`), so `rankHotels` does not validate again. `centre` comes from config.
Validating user-supplied centres is the job of the caller (task 4).

### 4. `RANK_WEIGHTS`

One exported constant, `as const`. `rankHotels` reads weights only from it, so changing a
weight in one place changes the ranking.

### 5. Docs

- `docs/tasks.md`: task 3 gets Jira key `KAN-6`; status Done when merged.
- `docs/decisions.md`: min-max normalisation, and "all equal on a factor → 1".

## Out of scope

- Moving `seed.ts` / `seed.test.ts` onto the new `distanceKm` (a follow-up; one concern per
  change).
- The existing `rankOffers` in `packages/mcp-hotel` (cheapest first, used by the placeholder
  search). Left as it is.
- Filters, pagination, HTTP endpoint (task 4).
- User-configurable weights.

## Acceptance criteria

Unit tests in `apps/api/src/lib/rank.test.ts` (no database). Distances use
`toBeCloseTo`.

**`distanceKm`**

1. Same point → `0`.
2. 1° of latitude along a meridian (0,0 → 1,0) → `6371 × π / 180` ≈ 111.195 km.
3. 1° of longitude on the equator (0,0 → 0,1) → ≈ 111.195 km.
4. Antipodal points (0,0 → 0,180) → `π × 6371` ≈ 20015.09 km.
5. Symmetric for a pair of real-ish points (e.g. `CITY_X.centre` and a point 3 km away).
6. Crossing the antimeridian (0,179.5 → 0,-179.5) is ≈ 111.195 km, not ≈ 39,920 km.

**`rankHotels`**

7. Empty list → `[]`.
8. One hotel → one result with `score` 1 and its `distanceKm` set.
9. Result items keep every original `Hotel` field and add `score` and `distanceKm`.
10. A hotel that is best on all three factors scores 1; one that is worst on all three
    scores 0.
11. Each factor on its own: with the other two equal across the list, the higher rating /
    lower price / closer hotel ranks first, and its score margin equals that factor's weight
    (e.g. two hotels differing only in rating score 1 and 0.6).
12. Weighted mix with a hand-computed expected score (three hotels, `toBeCloseTo`).
13. Every score is between 0 and 1.
14. Sorted by score, highest first.
15. Tie on score → lower price first; tie on score and price → lower `id` first.
16. Every score has at most 6 decimal places, and scores that differ only by floating-point
    noise count as tied (the cheaper hotel ranks first).
17. All hotels identical except `id` → all score 1, ordered by `id`.
18. Input array order and hotel objects are unchanged after the call.
19. `RANK_WEIGHTS` is `{ rating: 0.4, price: 0.35, distance: 0.25 }` and sums to 1.
20. Using the 30 seed hotels (`buildSeedHotels()`) and `CITY_X.centre`: 30 results, sorted,
    all scores in `[0, 1]`.
21. `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check` pass.

Until `rankHotels` is implemented, tests 7–18 and 20 fail. Tests 1–6 (`distanceKm`) and 19
(the constant only) can pass earlier.

## Resolved

- **Tie-breaking on floats:** scores are rounded to 6 decimal places before they are returned
  and compared (see Rounding above).
