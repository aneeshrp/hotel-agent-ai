// Usage: npm run migrate (dev database) or npm run migrate:test (test database).
import { fileURLToPath } from 'node:url';
import { createPool, readDatabaseUrl } from './connection.js';
import { runMigrations } from './migrate.js';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations', import.meta.url));

async function main(): Promise<void> {
  const name = process.argv.includes('--test') ? 'DATABASE_URL_TEST' : 'DATABASE_URL';
  const url = readDatabaseUrl(name);
  const pool = createPool(url, { multipleStatements: true });
  try {
    const applied = await runMigrations(pool, { dir: MIGRATIONS_DIR });
    if (applied.length === 0) {
      console.log('No pending migrations.');
    } else {
      for (const version of applied) console.log(`Applied ${version}`);
    }
  } finally {
    await pool.end();
  }
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.message) return error.message;
  // Connection failures to "localhost" can be an AggregateError with an empty message.
  const code = (error as { code?: unknown }).code;
  if (code === 'ECONNREFUSED') {
    return 'cannot connect to MySQL. Is it running? Try npm run dev:services.';
  }
  return typeof code === 'string' ? code : error.name;
}

main().catch((error: unknown) => {
  // One clear line, no stack trace. Error messages here never include the URL.
  console.error(`Migration failed: ${describe(error)}`);
  process.exitCode = 1;
});
