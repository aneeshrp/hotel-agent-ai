import { Router } from 'express';
import { z } from 'zod';
import { describeIssue } from '../lib/describe-issue.js';
import type { SearchHotels } from '../services/hotel-search.js';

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

/** HTTP layer only: parse the query, call the search, map the outcome to a status code. */
export function createHotelsRouter(searchHotels: SearchHotels): Router {
  const router = Router();

  router.get('/search', async (req, res) => {
    const parsed = HotelSearchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: describeIssue(parsed.error) });
      return;
    }
    // Dates are validated only; availability is not checked yet.
    const { city, guests, maxPrice, page, pageSize } = parsed.data;
    res.json(await searchHotels({ city, guests, maxPrice, page, pageSize }));
  });

  return router;
}
