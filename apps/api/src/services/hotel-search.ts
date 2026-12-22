import type { Hotel } from '@hotel-agent/mcp-hotel';
import type { RankedHotel } from '../lib/rank.js';
import { paginate, type Page } from '../lib/paginate.js';

// The search use case: find → rank → paginate. It owns the interfaces below and knows
// nothing about MySQL or HTTP; app.ts plugs in the real implementations.

/** Which hotels to consider. City match is case-insensitive. */
export interface HotelFilter {
  city: string;
  guests: number;
  /** Integer pennies, GBP. */
  maxPrice?: number;
}

/** Returns every hotel matching the filter, in any order. */
export interface HotelFinder {
  findHotels(filter: HotelFilter): Promise<Hotel[]>;
}

/** Orders hotels best first. */
export type Ranker = (hotels: readonly Hotel[]) => RankedHotel[];

export type SearchHotelsInput = HotelFilter & { page: number; pageSize: number };
export type HotelSearchResult = Page<RankedHotel>;
export type SearchHotels = (input: SearchHotelsInput) => Promise<HotelSearchResult>;

export interface HotelSearchDeps {
  finder: HotelFinder;
  rank: Ranker;
}

/**
 * Builds the search function. Ranking runs on the whole filtered set before paging,
 * because each hotel's score is relative to the others.
 */
export function createHotelSearch({ finder, rank }: HotelSearchDeps): SearchHotels {
  return async ({ page, pageSize, ...filter }) => {
    const hotels = await finder.findHotels(filter);
    return paginate(rank(hotels), page, pageSize);
  };
}
