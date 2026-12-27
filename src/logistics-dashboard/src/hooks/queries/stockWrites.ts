import type { QueryClient } from '@tanstack/react-query';

export const STOCK_VIEWS = ['inventory', 'reports', 'stockMovements'];
/** After the last live update, and after the last press of a visitor who may press again. One read then serves them all: the API allows 100 requests a minute. */
const QUIET_MS = 500;
const OWN_QUIET_MS = 1_000;

interface Book { pending: number; sent: number; waiting: (() => void)[]; views: Set<string>; timer?: ReturnType<typeof setTimeout> }
const books = new WeakMap<QueryClient, Book>();
function bookOf(queryClient: QueryClient) {
  const book = books.get(queryClient) ?? { pending: 0, sent: 0, waiting: [], views: new Set<string>() };
  books.set(queryClient, book);
  return book;
}

/** Sends a movement whose result the page already shows. `send` also puts the result in the cache. */
export async function writeAhead<T>(queryClient: QueryClient, send: () => Promise<T>): Promise<T> {
  const book = bookOf(queryClient);
  book.pending += 1;
  book.sent += 1;
  try {
    return await send();
  } finally {
    book.pending -= 1;
    if (book.pending === 0) book.waiting.splice(0).forEach((go) => go());
  }
}

/** Resolves when no such movement is on its way. */
const settled = (book: Book) => (book.pending ? new Promise<void>((go) => { book.waiting.push(go); }) : Promise.resolve());

/**
 * Reads new counts between the movements, never during one. The answer to a read that overlaps one may contain it or not,
 * and there is no telling which, so the page would count it twice or not at all.
 */
export async function readBetweenWrites<T>(queryClient: QueryClient, read: () => Promise<T>): Promise<T> {
  const book = bookOf(queryClient);
  for (;;) {
    await settled(book);
    const { sent } = book;
    const answer = await read();
    if (book.sent === sent) return answer;
    await new Promise((next) => setTimeout(next, QUIET_MS));
  }
}

/** Reads these views again soon, once for everything that happens until then. The timer outlives the page: the next one can show the same views. */
export function refreshSoon(queryClient: QueryClient, views: string[], wait = QUIET_MS) {
  const book = bookOf(queryClient);
  views.forEach((view) => book.views.add(view));
  clearTimeout(book.timer);
  book.timer = setTimeout(() => void settled(book).then(() => {
    const now = [...book.views];
    book.views.clear();
    now.forEach((view) => void queryClient.cancelQueries({ queryKey: [view] })); // As below.
    now.forEach((view) => void queryClient.invalidateQueries({ queryKey: [view] }));
  }), wait);
}

/** The same after a movement on the floor. The buildings and categories are read again when they are shown next. */
export function refreshStockSoon(queryClient: QueryClient) {
  refreshSoon(queryClient, STOCK_VIEWS, OWN_QUIET_MS);
  markPlaces(queryClient);
}

/** Refreshes the cached views that depend on stock counts, in the background. */
export function invalidateStock(queryClient: QueryClient) {
  // A read that is still running may be older than the write. On a first load, the refresh below would join it.
  // On a page that is not open, its late answer would unmark the view. Cancel ignores that answer and sends nothing.
  for (const view of STOCK_VIEWS) void queryClient.cancelQueries({ queryKey: [view] });
  for (const view of STOCK_VIEWS) void queryClient.invalidateQueries({ queryKey: [view] });
  markPlaces(queryClient);
}

function markPlaces(queryClient: QueryClient) {
  // Utilization and the number of items depend on stock, but the pages that write stock only list the names.
  // Refetch on the next visit instead of once per write, to stay within the API's rate limit.
  void queryClient.invalidateQueries({ queryKey: ['warehouses'], refetchType: 'none' });
  void queryClient.invalidateQueries({ queryKey: ['categories'], refetchType: 'none' });
}

/** Query options for the lists that people check when a write gets no reply. */
export const checkedList = {
  // Offline, try and fail now. The default waits, and then "Try again" would do nothing.
  networkMode: 'always' as const,
  refetchOnReconnect: true, // Off by default in this mode.
};

/** Mutation options for every write that can change stock. */
export function stockWrite(queryClient: QueryClient) {
  return {
    // Offline, fail now. The default waits and sends an old count after reconnecting.
    networkMode: 'always' as const,
    // Refresh after failures too: a lost response does not prove that nothing was saved.
    onSettled: () => invalidateStock(queryClient),
  };
}
