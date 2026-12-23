import { randomUUID } from 'node:crypto';
import { BookingSchema, CreateBookingInputSchema } from '@hotel-agent/mcp-hotel';
import { Router } from 'express';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { findBookingById, insertBooking } from '../db/bookings.js';
import { findHotelById } from '../db/hotels.js';
import { describeIssue } from '../lib/describe-issue.js';
import { countNights } from '../lib/nights.js';

export function createBookingsRouter(pool: Pool): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const parsed = CreateBookingInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: describeIssue(parsed.error) });
      return;
    }
    const input = parsed.data;

    const hotel = await findHotelById(pool, input.hotelId);
    if (!hotel) {
      res.status(404).json({ error: 'Hotel not found' });
      return;
    }
    if (input.guests > hotel.maxGuests) {
      res.status(400).json({
        error: `guests: ${input.guests} exceeds this hotel's maximum of ${hotel.maxGuests}`,
      });
      return;
    }

    const booking = BookingSchema.parse({
      ...input,
      id: randomUUID(),
      totalPrice: countNights(input.checkIn, input.checkOut) * hotel.pricePerNight,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
    await insertBooking(pool, booking);
    res.status(201).json(booking);
  });

  router.get('/:id', async (req, res) => {
    // A non-UUID id cannot match a booking, so skip the query.
    const id = z.uuid().safeParse(req.params.id);
    const booking = id.success ? await findBookingById(pool, id.data) : null;
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    res.json(booking);
  });

  return router;
}
