import { describe, expect, it } from 'vitest';
import { BookingSchema, CreateBookingInputSchema } from './booking.js';

const input = {
  hotelId: '6b92fe56-034a-4a10-a898-d17bf6c2213b',
  guestName: 'Ada Guest',
  guestEmail: 'ada@example.com',
  checkIn: '2027-01-10',
  checkOut: '2027-01-12',
  guests: 2,
};

const booking = {
  ...input,
  id: '0c5d4c1e-8b1a-4f3e-9a51-3c1f6f0d2b7a',
  totalPrice: 10000,
  status: 'pending',
  createdAt: '2026-12-20T10:15:30.123Z',
};

describe('BookingSchema', () => {
  it('accepts a valid booking', () => {
    expect(BookingSchema.parse(booking)).toEqual(booking);
  });

  it.each([
    { status: 'paid' },
    { totalPrice: 100.5 },
    { totalPrice: 0 },
    { checkIn: '2027-02-30' },
    { checkIn: '10/01/2027' },
    { createdAt: '2026-12-20' },
    { guests: 0 },
    { guestEmail: 'not-an-email' },
  ])('rejects %j', (patch) => {
    expect(BookingSchema.safeParse({ ...booking, ...patch }).success).toBe(false);
  });
});

describe('CreateBookingInputSchema', () => {
  it('accepts valid input', () => {
    expect(CreateBookingInputSchema.parse(input)).toEqual(input);
  });

  it('trims the guest name', () => {
    expect(CreateBookingInputSchema.parse({ ...input, guestName: '  Ada  ' }).guestName).toBe(
      'Ada',
    );
  });

  it.each([{ totalPrice: 1 }, { status: 'confirmed' }, { id: booking.id }])(
    'rejects the server-set key %j',
    (extra) => {
      expect(CreateBookingInputSchema.safeParse({ ...input, ...extra }).success).toBe(false);
    },
  );

  it.each([
    ['equal to', '2027-01-10'],
    ['before', '2027-01-09'],
  ])('rejects checkOut %s checkIn', (_label, checkOut) => {
    const result = CreateBookingInputSchema.safeParse({ ...input, checkOut });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['checkOut']);
  });
});
