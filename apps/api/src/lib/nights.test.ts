import { describe, expect, it } from 'vitest';
import { countNights } from './nights.js';

describe('countNights', () => {
  it.each([
    ['one night', '2027-01-10', '2027-01-11', 1],
    ['a week', '2027-01-10', '2027-01-17', 7],
    ['across a month end', '2027-01-30', '2027-02-02', 3],
    ['across a year end', '2027-12-31', '2028-01-01', 1],
    ['across a leap day', '2028-02-28', '2028-03-01', 2],
    ['across the UK spring clock change', '2027-03-27', '2027-03-29', 2],
    ['across the UK autumn clock change', '2027-10-30', '2027-11-01', 2],
  ])('%s', (_label, checkIn, checkOut, nights) => {
    expect(countNights(checkIn, checkOut)).toBe(nights);
  });
});
