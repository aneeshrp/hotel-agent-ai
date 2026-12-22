import { z } from 'zod';

export const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled'] as const;

const bookingFields = {
  hotelId: z.uuid(),
  guestName: z.string().trim().min(1).max(255),
  guestEmail: z.email().max(254),
  /** ISO date, YYYY-MM-DD. */
  checkIn: z.iso.date(),
  /** ISO date, YYYY-MM-DD. Always after checkIn. */
  checkOut: z.iso.date(),
  guests: z.number().int().min(1),
};

// ISO dates sort the same as strings, so a string comparison is enough.
const checkOutAfterCheckIn = (b: { checkIn: string; checkOut: string }): boolean =>
  b.checkOut > b.checkIn;
const datesOrderError = { path: ['checkOut'], message: 'checkOut must be after checkIn' };

/** A stored booking. */
export const BookingSchema = z
  .object({
    id: z.uuid(),
    ...bookingFields,
    /** Integer pennies, GBP. */
    totalPrice: z.number().int().positive(),
    status: z.enum(BOOKING_STATUSES),
    /** UTC timestamp, e.g. 2026-12-20T10:15:30.123Z. */
    createdAt: z.iso.datetime(),
  })
  .refine(checkOutAfterCheckIn, datesOrderError);

export type Booking = z.infer<typeof BookingSchema>;
export type BookingStatus = Booking['status'];

/** Body of POST /bookings. Unknown keys (e.g. totalPrice, status) are rejected. */
export const CreateBookingInputSchema = z
  .strictObject(bookingFields)
  .refine(checkOutAfterCheckIn, datesOrderError);

export type CreateBookingInput = z.infer<typeof CreateBookingInputSchema>;
