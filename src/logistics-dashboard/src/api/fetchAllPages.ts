import type { PaginatedResponse } from '../types';

/** The API answers 400 to a larger page. */
const MAX_PAGE_SIZE = 100;

async function readOnce<T extends { id: number }>(
  getPage: (page: number, pageSize: number) => Promise<PaginatedResponse<T>>,
) {
  const rows = new Map<number, T>();
  const totals = new Set<number>();
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page++) {
    const result = await getPage(page, MAX_PAGE_SIZE);
    result.items.forEach((row) => rows.set(row.id, row));
    totals.add(result.totalCount);
    totalPages = result.totalPages;
  }
  // A row added, deleted or moved between two reads can leave another one out.
  return { rows: [...rows.values()], complete: totals.size === 1 && totals.has(rows.size) };
}

/** Reads every page, twice if the rows shift meanwhile. `complete` is false when some may still be missing. */
export async function fetchAllPages<T extends { id: number }>(
  getPage: (page: number, pageSize: number) => Promise<PaginatedResponse<T>>,
) {
  const first = await readOnce(getPage);
  return first.complete ? first : readOnce(getPage);
}
