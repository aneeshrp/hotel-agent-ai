import { BOOKING_STATUSES, BookingSchema, type Booking } from '@hotel-agent/mcp-hotel';
import { z } from 'zod';
import type { Pool, RowDataPacket } from 'mysql2/promise';

// The pool uses timezone 'Z', so DATE and DATETIME columns arrive as UTC Date objects.
const isoDate = z.date().transform((d) => d.toISOString().slice(0, 10));
const isoDateTime = z.date().transform((d) => d.toISOString());

const BookingRowSchema = z.object({
  id: z.string(),
  hotel_id: z.string(),
  guest_name: z.string(),
  guest_email: z.string(),
  check_in: isoDate,
  check_out: isoDate,
  guests: z.number(),
  total_price: z.number(),
  status: z.enum(BOOKING_STATUSES),
  created_at: isoDateTime,
});

/** Maps a `bookings` row to a validated Booking. Throws if the row does not fit the schema. */
export function rowToBooking(row: unknown): Booking {
  const r = BookingRowSchema.parse(row);
  return BookingSchema.parse({
    id: r.id,
    hotelId: r.hotel_id,
    guestName: r.guest_name,
    guestEmail: r.guest_email,
    checkIn: r.check_in,
    checkOut: r.check_out,
    guests: r.guests,
    totalPrice: r.total_price,
    status: r.status,
    createdAt: r.created_at,
  });
}

export async function insertBooking(pool: Pool, booking: Booking): Promise<void> {
  await pool.execute(
    `INSERT INTO bookings
       (id, hotel_id, guest_name, guest_email, check_in, check_out, guests, total_price, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      booking.id,
      booking.hotelId,
      booking.guestName,
      booking.guestEmail,
      booking.checkIn,
      booking.checkOut,
      booking.guests,
      booking.totalPrice,
      booking.status,
      new Date(booking.createdAt),
    ],
  );
}

/** The booking with this id, or null when there is none. */
export async function findBookingById(pool: Pool, id: string): Promise<Booking | null> {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM bookings WHERE id = ?', [id]);
  return rows[0] === undefined ? null : rowToBooking(rows[0]);
}
