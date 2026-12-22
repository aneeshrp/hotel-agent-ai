import express, { type ErrorRequestHandler, type Express } from 'express';
import type { Pool } from 'mysql2/promise';
import { createBookingsRouter } from './routes/bookings.js';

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

  app.use(jsonErrors);
  return app;
}
