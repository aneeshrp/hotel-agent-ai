import { fileURLToPath } from 'node:url';
import { BookingSchema } from '@hotel-agent/mcp-hotel';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createPool } from '../db/connection.js';
import { runMigrations } from '../db/migrate.js';
import { buildSeedHotels, seedHotels } from '../db/seed.js';

// Integration tests: need `npm run dev:services` and DATABASE_URL_TEST in .env.
const testUrl = process.env.DATABASE_URL_TEST?.trim();
if (!testUrl) {
  console.warn('Skipping MySQL bookings tests: DATABASE_URL_TEST is not set.');
}

describe.skipIf(!testUrl)('bookings routes on hotel_agent_test', () => {
  const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));
  const hotel = buildSeedHotels()[0];
  if (!hotel) throw new Error('seed list is empty');

  // A reserved example.com address: never a real inbox.
  const valid = {
    hotelId: hotel.id,
    guestName: 'Ada Guest',
    guestEmail: 'ada@example.com',
    checkIn: '2027-01-10',
    checkOut: '2027-01-13',
    guests: 1,
  };

  let pool: Pool;
  let app: ReturnType<typeof createApp>;

  async function countBookings(): Promise<number> {
    const [rows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM bookings');
    return Number(rows[0]?.n);
  }

  async function expect400(body: unknown): Promise<void> {
    const res = await request(app)
      .post('/bookings')
      .send(body as object);
    expect(res.status).toBe(400);
    expect(typeof res.body.error).toBe('string');
    expect(res.body.error).not.toBe('');
    expect(await countBookings()).toBe(0);
  }

  beforeAll(async () => {
    pool = createPool(testUrl ?? '', { multipleStatements: true });
    // Same as npm run migrate:test and seed:test; both are safe to rerun.
    await runMigrations(pool, { dir: MIGRATIONS });
    await seedHotels(pool);
    app = createApp({ pool });
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM bookings');
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('creates a pending booking with the right total and saves it', async () => {
    const res = await request(app).post('/bookings').send(valid);
    expect(res.status).toBe(201);
    const booking = BookingSchema.parse(res.body);
    expect(booking).toMatchObject({ ...valid, status: 'pending' });
    expect(booking.totalPrice).toBe(3 * hotel.pricePerNight);
    expect(await countBookings()).toBe(1);

    const fetched = await request(app).get(`/bookings/${booking.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body).toEqual(res.body);
  });

  it('returns 404 for an unknown hotelId and saves nothing', async () => {
    const res = await request(app)
      .post('/bookings')
      .send({ ...valid, hotelId: '00000000-0000-4000-8000-000000000000' });
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Hotel not found' });
    expect(await countBookings()).toBe(0);
  });

  it.each([
    ['equal to', '2027-01-10'],
    ['before', '2027-01-09'],
  ])('returns 400 when checkOut is %s checkIn', async (_label, checkOut) => {
    await expect400({ ...valid, checkOut });
  });

  it('accepts guests equal to maxGuests and rejects one more', async () => {
    const ok = await request(app)
      .post('/bookings')
      .send({ ...valid, guests: hotel.maxGuests });
    expect(ok.status).toBe(201);
    await pool.query('DELETE FROM bookings');
    await expect400({ ...valid, guests: hotel.maxGuests + 1 });
  });

  it('returns 400 for an invalid email', async () => {
    await expect400({ ...valid, guestEmail: 'not-an-email' });
  });

  it.each(Object.keys(valid))('returns 400 when %s is missing', async (field) => {
    const body: Record<string, unknown> = { ...valid };
    delete body[field];
    await expect400(body);
  });

  it.each([{ totalPrice: 1 }, { status: 'confirmed' }])(
    'returns 400 for the server-set key %j',
    async (extra) => {
      await expect400({ ...valid, ...extra });
    },
  );

  it('returns 400 for malformed JSON', async () => {
    const res = await request(app)
      .post('/bookings')
      .set('Content-Type', 'application/json')
      .send('{"hotelId":');
    expect(res.status).toBe(400);
    expect(await countBookings()).toBe(0);
  });

  it('returns 404 for an unknown or malformed booking id', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', 'not-a-uuid']) {
      const res = await request(app).get(`/bookings/${id}`);
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Booking not found' });
    }
  });
});
