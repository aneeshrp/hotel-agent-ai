import type { Hotel } from '@hotel-agent/mcp-hotel';
import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_X } from '../config.js';
import { buildSeedHotels } from '../db/seed.js';
import { distanceKm, RANK_WEIGHTS, rankHotels, type Point, type RankedHotel } from './rank.js';

const ONE_DEGREE_KM = (6371 * Math.PI) / 180; // ≈ 111.195
const ORIGIN: Point = { latitude: 0, longitude: 0 };

const point = (latitude: number, longitude: number): Point => ({ latitude, longitude });

/** UUID-shaped id whose last digits are n, so ids sort in the order of n. */
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A valid hotel at ORIGIN; override only the fields a test cares about. */
function makeHotel(n: number, overrides: Partial<Hotel> = {}): Hotel {
  return {
    id: idFor(n),
    name: `Test Hotel ${n}`,
    city: 'City X',
    pricePerNight: 10000,
    rating: 4.0,
    maxGuests: 2,
    totalRooms: 20,
    phone: `+447700900${String(n).padStart(3, '0')}`,
    latitude: 0,
    longitude: 0,
    ...overrides,
  };
}

const ids = (ranked: readonly Hotel[]): string[] => ranked.map((h) => h.id);
const decimalPlaces = (n: number): number => (String(n).split('.')[1] ?? '').length;

describe('distanceKm', () => {
  it('is 0 for the same point', () => {
    expect(distanceKm(CITY_X.centre, CITY_X.centre)).toBe(0);
  });

  it('is 6371 × π / 180 km for 1° of latitude along a meridian', () => {
    expect(distanceKm(ORIGIN, point(1, 0))).toBeCloseTo(ONE_DEGREE_KM, 6);
  });

  it('is the same for 1° of longitude on the equator', () => {
    expect(distanceKm(ORIGIN, point(0, 1))).toBeCloseTo(ONE_DEGREE_KM, 6);
  });

  it('is π × 6371 km for antipodal points (and does not return NaN)', () => {
    expect(distanceKm(ORIGIN, point(0, 180))).toBeCloseTo(Math.PI * 6371, 6);
    expect(distanceKm(point(90, 0), point(-90, 0))).toBeCloseTo(Math.PI * 6371, 6);
  });

  it('is symmetric', () => {
    const nearby = point(CITY_X.centre.latitude + 0.027, CITY_X.centre.longitude + 0.01);
    const there = distanceKm(CITY_X.centre, nearby);
    expect(there).toBeGreaterThan(2);
    expect(there).toBeLessThan(4);
    expect(distanceKm(nearby, CITY_X.centre)).toBeCloseTo(there, 9);
  });

  it('takes the short way across the antimeridian', () => {
    expect(distanceKm(point(0, 179.5), point(0, -179.5))).toBeCloseTo(ONE_DEGREE_KM, 6);
  });
});

describe('RANK_WEIGHTS', () => {
  it('has the agreed weights, which sum to 1', () => {
    expect(RANK_WEIGHTS).toEqual({ rating: 0.4, price: 0.35, distance: 0.25 });
    expect(RANK_WEIGHTS.rating + RANK_WEIGHTS.price + RANK_WEIGHTS.distance).toBeCloseTo(1, 12);
  });
});

describe('rankHotels', () => {
  it('returns [] for an empty list', () => {
    expect(rankHotels([], ORIGIN)).toEqual([]);
  });

  it('gives a single hotel score 1 and its raw distance in km', () => {
    const hotel = makeHotel(1, { latitude: 1, longitude: 0 });

    const [ranked, ...rest] = rankHotels([hotel], ORIGIN);

    expect(rest).toEqual([]);
    expect(ranked?.score).toBe(1);
    expect(ranked?.distanceKm).toBeCloseTo(ONE_DEGREE_KM, 6);
  });

  it('keeps every Hotel field and adds score and distanceKm', () => {
    const hotel = makeHotel(1, { longitude: 0.01 });

    const [ranked] = rankHotels([hotel], ORIGIN);

    expect(ranked).toEqual({
      ...hotel,
      score: expect.any(Number) as number,
      distanceKm: expect.any(Number) as number,
    });
  });

  it('scores 1 for best on every factor and 0 for worst on every factor', () => {
    const worst = makeHotel(1, { rating: 3.0, pricePerNight: 20000, longitude: 0.02 });
    const best = makeHotel(2, { rating: 5.0, pricePerNight: 5000, longitude: 0 });

    const ranked = rankHotels([worst, best], ORIGIN);

    expect(ids(ranked)).toEqual([best.id, worst.id]);
    expect(ranked.map((h) => h.score)).toEqual([1, 0]);
  });

  describe('each factor on its own (the other two equal)', () => {
    it('higher rating ranks first; the margin is the rating weight', () => {
      const lower = makeHotel(1, { rating: 3.5 });
      const higher = makeHotel(2, { rating: 4.5 });

      const ranked = rankHotels([lower, higher], ORIGIN);

      expect(ids(ranked)).toEqual([higher.id, lower.id]);
      expect(ranked.map((h) => h.score)).toEqual([1, 0.6]);
    });

    it('lower price ranks first; the margin is the price weight', () => {
      const dearer = makeHotel(1, { pricePerNight: 15000 });
      const cheaper = makeHotel(2, { pricePerNight: 9000 });

      const ranked = rankHotels([dearer, cheaper], ORIGIN);

      expect(ids(ranked)).toEqual([cheaper.id, dearer.id]);
      expect(ranked.map((h) => h.score)).toEqual([1, 0.65]);
    });

    it('closer ranks first; the margin is the distance weight', () => {
      const farther = makeHotel(1, { longitude: 0.03 });
      const closer = makeHotel(2, { longitude: 0.01 });

      const ranked = rankHotels([farther, closer], ORIGIN);

      expect(ids(ranked)).toEqual([closer.id, farther.id]);
      expect(ranked.map((h) => h.score)).toEqual([1, 0.75]);
    });
  });

  it('combines the weighted factors (hand-computed scores)', () => {
    // On the equator, distance grows linearly with longitude, so the normalised
    // distances are 0, 0.5 and 1.
    //            rating  price   distance   score
    // A          1       0       0          0.4
    // B          0.5     1       0.5        0.2 + 0.35 + 0.125 = 0.675
    // C          0       0.5     1          0.175 + 0.25 = 0.425
    const a = makeHotel(1, { rating: 5.0, pricePerNight: 20000, longitude: 0.02 });
    const b = makeHotel(2, { rating: 4.0, pricePerNight: 10000, longitude: 0.01 });
    const c = makeHotel(3, { rating: 3.0, pricePerNight: 15000, longitude: 0 });

    const ranked = rankHotels([a, b, c], ORIGIN);

    expect(ids(ranked)).toEqual([b.id, c.id, a.id]);
    expect(ranked[0]?.score).toBeCloseTo(0.675, 6);
    expect(ranked[1]?.score).toBeCloseTo(0.425, 6);
    expect(ranked[2]?.score).toBeCloseTo(0.4, 6);
  });

  it('breaks a score tie by lower price', () => {
    // dearer: rating 1, price 0, distance 0           → 0.4
    // cheaper: rating 0, price 1, distance 0.2        → 0.35 + 0.05 = 0.4
    // anchor (sets the closest distance): 0, 0, 1     → 0.25
    const dearer = makeHotel(1, { rating: 5.0, pricePerNight: 20000, longitude: 0.05 });
    const cheaper = makeHotel(2, { rating: 3.0, pricePerNight: 10000, longitude: 0.04 });
    const anchor = makeHotel(3, { rating: 3.0, pricePerNight: 20000, longitude: 0 });

    const ranked = rankHotels([dearer, anchor, cheaper], ORIGIN);

    expect(ids(ranked)).toEqual([cheaper.id, dearer.id, anchor.id]);
    expect(ranked[0]?.score).toBe(ranked[1]?.score);
  });

  it('breaks a score and price tie by lower id', () => {
    const other = makeHotel(1, { rating: 3.0 });
    const twinB = makeHotel(3, { rating: 5.0 });
    const twinA = makeHotel(2, { rating: 5.0 });

    const ranked = rankHotels([other, twinB, twinA], ORIGIN);

    expect(ids(ranked)).toEqual([twinA.id, twinB.id, other.id]);
  });

  it('compares ids by plain string order, not locale order', () => {
    // In code-unit order 'Z' (0x5A) < 'a' (0x61); localeCompare puts 'a' first.
    const lower = makeHotel(1, { id: 'a-hotel' });
    const upper = makeHotel(2, { id: 'Z-hotel' });

    expect(ids(rankHotels([lower, upper], ORIGIN))).toEqual(['Z-hotel', 'a-hotel']);
  });

  it('rounds scores to at most 6 decimal places', () => {
    // Distances 0, 1/3 and 1 of the range give repeating decimals before rounding.
    const hotels = [
      makeHotel(1, { rating: 3.3, pricePerNight: 7000, longitude: 0 }),
      makeHotel(2, { rating: 4.1, pricePerNight: 9100, longitude: 0.01 }),
      makeHotel(3, { rating: 4.9, pricePerNight: 13300, longitude: 0.03 }),
    ];

    for (const { score } of rankHotels(hotels, ORIGIN)) {
      expect(decimalPlaces(score)).toBeLessThanOrEqual(6);
      expect(Math.round(score * 1e6) / 1e6).toBe(score);
    }
  });

  it('treats scores that differ only by floating-point noise as tied', () => {
    // The tie case again, but at City X: the raw distance factor for `cheaper` is
    // 0.2 only up to rounding noise, so without rounding the order could flip.
    const { latitude, longitude } = CITY_X.centre;
    const dearer = makeHotel(1, {
      rating: 5.0,
      pricePerNight: 20000,
      latitude: latitude + 0.05,
      longitude,
    });
    const cheaper = makeHotel(2, {
      rating: 3.0,
      pricePerNight: 10000,
      latitude: latitude + 0.04,
      longitude,
    });
    const anchor = makeHotel(3, { rating: 3.0, pricePerNight: 20000, latitude, longitude });

    const ranked = rankHotels([dearer, anchor, cheaper], CITY_X.centre);

    expect(ids(ranked)).toEqual([cheaper.id, dearer.id, anchor.id]);
    expect(ranked[0]?.score).toBe(0.4);
    expect(ranked[1]?.score).toBe(0.4);
  });

  it('scores every hotel 1 when they differ only by id, ordered by id', () => {
    const hotels = [makeHotel(3), makeHotel(1), makeHotel(2)];

    const ranked = rankHotels(hotels, ORIGIN);

    expect(ids(ranked)).toEqual([idFor(1), idFor(2), idFor(3)]);
    expect(ranked.every((h) => h.score === 1)).toBe(true);
  });

  it('does not mutate the input array or its hotels', () => {
    const hotels = [
      makeHotel(1, { rating: 3.0, longitude: 0.02 }),
      makeHotel(2, { rating: 5.0, longitude: 0.01 }),
    ];
    const before = structuredClone(hotels);
    // Frozen objects throw on write in strict mode (ES modules are strict).
    const frozen = Object.freeze(hotels.map((h) => Object.freeze(h)));

    const ranked = rankHotels(frozen, ORIGIN);

    expect(hotels).toEqual(before);
    expect(ranked).not.toBe(frozen);
    expect(ranked[0]).not.toBe(hotels[1]);
  });

  describe('with the 30 seed hotels around the City X centre', () => {
    let ranked: RankedHotel[] = [];
    beforeAll(() => {
      ranked = rankHotels(buildSeedHotels(), CITY_X.centre);
    });

    it('returns all 30', () => {
      expect(ranked).toHaveLength(30);
      expect(new Set(ids(ranked)).size).toBe(30);
    });

    it('gives every score in [0, 1]', () => {
      for (const { score } of ranked) {
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(1);
      }
    });

    it('is sorted by score, then price, then id', () => {
      for (let i = 1; i < ranked.length; i++) {
        const prev = ranked[i - 1]!;
        const curr = ranked[i]!;
        expect(prev.score).toBeGreaterThanOrEqual(curr.score);
        if (prev.score === curr.score) {
          expect(prev.pricePerNight).toBeLessThanOrEqual(curr.pricePerNight);
          if (prev.pricePerNight === curr.pricePerNight) {
            expect(prev.id < curr.id).toBe(true);
          }
        }
      }
    });

    it('sets distanceKm to the raw distance from the centre', () => {
      for (const hotel of ranked) {
        expect(hotel.distanceKm).toBeCloseTo(distanceKm(hotel, CITY_X.centre), 9);
      }
    });
  });
});
