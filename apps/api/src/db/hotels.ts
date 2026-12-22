import { HotelSchema, type Hotel } from '@hotel-agent/mcp-hotel';
import { z } from 'zod';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { HotelFilter } from '../services/hotel-search.js';

/** Columns of the `hotels` table, in the order used for inserts. */
export const HOTEL_COLUMNS = [
  'id',
  'name',
  'city',
  'price_per_night',
  'rating',
  'max_guests',
  'total_rooms',
  'phone',
  'latitude',
  'longitude',
] as const;

// mysql2 returns DECIMAL columns as strings ("51.507200") to keep precision.
const decimal = z.union([z.number(), z.string().trim().min(1)]).transform(Number);

const HotelRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  price_per_night: z.number(),
  rating: decimal,
  max_guests: z.number(),
  total_rooms: z.number(),
  phone: z.string(),
  latitude: decimal,
  longitude: decimal,
});

/** Maps a `hotels` row to a validated Hotel. Throws if the row does not fit the schema. */
export function rowToHotel(row: unknown): Hotel {
  const r = HotelRowSchema.parse(row);
  return HotelSchema.parse({
    id: r.id,
    name: r.name,
    city: r.city,
    pricePerNight: r.price_per_night,
    rating: r.rating,
    maxGuests: r.max_guests,
    totalRooms: r.total_rooms,
    phone: r.phone,
    latitude: r.latitude,
    longitude: r.longitude,
  });
}

/** Values of a Hotel in HOTEL_COLUMNS order. */
export function hotelToRowValues(hotel: Hotel): (string | number)[] {
  return [
    hotel.id,
    hotel.name,
    hotel.city,
    hotel.pricePerNight,
    hotel.rating,
    hotel.maxGuests,
    hotel.totalRooms,
    hotel.phone,
    hotel.latitude,
    hotel.longitude,
  ];
}

/** The hotel with this id, or null when there is none. */
export async function findHotelById(pool: Pool, id: string): Promise<Hotel | null> {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT * FROM hotels WHERE id = ?', [id]);
  return rows[0] === undefined ? null : rowToHotel(rows[0]);
}

/**
 * Hotels matching the filter, unordered. The city match is case-insensitive through the
 * table's utf8mb4_0900_ai_ci collation. Implements HotelFinder (services/hotel-search.ts).
 */
export async function findHotels(pool: Pool, filter: HotelFilter): Promise<Hotel[]> {
  let sql = 'SELECT * FROM hotels WHERE city = ? AND max_guests >= ?';
  const params: (string | number)[] = [filter.city, filter.guests];
  if (filter.maxPrice !== undefined) {
    sql += ' AND price_per_night <= ?';
    params.push(filter.maxPrice);
  }
  const [rows] = await pool.query<RowDataPacket[]>(sql, params);
  return rows.map(rowToHotel);
}

export async function countHotels(pool: Pool): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM hotels');
  return Number(rows[0]?.n);
}
