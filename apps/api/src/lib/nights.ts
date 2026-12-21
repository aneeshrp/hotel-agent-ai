const MS_PER_DAY = 24 * 60 * 60 * 1000;

function utcMidnight(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year ?? NaN, (month ?? NaN) - 1, day ?? NaN);
}

/**
 * Whole nights between two ISO dates (YYYY-MM-DD). Computed in UTC so a daylight-saving
 * change cannot add or lose an hour. Negative when checkOut is before checkIn.
 */
export function countNights(checkIn: string, checkOut: string): number {
  return Math.round((utcMidnight(checkOut) - utcMidnight(checkIn)) / MS_PER_DAY);
}
