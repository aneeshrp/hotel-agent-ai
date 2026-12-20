import type { Hotel } from '@hotel-agent/mcp-hotel';

/** A position in decimal degrees. Same shape as CITY_X.centre and the Hotel fields. */
export interface Point {
  latitude: number;
  longitude: number;
}

/** A Hotel plus its ranking score (0–1) and its raw distance from the centre in km. */
export type RankedHotel = Hotel & { score: number; distanceKm: number };

/** Weights for each factor. They sum to 1, so a score is always in [0, 1]. */
export const RANK_WEIGHTS = { rating: 0.4, price: 0.35, distance: 0.25 } as const;

const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Haversine great-circle distance between two points, in kilometres. Not rounded. */
export function distanceKm(a: Point, b: Point): number {
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);

  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  // Rounding can push h a hair above 1 for antipodal points; asin(>1) is NaN.
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(Math.min(1, h)));
}

/** Rounds to 6 decimal places, so floating-point noise cannot decide a tie. */
const roundScore = (score: number): number => Math.round(score * 1e6) / 1e6;

/**
 * Min-max normalises a value to 0–1, where 1 is best. When every hotel has the same value
 * (max === min), all get 1: nobody is worse than anyone else.
 */
function normalise(value: number, min: number, max: number, higherIsBetter: boolean): number {
  if (max === min) return 1;
  return higherIsBetter ? (value - min) / (max - min) : (max - value) / (max - min);
}

/**
 * Ranks hotels best first by a weighted score of rating, price (cheaper is better) and
 * distance from `centre` (closer is better). Ties: lower price, then lower id.
 * Does not mutate the input.
 */
export function rankHotels(hotels: readonly Hotel[], centre: Point): RankedHotel[] {
  if (hotels.length === 0) return [];

  const withDistance = hotels.map((hotel) => ({
    ...hotel,
    distanceKm: distanceKm(hotel, centre),
  }));

  const ratings = withDistance.map((h) => h.rating);
  const prices = withDistance.map((h) => h.pricePerNight);
  const distances = withDistance.map((h) => h.distanceKm);
  const [minRating, maxRating] = [Math.min(...ratings), Math.max(...ratings)];
  const [minPrice, maxPrice] = [Math.min(...prices), Math.max(...prices)];
  const [minDistance, maxDistance] = [Math.min(...distances), Math.max(...distances)];

  const scored = withDistance.map((h) => {
    const raw =
      RANK_WEIGHTS.rating * normalise(h.rating, minRating, maxRating, true) +
      RANK_WEIGHTS.price * normalise(h.pricePerNight, minPrice, maxPrice, false) +
      RANK_WEIGHTS.distance * normalise(h.distanceKm, minDistance, maxDistance, false);
    return { ...h, score: roundScore(raw) };
  });

  return scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.pricePerNight - b.pricePerNight ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
