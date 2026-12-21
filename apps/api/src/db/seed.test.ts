import { fileURLToPath } from 'node:url';
import { HotelSchema } from '@hotel-agent/mcp-hotel';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CITY_X } from '../config.js';
import { createPool } from './connection.js';
import { countHotels, rowToHotel } from './hotels.js';
import { runMigrations } from './migrate.js';
import { buildSeedHotels, seedHotels } from './seed.js';

// Ofcom's drama range: +44 7700 900000 to +44 7700 900999.
const FICTION_PHONE = /^\+447700900\d{3}$/;

function distanceKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

describe('buildSeedHotels', () => {
  const hotels = buildSeedHotels();

  it('builds 30 valid hotels in City X', () => {
    expect(hotels).toHaveLength(30);
    for (const hotel of hotels) {
      expect(HotelSchema.parse(hotel)).toEqual(hotel);
      expect(hotel.city).toBe('City X');
    }
  });

  it('gives the same hotels on every call', () => {
    expect(buildSeedHotels()).toEqual(hotels);
  });

  it('has unique ids and phones, all in the fiction range', () => {
    expect(new Set(hotels.map((h) => h.id)).size).toBe(30);
    expect(new Set(hotels.map((h) => h.phone)).size).toBe(30);
    for (const { phone } of hotels) expect(phone).toMatch(FICTION_PHONE);
  });

  it('spreads prices over 5000-30000 pennies and ratings over 2.5-5.0', () => {
    const prices = hotels.map((h) => h.pricePerNight);
    const ratings = hotels.map((h) => h.rating);
    expect([Math.min(...prices), Math.max(...prices)]).toEqual([5000, 30000]);
    expect([Math.min(...ratings), Math.max(...ratings)]).toEqual([2.5, 5]);
  });

  it('places every hotel within 5 km of the centre, with at most 6 decimals', () => {
    for (const hotel of hotels) {
      expect(distanceKm(CITY_X.centre, hotel)).toBeLessThanOrEqual(5);
      expect(Math.round(hotel.latitude * 1e6) / 1e6).toBe(hotel.latitude);
      expect(Math.round(hotel.longitude * 1e6) / 1e6).toBe(hotel.longitude);
    }
  });
});

// Integration tests: need `npm run dev:services` and DATABASE_URL_TEST in .env.
const testUrl = process.env.DATABASE_URL_TEST?.trim();
if (!testUrl) {
  console.warn('Skipping MySQL seed tests: DATABASE_URL_TEST is not set.');
}

describe.skipIf(!testUrl)('seedHotels on hotel_agent_test', () => {
  const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));
  let pool: Pool;

  async function selectHotels() {
    const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM hotels ORDER BY id');
    return rows.map(rowToHotel);
  }

  beforeAll(async () => {
    pool = createPool(testUrl ?? '', { multipleStatements: true });
    // Same as npm run migrate:test; applies nothing when already up to date.
    await runMigrations(pool, { dir: MIGRATIONS });
  });
  beforeEach(async () => {
    // Bookings reference hotels by foreign key, so clear them first.
    await pool.query('DELETE FROM bookings; DELETE FROM hotels');
  });
  afterAll(async () => {
    await pool.end();
  });

  it('leaves exactly 30 hotels after seeding', async () => {
    expect(await seedHotels(pool)).toBe(30);
    expect(await countHotels(pool)).toBe(30);
  });

  it('still has 30 hotels after seeding twice', async () => {
    await seedHotels(pool);
    await seedHotels(pool);
    expect(await countHotels(pool)).toBe(30);
  });

  it('stores rows that pass the Hotel schema and match the seed data', async () => {
    await seedHotels(pool);
    const stored = await selectHotels();
    for (const hotel of stored) expect(HotelSchema.safeParse(hotel).success).toBe(true);
    const expected = buildSeedHotels().sort((a, b) => a.id.localeCompare(b.id));
    expect(stored).toEqual(expected);
  });

  it('stores only phones from the fiction range', async () => {
    await seedHotels(pool);
    for (const { phone } of await selectHotels()) expect(phone).toMatch(FICTION_PHONE);
  });

  it('stores only hotels within 5 km of the centre', async () => {
    await seedHotels(pool);
    for (const hotel of await selectHotels()) {
      expect(distanceKm(CITY_X.centre, hotel)).toBeLessThanOrEqual(5);
    }
  });

  it('updates changed rows back to the seed values (upsert)', async () => {
    await seedHotels(pool);
    const [first] = buildSeedHotels();
    await pool.query('UPDATE hotels SET name = ? WHERE id = ?', ['Renamed', first?.id]);
    await seedHotels(pool);
    const [rows] = await pool.query<RowDataPacket[]>('SELECT name FROM hotels WHERE id = ?', [
      first?.id,
    ]);
    expect(rows[0]?.name).toBe(first?.name);
  });
});
