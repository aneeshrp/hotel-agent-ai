# KAN-15: MySQL setup for dev and tests

## Goal

The project switches from SQLite to MySQL (see `docs/decisions.md`, 2026-11-29). This task
gives every developer a local MySQL server with a dev and a test database, a connection
module in `apps/api`, and a migration runner. After it, later tasks (hotels, bookings) only
need to add numbered `.sql` files.

## Scope

### MySQL service

- New service `mysql` in `docker-compose.yml`, next to `mailpit`:
  - image `mysql`, pinned to a specific 8.4 LTS patch tag (not `latest`, not just `8`),
    checked on Docker Hub when implementing
  - port `127.0.0.1:3307:3306`: host port 3307 so it does not clash with a MySQL already installed on 3306; localhost only, like Mailpit
  - named volume `mysql-data` mounted at `/var/lib/mysql`, so data survives
    `dev:services:stop`
  - credentials from `.env`, which Docker Compose reads on its own for `${VAR}`
    substitution: `MYSQL_ROOT_PASSWORD`, `MYSQL_USER`, `MYSQL_PASSWORD`. Compose fails
    with a clear message if one is missing (`${VAR:?message}` syntax)
  - `MYSQL_DATABASE=hotel_agent` creates the dev database and gives `MYSQL_USER` access to it
  - an init script `docker/mysql/init/01-create-test-db.sh`, mounted read-only into
    `/docker-entrypoint-initdb.d`, creates `hotel_agent_test` and grants `MYSQL_USER` all
    privileges on it. It is a shell script, not `.sql`, because it needs the user name
    from the environment
  - a healthcheck (`mysqladmin ping`) so callers can wait until MySQL is ready
- MySQL runs init scripts only when the data volume is empty (first start). To start
  again from nothing: `docker compose down -v` (documented in CLAUDE.md).

### npm scripts (root `package.json`)

- `dev:services`: `docker compose up -d --wait`. Starts MySQL and Mailpit and returns once
  both are healthy, so `npm run migrate` works straight after.
- `dev:services:stop`: `docker compose down`. Stops both, keeps the MySQL volume.
- `migrate`: runs migrations against `DATABASE_URL`.
- `migrate:test`: runs migrations against `DATABASE_URL_TEST`.

Both migrate scripts run `apps/api/src/db/migrate-cli.ts` with tsx and load the root
`.env` using Node's built-in `--env-file-if-exists` flag (no dotenv).

### Environment variables (`.env.example`)

Names and comments only, values empty, as KAN-11 set out:

| Variable              | Purpose                                                                   |
| --------------------- | ------------------------------------------------------------------------- |
| `DATABASE_URL`        | Dev DB, e.g. `mysql://hotel_agent:<password>@localhost:3307/hotel_agent`  |
| `DATABASE_URL_TEST`   | Test DB, same format, database `hotel_agent_test`                         |
| `MYSQL_ROOT_PASSWORD` | Root password for the local MySQL container (only read by Docker Compose) |
| `MYSQL_USER`          | App user that the container creates (must match the user in the URLs)     |
| `MYSQL_PASSWORD`      | App user's password (must match the password in the URLs)                 |

`DATABASE_PATH` is removed. The three `MYSQL_*` variables go beyond the ticket's list. They
are needed because Compose cannot read credentials out of a URL (see open question 1).

### Connection module: `apps/api/src/db/connection.ts`

- Add the `mysql2` dependency to `apps/api` (pre-approved).
- `readDatabaseUrl(name, env = process.env)`: reads `DATABASE_URL` or `DATABASE_URL_TEST`
  and validates it with zod (non-empty, a URL starting with `mysql://`). If it is missing
  or invalid, it throws a `DatabaseConfigError` whose message names the variable and the
  fix, e.g. `DATABASE_URL is not set. Copy .env.example to .env and fill it in.` The
  message never includes the URL, because the URL holds the password.
- `createPool(url)`: returns a `mysql2/promise` pool.

### Migration runner: `apps/api/src/db/migrate.ts` and `migrate-cli.ts`

- `runMigrations(pool, { dir, table = 'schema_migrations' })`:
  - creates the tracking table if it is missing:
    `version VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`
  - reads `dir`. Only files named `NNNN-short-name.sql` (four digits) count. Any other
    `.sql` file, or two files with the same number, is an error, and nothing runs.
  - applies files in numeric order, skips versions already in the table, and inserts each
    version right after its file succeeds
  - stops at the first failing file and reports its name. MySQL commits DDL on its own, so
    a failed file can leave partial changes. This is documented, not handled.
  - returns the list of versions it applied
- Runs each file on a connection with `multipleStatements: true`. This is safe here because
  migration files are trusted, committed code, never user input.
- `migrate-cli.ts`: `--test` picks `DATABASE_URL_TEST`, otherwise `DATABASE_URL`. It
  prints each applied version, or `No pending migrations.`, then closes the pool. It
  catches `DatabaseConfigError` and connection errors, prints one clear line to stderr and
  exits with code 1, with no stack trace.
- `apps/api/migrations/` is created with a `.gitkeep`. No migration files in this task.

### Tests (`apps/api/src/db/*.test.ts`)

- Unit tests without a database: `readDatabaseUrl` (missing, empty, wrong scheme, valid),
  and file-name parsing and ordering in the runner.
- Integration tests against `hotel_agent_test`, reading `DATABASE_URL_TEST`:
  - connects and runs `SELECT 1`
  - runs `runMigrations` on a fixture folder (`src/db/__fixtures__/migrations`, two files
    that create throwaway tables) with its own tracking table, for example
    `schema_migrations_fixture`. The first run applies both files, the second run applies
    nothing. Tests drop their tables before and after, so the real `schema_migrations`
    used by `migrate:test` is never touched.
- A Vitest setup file for the `api` project loads the root `.env` with Node's built-in
  `process.loadEnvFile` if the file exists.
- If `DATABASE_URL_TEST` is not set, the integration tests are skipped with a message
  saying why (see open question 2). If it is set but MySQL is not reachable, they fail.

### Other changes

- `.gitignore`: remove `apps/api/data/`.
- Bring the MySQL doc edits onto this branch (see "Resolved" below): `CLAUDE.md`,
  `docs/architecture.md` and `.env.example` switch from SQLite to MySQL and `mysql2`.
- `CLAUDE.md` Commands: `dev:services` now also starts MySQL on `localhost:3307`. Add
  `migrate` and `migrate:test`. Note that `dev:services:stop` keeps the database volume and
  that `docker compose down -v` deletes it. Note that DB tests need `dev:services` and
  `migrate:test` first.
- `README.md` Getting started: say MySQL starts too, and add `npm run migrate` after step 3.
- `docs/decisions.md`: keep the existing entry and add one for the hand-written migration
  runner (no migration library; a numbered-file runner is about 60 lines and fits the
  learning goal).
- `docs/specs/KAN-11-dev-environment.md`: unchanged.

## Out of scope

- The hotels table, any other application tables, seed data.
- HTTP endpoints, and using the database from `createApp()` or `server.ts`.
- Down migrations or rollback.
- Running the API, or tests, inside Docker. CI.

## Acceptance criteria

1. With a filled-in `.env`, `npm run dev:services` starts both containers;
   `docker compose ps` shows `mysql` (healthy) and `mailpit` running.
2. On a fresh volume, `npm run migrate` and `npm run migrate:test` both succeed and create
   `schema_migrations` in `hotel_agent` and `hotel_agent_test`.
3. Running each migrate command again applies nothing and prints `No pending migrations.`
   The fixture integration test proves the same with real migration files.
4. An integration test connects to `hotel_agent_test` and runs `SELECT 1`.
5. With `DATABASE_URL` unset, `npm run migrate` prints one line naming the variable and how
   to fix it, then exits with code 1. No stack trace, and no password in the output.
   The same goes for `DATABASE_URL_TEST` and `migrate:test`.
6. `npm test`, `npm run lint`, `npm run typecheck` and `npm run format:check` pass.
7. `.env.example` lists the variables above with empty values. `apps/api/data/` is gone
   from `.gitignore`.

## Safety

- `.env` stays gitignored. Passwords appear only there, never in `.env.example`, the
  compose file, logs or error messages.
- MySQL listens on `127.0.0.1` only.
- Tests only touch `hotel_agent_test`, never the dev database.

## Resolved

- **Branch state:** the `CLAUDE.md`, `docs/architecture.md` and `.env.example` MySQL edits
  were in `stash@{0}` ("WIP on KAN-5") and were applied to `KAN-15`.
- **Credentials for Compose:** `MYSQL_ROOT_PASSWORD`, `MYSQL_USER` and `MYSQL_PASSWORD`
  are added to `.env.example` (no passwords in committed files).
- **DB tests without MySQL:** skipped, with a message, when `DATABASE_URL_TEST` is unset.
- **Script wiring:** the root `migrate` scripts call tsx directly instead of forwarding to
  `apps/api` scripts, because npm adds workspace error noise after the one-line message.
