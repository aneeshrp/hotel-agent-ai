// Usage: npm run seed (dev database) or npm run seed:test (test database).
import { createPool, readDatabaseUrl } from './connection.js';
import { countHotels } from './hotels.js';
import { seedHotels } from './seed.js';

async function main(): Promise<void> {
  const name = process.argv.includes('--test') ? 'DATABASE_URL_TEST' : 'DATABASE_URL';
  const pool = createPool(readDatabaseUrl(name));
  try {
    const seeded = await seedHotels(pool);
    console.log(`Seeded ${seeded} hotels (${await countHotels(pool)} in table).`);
  } finally {
    await pool.end();
  }
}

function describe(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'ER_NO_SUCH_TABLE') {
    return 'the hotels table does not exist. Run npm run migrate first.';
  }
  if (code === 'ECONNREFUSED') {
    return 'cannot connect to MySQL. Is it running? Try npm run dev:services.';
  }
  if (error instanceof Error && error.message) return error.message;
  return typeof code === 'string' ? code : String(error);
}

main().catch((error: unknown) => {
  // One clear line, no stack trace. Error messages here never include the URL.
  console.error(`Seed failed: ${describe(error)}`);
  process.exitCode = 1;
});
