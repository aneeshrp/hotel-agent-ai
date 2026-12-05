# KAN-5: Seed 30 fake hotels in City X

## Goal

Give the project a `hotels` table in MySQL and a repeatable way to fill it with the same 30
fictional hotels, so later tasks (ranking, search, hotel details) have realistic data to work
on. The data is entirely made up: no real hotels, and phone numbers only from Ofcom's drama
range.

Builds on KAN-15 (MySQL in Docker, `connection.ts`, `runMigrations`, `hotel_agent_test`).

## Scope

### 1. Extend the Hotel schema (`packages/mcp-hotel/src/hotel.ts`)

Three new required fields, added to the KAN-4 table:

| Field        | Type   | Rule                          |
| ------------ | ------ | ----------------------------- |
| `latitude`   | number | Finite, -90 to 90 inclusive   |
| `longitude`  | number | Finite, -180 to 180 inclusive |
| `totalRooms` | number | Integer, at least 1           |

`maxGuests` stays as it is (people per room); `totalRooms` is how many rooms the hotel has.
The schema does not limit coordinate decimals; the database column does (6 places).

Tests in `hotel.test.ts` are updated:

- the valid fixture gains the three fields
- missing `latitude`, `longitude` or `totalRooms` is rejected
- rejected: `latitude` -90.1 / 90.1, `longitude` -180.1 / 180.1, `NaN`, `totalRooms` 0 or 1.5
- boundaries pass: `latitude` ±90, `longitude` ±180, `totalRooms` 1
- the type-level test expects exactly ten fields

### 2. Migration `apps/api/migrations/0001-create-hotels.sql`

```sql
CREATE TABLE hotels (
  id              CHAR(36)     NOT NULL PRIMARY KEY,
  name            VARCHAR(255) NOT NULL,
  city            VARCHAR(100) NOT NULL,
  price_per_night INT          NOT NULL,
  rating          DECIMAL(2,1) NOT NULL,
  max_guests      INT          NOT NULL,
  total_rooms     INT          NOT NULL,
  phone           VARCHAR(16)  NOT NULL,
  latitude        DECIMAL(9,6) NOT NULL,
  longitude       DECIMAL(9,6) NOT NULL,
  CONSTRAINT hotels_price_positive  CHECK (price_per_night > 0),
  CONSTRAINT hotels_rating_range    CHECK (rating BETWEEN 0 AND 5),
  CONSTRAINT hotels_max_guests_min  CHECK (max_guests >= 1),
  CONSTRAINT hotels_total_rooms_min CHECK (total_rooms >= 1),
  CONSTRAINT hotels_latitude_range  CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT hotels_longitude_range CHECK (longitude BETWEEN -180 AND 180)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
```

- One column per Hotel field, in `snake_case` (MySQL convention).
- `price_per_night` is `INT` pennies, as the ticket asks.
- `rating` is `DECIMAL(2,1)`: exact, one decimal place, matching the schema rule.
- MySQL 8.4 enforces `CHECK` constraints, so bad rows are rejected by the database too.
- **mysql2 returns `DECIMAL` columns as strings** (e.g. `"51.507200"`) to avoid losing
  precision. The row mapper converts them with `Number(...)` before validation. I am not
  turning on the pool-wide `decimalNumbers` option, so `createPool` stays unchanged for
  other callers. Recorded in `docs/decisions.md`.

### 3. Hotel rows (`apps/api/src/db/hotels.ts`)

- `rowToHotel(row)`: maps a `snake_case` row to the camelCase shape, converts the `DECIMAL`
  strings to numbers, and returns `HotelSchema.parse(...)` of the result.
- `countHotels(pool)`: `SELECT COUNT(*)`. Used by the CLI and tests.

### 4. Seed data and seed function

- **City X centre**: one config value in `apps/api/src/config.ts`:
  `export const CITY_X = { name: 'City X', centre: { latitude: 51.5072, longitude: -0.1276 } }`.
  (Any point works; this one keeps distances realistic for a UK city.)
- **Data file** `apps/api/src/db/seed-data/hotels.ts`: 30 hand-written entries, no runtime
  randomness. Each entry has a fixed UUID (v4, generated once and pasted in), name, price,
  rating, max guests, total rooms, phone, and a position given as offsets **from the centre**
  in kilometres (`northKm`, `eastKm`). `buildSeedHotels()` derives latitude and longitude from
  `CITY_X.centre`, rounds them to 6 decimals, and validates each hotel with `HotelSchema`. So
  the centre lives in one place, and moving it moves every hotel. All offsets are within
  4.5 km straight-line, leaving margin under the 5 km check.
- **Values**:
  - names: invented, e.g. "The Larkspur", "Canal Street Inn"; no real hotel names or brands
  - `city`: `"City X"` for all
  - `pricePerNight`: 5000 to 30000 pennies, spread across the range, both ends used
  - `rating`: 2.5 to 5.0 in 0.1 steps, spread across the range, both ends used
  - `maxGuests`: 1 to 6; `totalRooms`: 8 to 250
  - `phone`: `+447700900001` to `+447700900030`, one per hotel, all unique
- `seed.ts`: `seedHotels(pool)` takes one connection from the pool and, in **one
  transaction**, upserts all 30 by id with
  `INSERT ... VALUES ... AS new ON DUPLICATE KEY UPDATE name = new.name, ...` (the row-alias
  form; the older `VALUES(col)` form is deprecated in MySQL 8). On error it rolls back and
  rethrows; it always releases the connection. It returns the number of hotels seeded.
- **Why upsert, not clear-then-insert:** the bookings table (task 6) will reference hotels
  by foreign key, and deleting every hotel on each reseed would break that. The trade-off:
  a hotel added by hand outside the seed list stays in the table. Recorded in
  `docs/decisions.md`.

### 5. Seed CLI and scripts

- `apps/api/src/db/seed-cli.ts`, built like `migrate-cli.ts`: `--test` picks
  `DATABASE_URL_TEST`, otherwise `DATABASE_URL`. It runs `seedHotels`, prints
  `Seeded 30 hotels (30 in table).`, and closes the pool.
- It does **not** run migrations: that stays the job of `npm run migrate`. If the `hotels`
  table is missing (`ER_NO_SUCH_TABLE`), it prints
  `Seed failed: the hotels table does not exist. Run npm run migrate first.` and exits with
  code 1. Other errors: one line on stderr, exit code 1, no stack trace, no URL or password.
- Root `package.json`, matching the migrate scripts (tsx directly, root `.env` loaded with
  `--env-file-if-exists`):
  - `seed`: `tsx --env-file-if-exists=.env apps/api/src/db/seed-cli.ts`
  - `seed:test`: the same with `--test`

### 6. Docs

- `CLAUDE.md` Commands: add `npm run seed` / `npm run seed:test` (after `migrate`).
- `docs/database.md`: add `npm run seed` to the setup steps and the "reset the volume"
  steps; one troubleshooting row for the missing-table message.
- `README.md` Getting started: `npm run seed` after `npm run migrate`.
- `docs/architecture.md`: mention `src/db` holds the connection, migrations runner and seed.
- `docs/decisions.md`: upsert vs clear-then-insert; `DECIMAL` strings from mysql2;
  centre-plus-offsets seed data.
- `docs/tasks.md`: task 2 gets Jira key `KAN-5` and status Done.

## Out of scope

- Ranking, distance scoring, search, pagination, HTTP endpoints (tasks 3–5).
- A shared distance helper in `packages/mcp-hotel`: the test has its own haversine function;
  task 3 can move it into the library.
- Bookings table (task 6).
- Running migrations from the seed script.
- Real hotel data of any kind.

## Acceptance criteria

Integration tests in `apps/api/src/db/seed.test.ts` against `hotel_agent_test`, following
the KAN-15 pattern: skipped with a message when `DATABASE_URL_TEST` is unset. `beforeAll`
runs `runMigrations` with the real `apps/api/migrations` folder (the same as
`npm run migrate:test`, so it is a no-op when already applied); `beforeEach` empties
`hotels`.

1. After `seedHotels`, `SELECT COUNT(*) FROM hotels` is exactly 30.
2. Calling `seedHotels` twice still gives 30.
3. Every row, mapped with `rowToHotel`, passes `HotelSchema`.
4. Every phone matches `^\+447700900\d{3}$` (the range `+447700900000` to `+447700900999`).
5. Every hotel is within 5 km (haversine, Earth radius 6371 km) of `CITY_X.centre`.
6. `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check` pass.

Extra checks:

- Unit tests (no database) on `buildSeedHotels()`: 30 hotels, unique ids and phones, every
  `city` is `"City X"`, prices 5000–30000 with both ends used, ratings 2.5–5.0 with both
  ends used, the same output on every call, every hotel within 5 km of the centre.
- Unit test on `rowToHotel`: `DECIMAL` strings come back as numbers.
- Integration: a hotel whose name was changed in the table gets its seed name back after
  reseeding (shows it is an upsert, not insert-ignore).

Manual check: `npm run migrate && npm run seed && npm run seed`, then
`docker compose exec mysql mysql -uhotel_agent -p hotel_agent -e 'SELECT COUNT(*) FROM hotels'`
prints `30`.

## Safety

- Phone numbers come only from Ofcom's fiction range (`+44 7700 900000`–`900999`) and are
  never dialled; calls still go only to the simulator (task 8).
- No real hotel names, addresses or contact details.
- Tests touch only `hotel_agent_test`, never the dev database.
- CLI errors never print the database URL (it holds the password).

## Resolved

- **Column names:** `snake_case`, mapped back to the Hotel fields by `rowToHotel`.
- **Task list:** task 1 (Hotel schema, KAN-4) is also marked Done in `docs/tasks.md`.
