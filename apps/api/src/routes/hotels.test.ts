import { fileURLToPath } from 'node:url';
import type { Hotel } from '@hotel-agent/mcp-hotel';
import type { Pool } from 'mysql2/promise';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { CITY_X } from '../config.js';
import { createPool } from '../db/connection.js';
import { runMigrations } from '../db/migrate.js';
import { buildSeedHotels, seedHotels } from '../db/seed.js';
import { distanceKm, rankHotels, type RankedHotel } from '../lib/rank.js';
import { HotelSearchQuerySchema } from './hotels.js';

const base = { city: 'City X', checkIn: '2027-01-10', checkOut: '2027-01-13', guests: '1' };

describe('HotelSearchQuerySchema', () => {
  it('parses numbers and applies page defaults', () => {
    expect(HotelSearchQuerySchema.parse({ ...base, maxPrice: '9000' })).toEqual({
      ...base,
      guests: 1,
      maxPrice: 9000,
      page: 1,
      pageSize: 10,
    });
  });

  it.each(['1.5', '', ' ', '-1', '1e3', 'two'])('rejects guests=%j', (guests) => {
    expect(HotelSearchQuerySchema.safeParse({ ...base, guests }).success).toBe(false);
  });

  it('rejects a date that is not on the calendar', () => {
    expect(HotelSearchQuerySchema.safeParse({ ...base, checkIn: '2027-02-30' }).success).toBe(
      false,
    );
  });
});

// Integration tests: need `npm run dev:services` and DATABASE_URL_TEST in .env.
const testUrl = process.env.DATABASE_URL_TEST?.trim();
if (!testUrl) {
  console.warn('Skipping MySQL hotel route tests: DATABASE_URL_TEST is not set.');
}

/** A hotel as the API should return it: no phone. */
const withoutPhone = <T extends Hotel>({ phone: _phone, ...rest }: T): Omit<T, 'phone'> => rest;

describe.skipIf(!testUrl)('GET /hotels routes on hotel_agent_test', () => {
  const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));
  const seed = buildSeedHotels();

  /** What the endpoint should return, ranked, for hotels passing `keep`. */
  const expected = (keep: (h: Hotel) => boolean = () => true): RankedHotel[] =>
    rankHotels(seed.filter(keep), CITY_X.centre);
  const ids = (hotels: readonly { id: string }[]): string[] => hotels.map((h) => h.id);

  let pool: Pool;
  let app: ReturnType<typeof createApp>;

  const search = (query: Record<string, string>) => request(app).get('/hotels/search').query(query);

  beforeAll(async () => {
    pool = createPool(testUrl ?? '', { multipleStatements: true });
    await runMigrations(pool, { dir: MIGRATIONS });
    await seedHotels(pool);
    app = createApp({ pool });
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('returns the top 10 ranked hotels, highest score first', async () => {
    const res = await search(base);
    expect(res.status).toBe(200);
    const scores = (res.body.results as RankedHotel[]).map((h) => h.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(ids(res.body.results)).toEqual(ids(expected().slice(0, 10)));
    expect(res.body).toMatchObject({ page: 1, pageSize: 10, total: 30, totalPages: 3 });
  });

  it('includes each hotel with its score and distance, but no phone', async () => {
    const res = await search({ ...base, pageSize: '1' });
    const want = expected()[0];
    if (!want) throw new Error('no expected hotel');
    expect(res.body.results[0]).toEqual(withoutPhone(want));
  });

  it('never returns a phone in search results', async () => {
    const res = await search({ ...base, pageSize: '50' });
    expect(res.body.results).toHaveLength(30);
    for (const h of res.body.results as object[]) {
      expect(h).not.toHaveProperty('phone');
    }
  });

  it('keeps only hotels at or under maxPrice', async () => {
    const prices = seed.map((h) => h.pricePerNight).sort((a, b) => a - b);
    const maxPrice = prices[Math.floor(prices.length / 2)] ?? 0;
    const want = expected((h) => h.pricePerNight <= maxPrice);
    expect(want.length).toBeLessThan(30);

    const res = await search({ ...base, maxPrice: String(maxPrice), pageSize: '50' });
    expect(res.status).toBe(200);
    for (const h of res.body.results as RankedHotel[]) {
      expect(h.pricePerNight).toBeLessThanOrEqual(maxPrice);
    }
    expect(res.body.total).toBe(want.length);
    expect(ids(res.body.results)).toEqual(ids(want));
  });

  it('keeps only hotels that fit the party', async () => {
    const want = expected((h) => h.maxGuests >= 4);
    const res = await search({ ...base, guests: '4', pageSize: '50' });
    expect(res.status).toBe(200);
    for (const h of res.body.results as RankedHotel[]) {
      expect(h.maxGuests).toBeGreaterThanOrEqual(4);
    }
    expect(res.body.total).toBe(want.length);
    expect(ids(res.body.results)).toEqual(ids(want));
  });

  it('page 2 of size 5 is items 6-10 of the ranked list', async () => {
    const res = await search({ ...base, page: '2', pageSize: '5' });
    expect(res.status).toBe(200);
    expect(ids(res.body.results)).toEqual(ids(expected().slice(5, 10)));
  });

  it('reports total and totalPages for a partial last page', async () => {
    const want = expected((h) => h.maxGuests >= 4);
    const pageSize = 7;
    const totalPages = Math.ceil(want.length / pageSize);
    expect(want.length % pageSize).not.toBe(0);

    const res = await search({
      ...base,
      guests: '4',
      page: String(totalPages),
      pageSize: String(pageSize),
    });
    expect(res.body).toMatchObject({ total: want.length, totalPages });
    expect(ids(res.body.results)).toEqual(ids(want.slice((totalPages - 1) * pageSize)));
  });

  it('returns an empty page past the end', async () => {
    const res = await search({ ...base, page: '4' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ results: [], total: 30, totalPages: 3 });
  });

  it('returns 200 with no results for an unknown city', async () => {
    const res = await search({ ...base, city: 'Atlantis' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ results: [], page: 1, pageSize: 10, total: 0, totalPages: 0 });
  });

  it('matches the city case-insensitively', async () => {
    const res = await search({ ...base, city: 'city x' });
    expect(res.body.total).toBe(30);
  });

  it.each<[string, Record<string, string>]>([
    ['missing city', { checkIn: base.checkIn, checkOut: base.checkOut, guests: '1' }],
    ['missing guests', { city: base.city, checkIn: base.checkIn, checkOut: base.checkOut }],
    ['bad checkIn', { ...base, checkIn: '2027-13-01' }],
    ['checkOut equal to checkIn', { ...base, checkOut: base.checkIn }],
    ['checkOut before checkIn', { ...base, checkOut: '2027-01-09' }],
    ['pageSize 51', { ...base, pageSize: '51' }],
    ['guests 0', { ...base, guests: '0' }],
  ])('returns 400 for %s', async (_name, query) => {
    const res = await search(query);
    expect(res.status).toBe(400);
    expect(typeof res.body.error).toBe('string');
    expect(res.body.error).not.toBe('');
  });

  describe('GET /hotels/:id', () => {
    const PUBLIC_FIELDS = [
      'city',
      'distanceKm',
      'id',
      'latitude',
      'longitude',
      'maxGuests',
      'name',
      'pricePerNight',
      'rating',
      'totalRooms',
    ];

    it('returns the hotel with its distance from the City X centre', async () => {
      const hotel = seed[0];
      if (!hotel) throw new Error('seed has no hotels');
      const res = await request(app).get(`/hotels/${hotel.id}`);
      expect(res.status).toBe(200);
      const { distanceKm: got, ...rest } = res.body as { distanceKm: number };
      expect(rest).toEqual(withoutPhone(hotel));
      expect(got).toBeCloseTo(distanceKm(hotel, CITY_X.centre), 6);
    });

    it('has exactly the public fields and no phone', async () => {
      const hotel = seed[1];
      if (!hotel) throw new Error('seed has too few hotels');
      const res = await request(app).get(`/hotels/${hotel.id}`);
      expect(res.body).not.toHaveProperty('phone');
      expect(Object.keys(res.body).sort()).toEqual(PUBLIC_FIELDS);
    });

    it.each([
      ['an unknown UUID', '00000000-0000-4000-8000-000000000000'],
      ['a non-UUID id', 'not-a-uuid'],
    ])('returns 404 for %s', async (_name, id) => {
      const res = await request(app).get(`/hotels/${id}`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Hotel not found' });
    });
  });
});
