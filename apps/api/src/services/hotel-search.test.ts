import type { Hotel } from '@hotel-agent/mcp-hotel';
import { describe, expect, it, vi } from 'vitest';
import type { RankedHotel } from '../lib/rank.js';
import { createHotelSearch, type HotelFilter, type HotelFinder } from './hotel-search.js';

// No database and no real ranking: fakes show the service only wires find → rank → paginate.

function hotel(n: number): Hotel {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    name: `Hotel ${n}`,
    city: 'City X',
    pricePerNight: 10000 + n,
    rating: 4,
    maxGuests: 2,
    totalRooms: 10,
    phone: '+447700900000',
    latitude: 51.5,
    longitude: -0.12,
  };
}

const found = [1, 2, 3, 4, 5].map(hotel);

/** Reverses the list so the test can tell ranked order from found order. */
const fakeRank = (hotels: readonly Hotel[]): RankedHotel[] =>
  [...hotels].reverse().map((h) => ({ ...h, score: 0.5, distanceKm: 1 }));

describe('createHotelSearch', () => {
  it('passes the filter, without paging fields, to the finder', async () => {
    const findHotels = vi.fn<(f: HotelFilter) => Promise<Hotel[]>>().mockResolvedValue([]);
    const search = createHotelSearch({ finder: { findHotels }, rank: fakeRank });

    await search({ city: 'City X', guests: 2, maxPrice: 9000, page: 3, pageSize: 5 });

    expect(findHotels).toHaveBeenCalledWith({ city: 'City X', guests: 2, maxPrice: 9000 });
  });

  it('ranks everything found, then paginates the ranked list', async () => {
    const finder: HotelFinder = { findHotels: () => Promise.resolve(found) };
    const rank = vi.fn(fakeRank);
    const search = createHotelSearch({ finder, rank });

    const result = await search({ city: 'City X', guests: 1, page: 2, pageSize: 2 });

    expect(rank).toHaveBeenCalledWith(found);
    expect(result.results.map((h) => h.name)).toEqual(['Hotel 3', 'Hotel 2']);
    expect(result).toMatchObject({ page: 2, pageSize: 2, total: 5, totalPages: 3 });
  });

  it('returns an empty page when nothing is found', async () => {
    const search = createHotelSearch({
      finder: { findHotels: () => Promise.resolve([]) },
      rank: fakeRank,
    });

    expect(await search({ city: 'Nowhere', guests: 1, page: 1, pageSize: 10 })).toEqual({
      results: [],
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
  });
});
