# KAN-10: Bookings store

## Goal

Store bookings in MySQL and expose two endpoints: `POST /bookings` creates a pending booking
for a seeded hotel, and `GET /bookings/:id` reads one back. Later the agent will create a
booking after the phone call and confirm it from the emailed receipt; this task only builds
the store and the HTTP surface.

Builds on KAN-4 (`Hotel` type), KAN-5 (`hotels` table, seed hotels) and KAN-15 (migration
runner, `hotel_agent_test`). This is task 6 in `docs/tasks.md`.

## Scope

### 1. Booking schema `packages/mcp-hotel/src/booking.ts`

Lives next to `HotelSchema` because the agent tools will share it. Exported from the package
index.

```ts
export const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled'] as const;

export const BookingSchema = z.object({
  id: z.uuid(),
  hotelId: z.uuid(),
  guestName: z.string().trim().min(1).max(255),
  guestEmail: z.email().max(254),
  checkIn: z.iso.date(), // YYYY-MM-DD, a real calendar date
  checkOut: z.iso.date(),
  guests: z.number().int().min(1),
  totalPrice: z.number().int().positive(), // integer pennies, GBP
  status: z.enum(BOOKING_STATUSES),
  createdAt: z.iso.datetime(), // UTC, e.g. "2026-12-20T10:15:30.123Z"
});
export type Booking = z.infer<typeof BookingSchema>;

/** Body of POST /bookings. Unknown keys are rejected. */
export const CreateBookingInputSchema = z
  .strictObject({
    hotelId,
    guestName,
    guestEmail,
    checkIn,
    checkOut,
    guests, // same rules as above
  })
  .refine(checkOut > checkIn, { path: ['checkOut'], message: 'checkOut must be after checkIn' });
export type CreateBookingInput = z.infer<typeof CreateBookingInputSchema>;
```

- `id`, `totalPrice`, `status` and `createdAt` are set by the server, never by the client.
  The input is a **strict** object, so a body that sends `totalPrice` or `status` gets 400
  instead of silently being ignored.
- ISO date strings compare correctly as strings, so `checkOut > checkIn` is a plain string
  comparison.

### 2. Migration `apps/api/migrations/0002-create-bookings.sql`

```sql
CREATE TABLE bookings (
  id          CHAR(36)     NOT NULL PRIMARY KEY,
  hotel_id    CHAR(36)     NOT NULL,
  guest_name  VARCHAR(255) NOT NULL,
  guest_email VARCHAR(254) NOT NULL,
  check_in    DATE         NOT NULL,
  check_out   DATE         NOT NULL,
  guests      INT          NOT NULL,
  total_price INT          NOT NULL,  -- integer pennies, GBP
  status      ENUM('pending','confirmed','cancelled') NOT NULL DEFAULT 'pending',
  created_at  DATETIME(3)  NOT NULL,  -- UTC
  CONSTRAINT bookings_hotel_fk        FOREIGN KEY (hotel_id) REFERENCES hotels (id)
                                      ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT bookings_dates_order     CHECK (check_out > check_in),
  CONSTRAINT bookings_guests_min      CHECK (guests >= 1),
  CONSTRAINT bookings_price_positive  CHECK (total_price > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
```

The foreign key gives `hotel_id` an index automatically. `RESTRICT` matches the KAN-5
decision to seed by upsert so hotels with bookings are never deleted.

### 3. Dates and time zones: `createPool` gets `timezone: 'Z'`

mysql2 turns `DATE` and `DATETIME` into JS `Date` objects using the **local** time zone by
default, so `2027-01-10` can come back as `2027-01-09T23:00:00Z` on a machine east of UTC.
`createPool` in `apps/api/src/db/connection.ts` sets `timezone: 'Z'` so both directions use
UTC. The row mapper then formats `check_in`/`check_out` with `toISOString().slice(0, 10)`
and `created_at` with `toISOString()`. Recorded in `docs/decisions.md`.

### 4. Data access

- `apps/api/src/db/hotels.ts`: add `findHotelById(pool, id): Promise<Hotel | null>` (uses
  `rowToHotel`).
- `apps/api/src/db/bookings.ts` (new):
  - `rowToBooking(row: unknown): Booking`: snake_case row → validated `Booking`, like
    `rowToHotel`.
  - `insertBooking(pool, booking: Booking): Promise<void>`: parameterised `INSERT`.
  - `findBookingById(pool, id): Promise<Booking | null>`.
- `apps/api/src/lib/nights.ts` (new): `countNights(checkIn, checkOut): number`, the whole
  days between two ISO dates computed in UTC (`Date.UTC`), so daylight-saving changes cannot
  give 0.96 or 1.04 nights.

### 5. App wiring

- `createApp({ pool })` in `apps/api/src/app.ts` takes a mysql2 `Pool` and mounts the
  bookings router. Passing the pool in keeps tests in control of which database is used.
- `apps/api/src/server.ts` creates the pool with `readDatabaseUrl('DATABASE_URL')` and passes
  it in. The API now needs `DATABASE_URL` to start (it fails with the existing
  `DatabaseConfigError` message otherwise).
- The `/health` test passes a pool built from a dummy URL; mysql2 pools connect lazily, so
  no database is needed for it.
- Router in `apps/api/src/routes/bookings.ts` (`createBookingsRouter(pool)`), mounted at
  `/bookings` (no `/api` prefix; the Vite proxy strips it).

### 6. `POST /bookings`

Steps, in this order (first failure wins):

| Step | Check                                                    | Failure                  |
| ---- | -------------------------------------------------------- | ------------------------ |
| 1    | Body is valid JSON                                       | 400 `Invalid JSON body`  |
| 2    | `CreateBookingInputSchema` (fields, types, email, dates) | 400, first zod issue     |
| 3    | `checkOut` after `checkIn` (part of the schema refine)   | 400                      |
| 4    | Hotel with `hotelId` exists (`findHotelById`)            | 404 `Hotel not found`    |
| 5    | `guests <= hotel.maxGuests`                              | 400 `guests exceeds ...` |

Then: `totalPrice = countNights(checkIn, checkOut) × hotel.pricePerNight`, `id =
crypto.randomUUID()`, `status = 'pending'`, `createdAt = new Date().toISOString()`.
Validate the new object with `BookingSchema`, insert it, respond **201** with the booking as
JSON.

### 7. `GET /bookings/:id`

- Found → **200** with the booking.
- Not found → **404** `{ "error": "Booking not found" }`. An `id` that is not a UUID also
  returns 404 (it cannot exist), without querying the database.

### 8. Error format

Every error body is `{ "error": string }`. Zod failures use the first issue as
`"<path>: <message>"`, e.g. `"guestEmail: Invalid email address"`. A small JSON error
handler in `app.ts` turns `express.json()` parse failures into the 400 above and any
unexpected error into **500** `{ "error": "Internal server error" }` (details logged, never
sent to the client).

### 9. Docs

- `docs/tasks.md`: task 6 gets Jira key `KAN-10`; status Done when merged.
- `docs/decisions.md`: `timezone: 'Z'` on the pool; strict input object; non-UUID id → 404.
- `docs/architecture.md`: mention `createApp({ pool })`, the bookings table and routes.

## Out of scope

Payment, cancelling or editing bookings (status stays `pending`), availability or room
counts, auth, sending email, past-date or maximum-stay rules, listing bookings.

## Acceptance criteria

**Unit tests (no database)**

- `packages/mcp-hotel/src/booking.test.ts`: `BookingSchema` accepts a valid booking and
  rejects bad status, non-integer `totalPrice`, invalid date (`2027-02-30`);
  `CreateBookingInputSchema` rejects unknown keys and `checkOut <= checkIn`.
- `apps/api/src/lib/nights.test.ts`: 1 night; 7 nights; across a month end; across a leap
  day (`2028-02-28` → `2028-03-01` = 2); across the UK clock change (`2027-03-27` →
  `2027-03-29` = 2).
- `apps/api/src/db/bookings.test.ts`: `rowToBooking` maps a row with `Date` values to ISO
  strings and rejects a bad row.

**Integration tests** in `apps/api/src/routes/bookings.test.ts`, using supertest against
`createApp({ pool })` on **`hotel_agent_test` only** (`describe.skipIf(!DATABASE_URL_TEST)`
like `seed.test.ts`). `beforeAll` runs migrations and seeds; `beforeEach` runs
`DELETE FROM bookings`. The test hotel comes from `buildSeedHotels()` so its price and
`maxGuests` are known. All guest emails use `@example.com`.

1. Valid booking → 201; body matches `BookingSchema`, `status` is `pending`, `totalPrice`
   is `nights × pricePerNight`; the row is in the table and `GET` returns the same object.
2. Unknown (well-formed) `hotelId` → 404 `Hotel not found`; nothing saved.
3. `checkOut` equal to `checkIn` → 400; `checkOut` before `checkIn` → 400.
4. `guests` = `maxGuests` → 201; `maxGuests + 1` → 400.
5. Invalid email → 400; each required field missing (one `it.each` case per field) → 400;
   unknown key such as `totalPrice` → 400; malformed JSON → 400. Every 400 has a non-empty
   `error` string and saves nothing.
6. `GET /bookings/:id` for an existing booking → 200 with the booking; a random UUID → 404;
   `not-a-uuid` → 404.
7. `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check` pass.

## Resolved

- **Who writes what:** Claude implements this task (owner's choice).
- **Booking schema location:** `packages/mcp-hotel`, next to `Hotel`.
- **Plan approval:** this spec was approved as the plan.
- **Shared test database:** `seed.test.ts` empties `hotels` before each test, which the new
  foreign key blocks while bookings exist. It now clears `bookings` first, and the api
  Vitest project runs its files one at a time (`fileParallelism: false`) so the two
  database test files cannot race.
- **Dev server env:** `npm run dev:api` now loads the root `.env` (`--env-file-if-exists`)
  because the API needs `DATABASE_URL` to start.
