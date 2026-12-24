import { describe, expect, it } from 'vitest';
import { buildSeedHotels } from '../db/seed.js';
import { PublicHotelSchema, PublicRankedHotelSchema } from './public-hotel.js';

const hotel = buildSeedHotels()[0];
if (!hotel) throw new Error('seed has no hotels');
const { phone: _phone, ...withoutPhone } = hotel;

describe('PublicHotelSchema', () => {
  it('drops phone and keeps every other field', () => {
    const parsed = PublicHotelSchema.parse({ ...hotel, distanceKm: 1.5 });
    expect(parsed).not.toHaveProperty('phone');
    expect(parsed).toEqual({ ...withoutPhone, distanceKm: 1.5 });
  });

  it('requires distanceKm', () => {
    expect(PublicHotelSchema.safeParse(hotel).success).toBe(false);
  });
});

describe('PublicRankedHotelSchema', () => {
  it('drops phone and keeps score and distance', () => {
    const parsed = PublicRankedHotelSchema.parse({ ...hotel, distanceKm: 1.5, score: 0.75 });
    expect(parsed).not.toHaveProperty('phone');
    expect(parsed).toEqual({ ...withoutPhone, distanceKm: 1.5, score: 0.75 });
  });
});
