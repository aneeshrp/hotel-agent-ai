import { describe, expect, it } from 'vitest';
import { DatabaseConfigError, readDatabaseUrl } from './connection.js';

describe('readDatabaseUrl', () => {
  const valid = 'mysql://user:secret@localhost:3306/hotel_agent';

  it('returns a valid MySQL URL', () => {
    expect(readDatabaseUrl('DATABASE_URL', { DATABASE_URL: valid })).toBe(valid);
  });

  it('reads the test variable when asked', () => {
    expect(readDatabaseUrl('DATABASE_URL_TEST', { DATABASE_URL_TEST: valid })).toBe(valid);
  });

  it.each([
    ['missing', {}],
    ['empty', { DATABASE_URL: '' }],
    ['blank', { DATABASE_URL: '   ' }],
  ])('explains how to fix a %s URL', (_label, env) => {
    expect(() => readDatabaseUrl('DATABASE_URL', env)).toThrow(
      new DatabaseConfigError('DATABASE_URL is not set. Copy .env.example to .env and fill it in.'),
    );
  });

  it.each(['postgres://user:secret@localhost/db', 'not a url'])(
    'rejects %s without echoing it',
    (value) => {
      const read = () => readDatabaseUrl('DATABASE_URL', { DATABASE_URL: value });
      expect(read).toThrow(DatabaseConfigError);
      expect(read).toThrow(/DATABASE_URL is not a valid MySQL URL/);
      expect(read).not.toThrow(/secret/);
    },
  );
});
