import type { Hotel } from '@hotel-agent/mcp-hotel';
import { describe, expect, it, vi } from 'vitest';
import { distanceKm } from '../lib/rank.js';
import { createHotelDetails } from './hotel-details.js';

// No database: a fake lookup shows the service only adds the distance.

const centre = { latitude: 51.5, longitude: -0.12 };

const hotel: Hotel = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Hotel 1',
  city: 'City X',
  pricePerNight: 10000,
  rating: 4,
  maxGuests: 2,
  totalRooms: 10,
  phone: '+447700900000',
  latitude: 51.51,
  longitude: -0.1,
};

describe('createHotelDetails', () => {
  it('returns the hotel with its distance from the centre', async () => {
    const findHotelById = vi.fn<(id: string) => Promise<Hotel | null>>().mockResolvedValue(hotel);
    const getDetails = createHotelDetails({ lookup: { findHotelById }, centre });

    const result = await getDetails(hotel.id);

    expect(findHotelById).toHaveBeenCalledWith(hotel.id);
    expect(result).toEqual({ ...hotel, distanceKm: distanceKm(hotel, centre) });
    expect(result?.distanceKm).toBeGreaterThan(0);
  });

  it('returns null when the lookup finds nothing', async () => {
    const getDetails = createHotelDetails({
      lookup: { findHotelById: () => Promise.resolve(null) },
      centre,
    });
    expect(await getDetails(hotel.id)).toBeNull();
  });
});
