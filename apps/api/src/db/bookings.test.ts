import { describe, expect, it } from 'vitest';
import { rowToBooking } from './bookings.js';

const row = {
  id: '0c5d4c1e-8b1a-4f3e-9a51-3c1f6f0d2b7a',
  hotel_id: '6b92fe56-034a-4a10-a898-d17bf6c2213b',
  guest_name: 'Ada Guest',
  guest_email: 'ada@example.com',
  check_in: new Date('2027-01-10T00:00:00Z'),
  check_out: new Date('2027-01-12T00:00:00Z'),
  guests: 2,
  total_price: 10000,
  status: 'pending',
  created_at: new Date('2026-12-20T10:15:30.123Z'),
};

describe('rowToBooking', () => {
  it('maps snake_case columns and turns Date values into ISO strings', () => {
    expect(rowToBooking(row)).toEqual({
      id: row.id,
      hotelId: row.hotel_id,
      guestName: 'Ada Guest',
      guestEmail: 'ada@example.com',
      checkIn: '2027-01-10',
      checkOut: '2027-01-12',
      guests: 2,
      totalPrice: 10000,
      status: 'pending',
      createdAt: '2026-12-20T10:15:30.123Z',
    });
  });

  it.each([
    { status: 'paid' },
    { check_in: '2027-01-10' },
    { total_price: 0 },
    { guest_email: undefined },
  ])('rejects a bad row %j', (patch) => {
    expect(() => rowToBooking({ ...row, ...patch })).toThrow();
  });
});
