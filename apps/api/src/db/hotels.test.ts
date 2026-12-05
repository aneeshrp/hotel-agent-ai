import { describe, expect, it } from 'vitest';
import { rowToHotel } from './hotels.js';

const row = {
  id: '6b92fe56-034a-4a10-a898-d17bf6c2213b',
  name: 'The Larkspur',
  city: 'City X',
  price_per_night: 5000,
  rating: '4.5',
  max_guests: 2,
  total_rooms: 40,
  phone: '+447700900001',
  latitude: '51.507200',
  longitude: '-0.127600',
};

describe('rowToHotel', () => {
  it('maps snake_case columns and turns DECIMAL strings into numbers', () => {
    expect(rowToHotel(row)).toEqual({
      id: row.id,
      name: 'The Larkspur',
      city: 'City X',
      pricePerNight: 5000,
      rating: 4.5,
      maxGuests: 2,
      totalRooms: 40,
      phone: '+447700900001',
      latitude: 51.5072,
      longitude: -0.1276,
    });
  });

  it.each([{ rating: 'abc' }, { latitude: '' }, { total_rooms: 0 }, { phone: undefined }])(
    'rejects a bad row %j',
    (patch) => {
      expect(() => rowToHotel({ ...row, ...patch })).toThrow();
    },
  );
});
