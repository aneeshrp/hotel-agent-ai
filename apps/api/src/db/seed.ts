import { HotelSchema, type Hotel } from '@hotel-agent/mcp-hotel';
import type { Pool } from 'mysql2/promise';
import { CITY_X } from '../config.js';
import { HOTEL_COLUMNS, hotelToRowValues } from './hotels.js';
import { SEED_HOTELS } from './seed-data/hotels.js';

const EARTH_RADIUS_KM = 6371;
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** The seed hotels with positions worked out from CITY_X.centre, validated. Same every call. */
export function buildSeedHotels(): Hotel[] {
  const { latitude, longitude } = CITY_X.centre;
  const cosLat = Math.cos((latitude * Math.PI) / 180);
  return SEED_HOTELS.map(({ northKm, eastKm, ...hotel }) =>
    HotelSchema.parse({
      ...hotel,
      city: CITY_X.name,
      latitude: round6(latitude + toDegrees(northKm / EARTH_RADIUS_KM)),
      longitude: round6(longitude + toDegrees(eastKm / (EARTH_RADIUS_KM * cosLat))),
    }),
  );
}

const columns = HOTEL_COLUMNS.join(', ');
const updates = HOTEL_COLUMNS.filter((c) => c !== 'id')
  .map((c) => `${c} = new.${c}`)
  .join(', ');
const UPSERT_SQL = `INSERT INTO hotels (${columns}) VALUES ? AS new ON DUPLICATE KEY UPDATE ${updates}`;

/**
 * Upserts the seed hotels by id in one transaction, so running it again leaves the same
 * hotels. Needs the hotels table (npm run migrate). Returns the number of hotels seeded.
 */
export async function seedHotels(pool: Pool): Promise<number> {
  const hotels = buildSeedHotels();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    try {
      await connection.query(UPSERT_SQL, [hotels.map(hotelToRowValues)]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } finally {
    connection.release();
  }
  return hotels.length;
}
