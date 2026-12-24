# Decisions

## 2026-11-29: MySQL instead of SQLite

- **Decision:** use MySQL with the `mysql2` driver instead of SQLite with `better-sqlite3`.
  Connection settings come from `DATABASE_URL` (replaces `DATABASE_PATH`).
- **Why:** requested by the project owner.
- **Consequences:** the database is now a server, so local development needs a MySQL
  instance (e.g. a service in `docker-compose.yml`). Schema changes are still numbered SQL
  files in `apps/api/migrations`.

## 2026-11-29: Hand-written migration runner (KAN-15)

- **Decision:** a small runner in `apps/api/src/db/migrate.ts` applies numbered
  `NNNN-short-name.sql` files in order and records them in a `schema_migrations` table. No
  migration library, forward-only (no down migrations).
- **Why:** numbered SQL files are all the project needs, the runner is short and readable,
  and writing it fits the learning goal. No extra dependency to approve.
- **Consequences:** MySQL commits DDL implicitly, so a failing file can leave partial
  changes; the runner stops there and does not record it. Fix the database by hand (or
  `docker compose down -v` locally) and rerun. Tests use a separate database
  (`hotel_agent_test`), created by `docker/mysql/init/01-create-test-db.sh` on first start.

## 2026-11-29: Docker MySQL on host port 3307 (KAN-15)

- **Decision:** the MySQL container is published on `127.0.0.1:3307` (it listens on 3306
  inside the container). `DATABASE_URL` and `DATABASE_URL_TEST` use port 3307.
- **Why:** a locally installed MySQL (e.g. Homebrew) often already holds 3306, and then
  `docker compose up` fails to bind.
- **Consequences:** tools connecting to the dev database from the host must use port 3307.

## 2026-12-02: Seed hotels by upsert, not clear-then-insert (KAN-5)

- **Decision:** `seedHotels` writes the 30 fixed hotels with
  `INSERT ... AS new ON DUPLICATE KEY UPDATE` in one transaction, keyed by fixed UUIDs.
- **Why:** the bookings table (task 6) will reference hotels by foreign key; deleting every
  hotel on each reseed would break that or need cascades.
- **Consequences:** reseeding resets the seed hotels to their seed values. A hotel added by
  hand outside the seed list stays in the table.

## 2026-12-02: DECIMAL columns come back as strings (KAN-5)

- **Decision:** `rating DECIMAL(2,1)` and `latitude`/`longitude DECIMAL(9,6)`. The row
  mapper (`rowToHotel`) converts mysql2's string values to numbers before zod validation.
- **Why:** mysql2 returns `DECIMAL` as strings to keep precision. Converting in the mapper
  keeps `createPool` unchanged instead of turning on `decimalNumbers` for every query.
- **Consequences:** every read of a `DECIMAL` column must go through a mapper.

## 2026-12-02: Seed positions as offsets from one centre (KAN-5)

- **Decision:** seed hotels store `northKm`/`eastKm` offsets; latitude and longitude are
  derived from `CITY_X.centre` in `apps/api/src/config.ts` and rounded to 6 decimals.
- **Why:** the centre is then the single source; moving it moves every hotel, and the
  5 km rule is easy to see in the data.
- **Consequences:** changing the centre changes stored coordinates on the next seed.
- **Columns:** `snake_case`, mapped to the camelCase Hotel fields in `rowToHotel`.

## 2026-12-20: Ranking by min-max normalised, weighted score (KAN-6)

- **Decision:** `rankHotels` in `apps/api/src/lib/rank.ts` normalises rating, price and
  distance to 0–1 across the given list (min-max; cheaper and closer are better), weights them
  with `RANK_WEIGHTS` (0.4 / 0.35 / 0.25), and rounds the score to 6 decimal places. When
  every hotel has the same value for a factor, all get 1 for it. Ties: lower price, then
  lower id (plain string order).
- **Why:** min-max keeps every score in `[0, 1]` without fixed bounds for price or distance.
  "All equal → 1" makes a single hotel score 1. Rounding stops floating-point noise (~1e-15)
  from deciding the order between hotels that should tie.
- **Consequences:** scores are relative to the list, so the same hotel can score differently
  in different searches; compare scores only within one result.

## 2026-12-21: mysql2 pool reads and writes dates in UTC (KAN-10)

- **Decision:** `createPool` sets `timezone: 'Z'`. `rowToBooking` formats `DATE` columns
  with `toISOString().slice(0, 10)` and `DATETIME(3)` with `toISOString()`. Nights are
  counted with `Date.UTC` (`countNights` in `apps/api/src/lib/nights.ts`).
- **Why:** by default mysql2 converts `DATE`/`DATETIME` using the machine's local time
  zone, so `2027-01-10` can come back as the 9th east of UTC, and a stay across a clock
  change is not a whole number of 24-hour days in local time.
- **Consequences:** every pool uses UTC. Stored `created_at` values are UTC.

## 2026-12-21: Bookings API input rules (KAN-10)

- **Decision:** the `POST /bookings` body is a strict zod object: unknown keys such as
  `totalPrice` or `status` give 400. The server sets `id`, `totalPrice`, `status`
  (`pending`) and `createdAt`. `GET /bookings/:id` with a non-UUID id returns 404 without
  querying. Every error body is `{ "error": string }`; unexpected errors are 500 with no
  details.
- **Why:** a client must not think it can set the price or status. A malformed id cannot
  match any booking, so "not found" is accurate and simpler for callers.
- **Consequences:** clients that send extra fields must drop them first.

## 2026-12-21: Bookings reference hotels with ON DELETE RESTRICT (KAN-10)

- **Decision:** `bookings.hotel_id` is a foreign key to `hotels.id` with `RESTRICT`.
- **Why:** a booking must never point at a missing hotel; seeding by upsert (KAN-5) never
  deletes hotels, so nothing needs cascades.
- **Consequences:** deleting a hotel that has bookings fails. Tests that empty `hotels`
  must empty `bookings` first, and the api test files run one at a time because they share
  `hotel_agent_test`.

## 2026-12-22: Phone-call gateway (KAN-12)

- **Decision:** all calls go through `placeCall`, returned by
  `createCallGateway({ findHotel, target?, env? })` in `apps/api/src/lib/call-gateway.ts`.
  The request is a strict zod object `{ hotelId, purpose }` (no phone, extra keys
  rejected). `CALL_MODE` must equal `"simulator"`; it is read on every call and checked
  before the hotel lookup. The target receives only `{ hotelId, purpose }`.
- **Why:** one guarded entry point makes it impossible for agent code to dial a number
  taken from data. Injecting the lookup and target keeps the gateway free of a global pool
  and lets tests prove with a spy that the phone never reaches the target.
- **Consequences:** a missing or wrong `CALL_MODE` makes every call fail, so `.env` needs
  `CALL_MODE=simulator`. The real simulator will replace `simulatorTarget` later.

## 2026-12-22: Layered hotel search with dependency inversion (KAN-8)

- **Decision:** `GET /hotels/search` is split into a route (zod query parsing, status
  codes), a service `createHotelSearch({ finder, rank })` in `apps/api/src/services` (find →
  rank → paginate) and a MySQL `findHotels(pool, filter)` in `src/db/hotels.ts`. The
  service defines `HotelFilter`, `HotelFinder` and `Ranker`; the db layer imports the
  filter type from it. `createApp` is the composition root.
- **Why:** SOLID, as requested by the project owner. The use case is unit-tested with fakes,
  and a new data source or ranking strategy is a new implementation passed in `app.ts`.
- **Consequences:** new multi-step use cases go in `src/services`; routers take the service
  function, not the pool.

## 2026-12-22: Rank the whole filtered set, then paginate in memory (KAN-8)

- **Decision:** SQL filters by city, `max_guests` and `price_per_night` with no
  `LIMIT`/`OFFSET`; `rankHotels` runs on every match, then `paginate` slices the page.
- **Why:** `rankHotels` min-max normalises across its input, so a hotel's score depends on
  the whole set; paging in SQL first would rank each page on its own.
- **Consequences:** scores are relative to the filters, so the same hotel can score
  differently in two searches. Fine at 30 hotels; revisit if the table grows to thousands.

## 2026-12-22: Search query parsing rules (KAN-8)

- **Decision:** numeric query params must be digits only before `Number()` (no
  `z.coerce.number()`); unknown params are ignored; `city` matches case-insensitively
  through the table collation (`utf8mb4_0900_ai_ci`), with no `LOWER()`. A page past the
  end returns 200 with empty `results` and the real totals.
- **Why:** `z.coerce.number()` turns `""` into 0. A GET has no side effects, so extra
  params (cache-busters) are harmless. `LOWER(city)` would block an index on `city`.
- **Consequences:** the collation is also accent-insensitive, so `Cafe` matches `Café`.

## 2026-12-24: The API never returns hotel phone numbers (KAN-9)

- **Decision:** every hotel in an HTTP response is built with `PublicHotelSchema.parse` (or
  `PublicRankedHotelSchema.parse` for search results) from `apps/api/src/routes/public-hotel.ts`:
  `HotelSchema` without `phone`, plus `distanceKm` (and `score`). The internal `Hotel` type and
  the database keep `phone`.
- **Why:** the UI does not need it, and calls only go through `placeCall`, which takes a hotel
  id. Not exposing numbers removes a path for one to reach code that might dial it.
- **Consequences:** it is an allowlist: zod strips unlisted keys, so a new `Hotel` field is
  private until added to the public schema. Stripping happens at runtime via `.parse()`, not
  with a type cast. `GET /hotels/:id` answers 404 for a malformed id, like `GET /bookings/:id`.
