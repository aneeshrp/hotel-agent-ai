# Architecture

## Booking flow

1. **Request**: the user submits a free-text request through the React page (`apps/web`).
2. **Parse**: the agent in `apps/api` turns it into structured search criteria (city, dates, guests, budget, preferences).
3. **Search and rank**: the agent calls hotel search functions from `packages/mcp-hotel` and ranks the offers.
4. **Call**: the agent phones the chosen hotel to negotiate or book. Calls only ever go to `packages/simulator`, which plays the hotel.
5. **Receipt**: the hotel emails a receipt (via Mailpit); the agent reads it and extracts the booking details.
6. **Verify**: the agent checks the receipt against what was agreed, saves the booking and tells the user.

## Packages

- **apps/api**: `createApp({ pool })` in `src/app.ts` builds the Express app from a mysql2 pool and is tested with supertest without listening; `src/server.ts` creates the pool from `DATABASE_URL` and calls `listen`. Routes live in `src/routes` (`POST /bookings`, `GET /bookings/:id`, `GET /hotels/search`, `GET /hotels/:id`) and handle HTTP only. Every hotel in a response goes through `PublicHotelSchema` / `PublicRankedHotelSchema` in `src/routes/public-hotel.ts`, an allowlist without `phone`, so the API never returns a phone number. Use cases that need more than one step live in `src/services`: `createHotelSearch` in `src/services/hotel-search.ts` runs find → rank → paginate against interfaces it owns (`HotelFinder`, `Ranker`), and `createHotelDetails` in `src/services/hotel-details.ts` adds `distanceKm` to one hotel looked up by id. `createApp` wires in the MySQL `findHotels` / `findHotelById` and `rankHotels` with the City X centre. Every phone call goes through `createCallGateway` / `placeCall` in `src/lib/call-gateway.ts`: it takes a hotel id (never a phone number), requires `CALL_MODE=simulator` and routes only to the simulator (a stub for now). The agent loop will live in `src/agent` (hand-written, model name from config). MySQL database (connection string in `DATABASE_URL`), schema changes as numbered SQL files in `migrations/`. `src/db` holds the connection, the migration runner, the hotel and booking row mappers and queries, and the seed (30 fixed fake hotels around the City X centre in `src/config.ts`).
- **apps/web**: React page. In dev, Vite proxies `/api/*` to the API with the prefix stripped.
- **packages/mcp-hotel**: a plain library for now, imported directly by the API. Holds the shared types (`HotelSearchCriteria`, `HotelOffer`) and zod schemas (`HotelSchema`, `BookingSchema`, `CreateBookingInputSchema`), `searchHotels` (placeholder returning `[]`) and `rankOffers`. It becomes a real MCP server later.
- **packages/simulator**: the fake hotel side, e.g. `renderReceiptEmail`. The receptionist bot is still to come.
- **evals**: a small `runEvals` harness that compares output with the expected value as JSON. Whether to adopt promptfoo will be recorded in `docs/decisions.md`.

## Conventions

- Internal packages export TypeScript source (`"exports": "./src/index.ts"`), so Vite, Vitest and `tsx` use them without a build step. Add a compiled build when a package needs to run under plain Node in production.
- Tests sit next to the code as `*.test.ts(x)`. The root `vitest.config.ts` runs every workspace as a Vitest project; each workspace has its own `vitest.config.ts`.
- Evals that call a real LLM should get a separate script (for example `npm run evals`) so `npm test` stays fast and offline.
