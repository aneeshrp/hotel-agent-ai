import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { createPool } from './db/connection.js';

// mysql2 pools connect lazily, so these tests need no database.
const pool = createPool('mysql://user:secret@127.0.0.1:1/none');
const app = createApp({ pool });

afterAll(async () => {
  await pool.end();
});

describe('api', () => {
  it('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('returns 400 for a malformed JSON body', async () => {
    const res = await request(app)
      .post('/bookings')
      .set('Content-Type', 'application/json')
      .send('{"hotelId":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid JSON body' });
  });

  it('returns 404 for a non-UUID booking id without querying', async () => {
    const res = await request(app).get('/bookings/not-a-uuid');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Booking not found' });
  });
});
