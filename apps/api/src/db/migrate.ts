import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';

export interface MigrationFile {
  /** File name without `.sql`, e.g. `0001-create-hotels`. Stored in the tracking table. */
  version: string;
  number: number;
  fileName: string;
}

export class MigrationError extends Error {
  override name = 'MigrationError';
}

const FILE_PATTERN = /^(\d{4})-[a-z0-9-]+\.sql$/;
const TABLE_PATTERN = /^[a-z_][a-z0-9_]*$/;

/**
 * Picks the `.sql` files out of a directory listing and sorts them by number.
 * Throws on badly named `.sql` files or duplicate numbers, so nothing runs.
 */
export function parseMigrationFiles(fileNames: readonly string[]): MigrationFile[] {
  const migrations: MigrationFile[] = [];
  const seen = new Map<number, string>();
  for (const fileName of fileNames) {
    if (!fileName.endsWith('.sql')) continue;
    const match = FILE_PATTERN.exec(fileName);
    if (!match) {
      throw new MigrationError(
        `Bad migration file name "${fileName}". Expected NNNN-short-name.sql (lowercase).`,
      );
    }
    const number = Number(match[1]);
    const other = seen.get(number);
    if (other !== undefined) {
      throw new MigrationError(`Migrations "${other}" and "${fileName}" have the same number.`);
    }
    seen.set(number, fileName);
    migrations.push({ version: fileName.slice(0, -'.sql'.length), number, fileName });
  }
  return migrations.sort((a, b) => a.number - b.number);
}

export interface RunMigrationsOptions {
  dir: string;
  /** Tracking table name. Tests use their own so they never touch the real one. */
  table?: string;
}

/**
 * Applies pending migrations from `dir` in order and records each one in the tracking
 * table. The pool must allow multiple statements per query, since a file can hold several.
 * MySQL commits DDL implicitly, so a failing file may leave partial changes; it is not
 * recorded, and the run stops there.
 */
export async function runMigrations(
  pool: Pool,
  { dir, table = 'schema_migrations' }: RunMigrationsOptions,
): Promise<string[]> {
  if (!TABLE_PATTERN.test(table)) {
    throw new MigrationError(`Bad tracking table name "${table}".`);
  }
  const migrations = parseMigrationFiles(await readdir(dir));

  await pool.query(
    `CREATE TABLE IF NOT EXISTS \`${table}\` (
      version VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
  );
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT version FROM \`${table}\``);
  const applied = new Set(rows.map((row) => String(row.version)));

  const newlyApplied: string[] = [];
  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    const sql = await readFile(path.join(dir, migration.fileName), 'utf8');
    try {
      await pool.query(sql);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new MigrationError(`Migration ${migration.fileName} failed: ${reason}`);
    }
    await pool.query(`INSERT INTO \`${table}\` (version) VALUES (?)`, [migration.version]);
    newlyApplied.push(migration.version);
  }
  return newlyApplied;
}
