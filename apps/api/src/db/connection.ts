import mysql from 'mysql2/promise';
import { z } from 'zod';

export type DatabaseUrlName = 'DATABASE_URL' | 'DATABASE_URL_TEST';

/** Missing or invalid database config. The message is safe to print (no password). */
export class DatabaseConfigError extends Error {
  override name = 'DatabaseConfigError';
}

const DatabaseUrlSchema = z
  .string()
  .trim()
  .min(1)
  .refine((value) => URL.canParse(value) && new URL(value).protocol === 'mysql:');

/** Reads and validates a MySQL connection URL from the environment. */
export function readDatabaseUrl(
  name: DatabaseUrlName,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') {
    throw new DatabaseConfigError(`${name} is not set. Copy .env.example to .env and fill it in.`);
  }
  const parsed = DatabaseUrlSchema.safeParse(raw);
  if (!parsed.success) {
    // Never echo the value: it contains the password.
    throw new DatabaseConfigError(
      `${name} is not a valid MySQL URL. Expected mysql://user:password@localhost:3307/database.`,
    );
  }
  return parsed.data;
}

/**
 * Creates a mysql2 promise pool for the given URL. DATE and DATETIME values are read and
 * written as UTC (`timezone: 'Z'`), so a DATE never shifts by a day on a non-UTC machine.
 */
export function createPool(url: string, options: { multipleStatements?: boolean } = {}) {
  return mysql.createPool({ uri: url, timezone: 'Z', ...options });
}
