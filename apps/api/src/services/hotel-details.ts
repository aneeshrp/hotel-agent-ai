import type { Hotel } from '@hotel-agent/mcp-hotel';
import { distanceKm, type Point } from '../lib/rank.js';

// The details use case: look up one hotel and add its distance from the centre. It owns
// HotelLookup and knows nothing about MySQL or HTTP; app.ts plugs in the real lookup.

/** Looks up one hotel by id. */
export interface HotelLookup {
  findHotelById(id: string): Promise<Hotel | null>;
}

export type HotelWithDistance = Hotel & { distanceKm: number };
export type GetHotelDetails = (id: string) => Promise<HotelWithDistance | null>;

export interface HotelDetailsDeps {
  lookup: HotelLookup;
  centre: Point;
}

/** Builds the details function. Returns null when no hotel has this id. */
export function createHotelDetails({ lookup, centre }: HotelDetailsDeps): GetHotelDetails {
  return async (id) => {
    const hotel = await lookup.findHotelById(id);
    return hotel === null ? null : { ...hotel, distanceKm: distanceKm(hotel, centre) };
  };
}
