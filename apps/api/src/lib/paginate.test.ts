import { describe, expect, it } from 'vitest';
import { paginate } from './paginate.js';

const items = [1, 2, 3, 4, 5, 6, 7];

describe('paginate', () => {
  it('returns the first page', () => {
    expect(paginate(items, 1, 3)).toEqual({
      results: [1, 2, 3],
      page: 1,
      pageSize: 3,
      total: 7,
      totalPages: 3,
    });
  });

  it('returns a middle page', () => {
    expect(paginate(items, 2, 3).results).toEqual([4, 5, 6]);
  });

  it('returns a partial last page', () => {
    expect(paginate(items, 3, 3).results).toEqual([7]);
  });

  it('returns no results past the end, keeping total and totalPages', () => {
    expect(paginate(items, 4, 3)).toMatchObject({ results: [], total: 7, totalPages: 3 });
  });

  it('gives totalPages 0 for an empty list', () => {
    expect(paginate([], 1, 10)).toEqual({
      results: [],
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
  });

  it('does not mutate the input', () => {
    const copy = [...items];
    paginate(items, 2, 3);
    expect(items).toEqual(copy);
  });
});
