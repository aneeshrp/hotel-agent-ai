import { HotelSchema } from '@hotel-agent/mcp-hotel';
import { z } from 'zod';

// The HTTP response contract for hotels. An allowlist: zod strips keys it does not list,
// so parsing a full Hotel drops `phone`, and any field added to Hotel later stays private
// until it is added here on purpose. Calls go through placeCall by hotel id, never by number.

/** A hotel as the API returns it: every Hotel field except phone, plus distance. */
export const PublicHotelSchema = HotelSchema.omit({ phone: true }).extend({
  /** Great-circle distance from the City X centre, km, not rounded. */
  distanceKm: z.number().nonnegative(),
});
export type PublicHotel = z.infer<typeof PublicHotelSchema>;

/** A search result: a public hotel plus its ranking score (0–1). */
export const PublicRankedHotelSchema = PublicHotelSchema.extend({
  score: z.number().min(0).max(1),
});
export type PublicRankedHotel = z.infer<typeof PublicRankedHotelSchema>;
