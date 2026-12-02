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
