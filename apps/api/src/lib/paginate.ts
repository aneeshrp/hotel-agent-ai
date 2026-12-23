/** One page of a longer list, plus what a client needs to page through the rest. */
export interface Page<T> {
  results: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/**
 * Slices `items` into 1-based page `page` of `pageSize` items. A page past the end gives
 * empty `results` with the real `total` and `totalPages`. Does not mutate the input.
 */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): Page<T> {
  const total = items.length;
  return {
    results: items.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  };
}
