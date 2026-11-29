import { fileURLToPath } from 'node:url';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPool } from './connection.js';
import { MigrationError, parseMigrationFiles, runMigrations } from './migrate.js';

describe('parseMigrationFiles', () => {
  it('keeps only .sql files and sorts them by number', () => {
    const files = parseMigrationFiles([
      '0010-add-bookings.sql',
      '.gitkeep',
      '0002-create-hotels.sql',
      'README.md',
    ]);
    expect(files).toEqual([
      { version: '0002-create-hotels', number: 2, fileName: '0002-create-hotels.sql' },
      { version: '0010-add-bookings', number: 10, fileName: '0010-add-bookings.sql' },
    ]);
  });

  it.each(['1-create.sql', '0001_create.sql', '0001-Create.sql', 'create.sql'])(
    'rejects the badly named file %s',
    (name) => {
      expect(() => parseMigrationFiles([name])).toThrow(MigrationError);
    },
  );

  it('rejects two files with the same number', () => {
    expect(() => parseMigrationFiles(['0001-a.sql', '0001-b.sql'])).toThrow(/same number/);
  });
});

// Integration tests: need `npm run dev:services` and DATABASE_URL_TEST in .env.
const testUrl = process.env.DATABASE_URL_TEST?.trim();
if (!testUrl) {
  console.warn('Skipping MySQL integration tests: DATABASE_URL_TEST is not set.');
}

describe.skipIf(!testUrl)('MySQL test database', () => {
  const FIXTURES = fileURLToPath(new URL('./__fixtures__/migrations', import.meta.url));
  const TABLE = 'schema_migrations_fixture';
  let pool: Pool;

  async function dropFixtureTables() {
    await pool.query(`DROP TABLE IF EXISTS kan15_fixture_a, kan15_fixture_b, ${TABLE}`);
  }

  beforeAll(() => {
    pool = createPool(testUrl ?? '', { multipleStatements: true });
  });
  beforeEach(dropFixtureTables);
  afterAll(async () => {
    await dropFixtureTables();
    await pool.end();
  });

  it('connects to hotel_agent_test and runs SELECT 1', async () => {
    const [rows] = await pool.query<RowDataPacket[]>('SELECT 1 AS one, DATABASE() AS db');
    expect(rows[0]).toEqual({ one: 1, db: 'hotel_agent_test' });
  });

  it('applies migrations in order once and skips them on rerun', async () => {
    expect(await runMigrations(pool, { dir: FIXTURES, table: TABLE })).toEqual([
      '0001-create-fixture-a',
      '0002-create-fixture-b',
    ]);
    expect(await runMigrations(pool, { dir: FIXTURES, table: TABLE })).toEqual([]);

    const [recorded] = await pool.query<RowDataPacket[]>(
      `SELECT version FROM ${TABLE} ORDER BY version`,
    );
    expect(recorded.map((row) => row.version)).toEqual([
      '0001-create-fixture-a',
      '0002-create-fixture-b',
    ]);
    const [fixtureRows] = await pool.query<RowDataPacket[]>('SELECT id FROM kan15_fixture_a');
    expect(fixtureRows).toHaveLength(1);
  });
});
