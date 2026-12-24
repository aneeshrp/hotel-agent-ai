import express, { type ErrorRequestHandler, type Express } from 'express';
import type { Pool } from 'mysql2/promise';
import { CITY_X } from './config.js';
import { findHotelById, findHotels } from './db/hotels.js';
import { rankHotels } from './lib/rank.js';
import { createBookingsRouter } from './routes/bookings.js';
import { createHotelsRouter } from './routes/hotels.js';
import { createHotelDetails } from './services/hotel-details.js';
import { createHotelSearch } from './services/hotel-search.js';

export interface AppDeps {
  pool: Pool;
}

/** Turns body-parser failures into 400 and anything else into a 500 without details. */
const jsonErrors: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  const type = (err as { type?: unknown } | null)?.type;
  if (type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON body' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
};

export function createApp({ pool }: AppDeps): Express {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/bookings', createBookingsRouter(pool));

  // Composition root: the hotel services get MySQL and the City X centre from here.
  const searchHotels = createHotelSearch({
    finder: { findHotels: (filter) => findHotels(pool, filter) },
    rank: (hotels) => rankHotels(hotels, CITY_X.centre),
  });
  const getHotelDetails = createHotelDetails({
    lookup: { findHotelById: (id) => findHotelById(pool, id) },
    centre: CITY_X.centre,
  });
  app.use('/hotels', createHotelsRouter({ searchHotels, getHotelDetails }));

  app.use(jsonErrors);
  return app;
}
