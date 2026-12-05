# Local MySQL database

The project uses MySQL 8.4 in Docker for local development and tests. Commands are listed in
[CLAUDE.md](../CLAUDE.md#commands); this page explains credentials and common tasks.

## What runs where

| Item          | Value                                                         |
| ------------- | ------------------------------------------------------------- |
| Host and port | `127.0.0.1:3307` (3306 inside the container)                  |
| Dev database  | `hotel_agent`                                                 |
| Test database | `hotel_agent_test` (used only by tests and `migrate:test`)    |
| Data          | Docker volume `hotel-agent_mysql-data`, kept between restarts |

Host port 3307 avoids a clash with a MySQL already installed on 3306 (for example via
Homebrew). See `docs/decisions.md`.

## Setting the passwords

Credentials live in `.env` at the repo root. Never commit `.env`: it is gitignored and holds
real passwords. `.env.example` (committed) lists the names with empty values.

1. Create `.env` if you do not have one: `cp .env.example .env`.
2. Fill in these lines (the passwords are your choice; they only exist on your machine):

   ```sh
   MYSQL_ROOT_PASSWORD=choose-a-root-password
   MYSQL_USER=hotel_agent
   MYSQL_PASSWORD=choose-an-app-password

   DATABASE_URL=mysql://hotel_agent:choose-an-app-password@localhost:3307/hotel_agent
   DATABASE_URL_TEST=mysql://hotel_agent:choose-an-app-password@localhost:3307/hotel_agent_test
   ```

   - The user and password in both URLs must match `MYSQL_USER` and `MYSQL_PASSWORD`.
   - Use letters, digits, `-` and `_` in passwords. Characters such as `@ : / # ?` break
     the URL unless percent-encoded (`@` becomes `%40`).
   - `MYSQL_*` variables are read only by Docker Compose. The app and migrations use only
     the two URLs.

3. Start MySQL and set up both databases:

   ```sh
   npm run dev:services
   npm run migrate
   npm run migrate:test
   npm run seed
   ```

4. Check: `npm test` runs the MySQL integration tests (they are skipped, not failed, when
   `DATABASE_URL_TEST` is unset).

If a variable is missing, `npm run dev:services` stops with `set MYSQL_... in .env`.

## Changing the passwords later

MySQL reads `MYSQL_*` only on the first start with an empty data volume. After that, the
users and passwords are stored in the volume, so editing `.env` alone changes nothing.

While the databases hold only dev and test data, reset the volume:

```sh
npm run dev:services:stop
docker compose down -v   # deletes all MySQL data
npm run dev:services     # recreates both databases with the new .env values
npm run migrate
npm run migrate:test
npm run seed
```

To keep the data instead, change the password inside MySQL, then update `.env` to match:

```sh
docker compose exec mysql mysql -uroot -p
```

```sql
ALTER USER 'hotel_agent'@'%' IDENTIFIED BY 'new-app-password';
```

## Connecting with a client

Use host `127.0.0.1`, port `3307`, user `hotel_agent` and `MYSQL_PASSWORD` (or user `root`
and `MYSQL_ROOT_PASSWORD`) in TablePlus, DBeaver, MySQL Workbench or similar. From the
terminal, without installing a client:

```sh
docker compose exec mysql mysql -uhotel_agent -p hotel_agent
```

## Migrations

- Schema changes go in `apps/api/migrations` as `NNNN-short-name.sql` (four digits,
  lowercase), for example `0001-create-hotels.sql`.
- `npm run migrate` applies pending files to the dev database in number order and records
  each in `schema_migrations`; `npm run migrate:test` does the same for the test database.
  Rerunning applies nothing new.
- There are no down migrations. MySQL commits schema changes immediately, so a failing file
  can leave partial changes: fix them by hand (or reset the volume locally) and rerun.

## Seed data

- `npm run seed` upserts the 30 fictional City X hotels into the dev database;
  `npm run seed:test` does the same for the test database. Run `migrate` first.
- The data is fixed (`apps/api/src/db/seed-data/hotels.ts`), so every run gives the same
  hotels, and rerunning still leaves 30. Positions are offsets from the centre in
  `apps/api/src/config.ts`. Phones are from Ofcom's drama range and are never dialled.

## Troubleshooting

| Message                                    | Cause and fix                                                                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL is not set`                  | Add it to `.env` (see above).                                                                                                          |
| `cannot connect to MySQL` / `ECONNREFUSED` | MySQL is not running: `npm run dev:services`.                                                                                          |
| `Access denied for user ...`               | Password in the URL does not match the one stored in the volume. Fix `.env`, or reset the volume (see "Changing the passwords later"). |
| `ports are not available ... 3307`         | Something else uses port 3307. Stop it, or change the host port in `docker-compose.yml` and in both URLs.                              |
| `Unknown database 'hotel_agent_test'`      | The volume was created before the init script existed. Reset the volume.                                                               |
| `the hotels table does not exist`          | Migrations have not run on that database: `npm run migrate` (or `migrate:test`), then seed again.                                      |
