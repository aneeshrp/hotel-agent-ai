import { Router } from 'express';
import { z } from 'zod';
import { describeIssue } from '../lib/describe-issue.js';
import type { GetHotelDetails } from '../services/hotel-details.js';
import type { SearchHotels } from '../services/hotel-search.js';
import { PublicHotelSchema, PublicRankedHotelSchema } from './public-hotel.js';

// Digits only, then Number: rejects "", " ", "1.5", "1e3", "-1" and "0x10".
// (z.coerce.number() would turn "" and " " into 0.)
const intParam = z.string().regex(/^\d+$/, 'must be a whole number').transform(Number);

/** Query string of GET /hotels/search. Unknown params are ignored. */
export const HotelSearchQuerySchema = z
  .object({
    city: z.string().trim().min(1).max(100),
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
    guests: intParam.pipe(z.number().int().min(1)),
    maxPrice: intParam.pipe(z.number().int().min(1)).optional(),
    page: intParam.pipe(z.number().int().min(1)).default(1),
    pageSize: intParam.pipe(z.number().int().min(1).max(50)).default(10),
  })
  // ISO dates compare correctly as strings.
  .refine((q) => q.checkOut > q.checkIn, {
    path: ['checkOut'],
    message: 'checkOut must be after checkIn',
  });

export interface HotelsRouterDeps {
  searchHotels: SearchHotels;
  getHotelDetails: GetHotelDetails;
}

/**
 * HTTP layer only: parse input, call the service, map the outcome to a status code.
 * Every hotel goes out through a public schema, so no response contains a phone number.
 */
export function createHotelsRouter({ searchHotels, getHotelDetails }: HotelsRouterDeps): Router {
  const router = Router();

  router.get('/search', async (req, res) => {
    const parsed = HotelSearchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: describeIssue(parsed.error) });
      return;
    }
    // Dates are validated only; availability is not checked yet.
    const { city, guests, maxPrice, page, pageSize } = parsed.data;
    const result = await searchHotels({ city, guests, maxPrice, page, pageSize });
    res.json({ ...result, results: result.results.map((h) => PublicRankedHotelSchema.parse(h)) });
  });

  // Registered after /search, or Express would treat "search" as an id.
  router.get('/:id', async (req, res) => {
    // A non-UUID id cannot match a hotel, so skip the query.
    const id = z.uuid().safeParse(req.params.id);
    const hotel = id.success ? await getHotelDetails(id.data) : null;
    if (!hotel) {
      res.status(404).json({ error: 'Hotel not found' });
      return;
    }
    res.json(PublicHotelSchema.parse(hotel));
  });

  return router;
}
