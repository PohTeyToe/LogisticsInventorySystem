import type { QueryClient } from '@tanstack/react-query';
import type { InventoryItem, ValuationReport, LowStockAlert, PaginatedResponse, StockMovement } from '../../types';

export const STOCK_VIEWS = ['inventory', 'reports', 'stockMovements'];
const ALL_ITEMS = ['inventory', 'all-items'];
const VALUATION = ['reports', 'valuation'];
const LOW_STOCK = ['reports', 'low-stock', undefined];
type AllItems = { rows: InventoryItem[]; complete: boolean };

// The API allows 100 requests a minute for all tabs of a visitor together, and holds back the rest until the minute is over.
/** A change from somewhere else is read when it has been quiet this long, */
const QUIET_MS = 500;
/** but not longer after the first one than this, */
const PATIENCE_MS = 2_000;
/** and not sooner after the last read, or later when the news does not stop. */
const GAP_MS = 4_000;
const BUSY_GAP_MS = 12_000;
/** The page shows its own changes by itself. It checks them once, when the visitor has stopped, */
const OWN_QUIET_MS = 3_000;
/** or after this long when they go on. */
const OWN_PATIENCE_MS = 12_000;

interface Wish { views: string[]; own: boolean; mine?: () => boolean }
interface Book {
  pending: number; sent: number; waiting: (() => void)[];
  wishes: Wish[]; timer?: ReturnType<typeof setTimeout>; lastRead: number; gap: number;
  ownSince?: number; ownAt?: number; otherSince?: number; otherAt?: number;
  /** What this page has just written, by the names that the live updates give it. */
  marks: Map<string, number>;
}
const books = new WeakMap<QueryClient, Book>();
function bookOf(queryClient: QueryClient) {
  const book: Book = books.get(queryClient) ?? { pending: 0, sent: 0, waiting: [], wishes: [], lastRead: -Infinity, gap: GAP_MS, marks: new Map() };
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

/** Remembers a write of this page, so that the live update about it is not taken for news. */
export function markOwn(queryClient: QueryClient, name: string) {
  const { marks } = bookOf(queryClient);
  marks.set(name, Date.now());
  marks.forEach((at, old) => { if (Date.now() - at > 15_000) marks.delete(old); });
}
/** Once for each write: the same name can come again from somewhere else. */
const isOwn = (queryClient: QueryClient, name: string) => bookOf(queryClient).marks.delete(name);

/**
 * Reads these views again soon, once for everything that happens until then. `name` is what a live update is about: it is
 * dropped when this page did it. The timer outlives the page, because the next one can show the same views.
 */
export function refreshSoon(queryClient: QueryClient, views: string[], { own = false, name }: { own?: boolean; name?: string } = {}) {
  const book = bookOf(queryClient);
  const now = Date.now();
  book.wishes.push({ views, own, mine: name === undefined ? undefined : () => isOwn(queryClient, name) });
  if (own) {
    book.ownSince ??= now;
    book.ownAt = Math.min(now + OWN_QUIET_MS, book.ownSince + OWN_PATIENCE_MS);
  } else {
    book.otherSince ??= now;
    book.otherAt = Math.max(Math.min(now + QUIET_MS, book.otherSince + PATIENCE_MS), book.lastRead + book.gap);
  }
  arm(queryClient, book);
}

function arm(queryClient: QueryClient, book: Book) {
  clearTimeout(book.timer);
  const at = Math.min(book.ownAt ?? Infinity, book.otherAt ?? Infinity);
  if (at < Infinity) book.timer = setTimeout(() => void settled(book).then(() => readWishes(queryClient, book)), Math.max(0, at - Date.now()));
}

function readWishes(queryClient: QueryClient, book: Book) {
  const now = Date.now();
  if (book.otherAt !== undefined && book.otherAt <= now) {
    book.wishes = book.wishes.filter((wish) => !wish.mine?.()); // By now the answers to the page's own writes have come.
    book.otherAt = book.otherSince = undefined;
    // Only news about itself. Its own check can wait until the visitor has stopped.
    if (book.wishes.every((wish) => wish.own) && (book.ownAt ?? 0) > now) { arm(queryClient, book); return; }
  } else if ((book.ownAt ?? Infinity) > now) { arm(queryClient, book); return; }
  const views = new Set(book.wishes.flatMap((wish) => wish.views));
  book.wishes = [];
  book.ownAt = book.ownSince = book.otherAt = book.otherSince = undefined;
  if (!views.size) return;
  book.gap = now - book.lastRead < BUSY_GAP_MS + PATIENCE_MS ? BUSY_GAP_MS : GAP_MS;
  book.lastRead = now;
  // Where the page has the whole stock, that one read brings the reports too: see `showReports`.
  const follow = views.has('inventory') && [VALUATION, LOW_STOCK].every((report) => queryClient.getQueryData(report)) && !!wholeStock(queryClient)?.isActive();
  if (follow) views.delete('reports');
  views.forEach((view) => void queryClient.cancelQueries({ queryKey: [view] })); // As below.
  views.forEach((view) => {
    const read = queryClient.invalidateQueries({ queryKey: [view] });
    // It brings nothing when it fails, misses products, or is broken off because the visitor leaves the page.
    if (follow && view === 'inventory') void read.then(() => {
      const stock = wholeStock(queryClient);
      if (book.lastRead === now && (!stock || stock.state.isInvalidated)) void queryClient.invalidateQueries({ queryKey: ['reports'] });
    });
  });
}

const isWhole = (all: AllItems | undefined) => !!all?.complete && all.rows.length > 0;
/** The stock in the cache, if it has every product. */
function wholeStock(queryClient: QueryClient) {
  const stock = queryClient.getQueryCache().find({ queryKey: ALL_ITEMS });
  return stock && isWhole(stock.state.data as AllItems | undefined) ? stock : undefined;
}

/**
 * Works the reports out from the stock, as the API does. That saves two reads after every change. Nothing is taken from the
 * old report except the order of the groups, so that new, deleted and moved products count too.
 */
export function showReports(queryClient: QueryClient, all: AllItems | undefined) {
  const report = queryClient.getQueryData<ValuationReport>(VALUATION);
  if (!all || !report || !isWhole(all)) return;
  const value = (rows: InventoryItem[]) => Math.round(rows.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0) * 100) / 100;
  const groups = (nameOf: (item: InventoryItem) => string, shown: string[]) => [...new Set([...shown, ...all.rows.map(nameOf)])]
    .map((name) => ({ name, rows: all.rows.filter((i) => nameOf(i) === name) }))
    .filter(({ rows }) => rows.length)
    .map(({ name, rows }) => ({ name, itemCount: rows.length, totalValue: value(rows) }));
  queryClient.setQueryData<ValuationReport>(VALUATION, {
    totalItems: all.rows.length,
    totalQuantity: all.rows.reduce((sum, i) => sum + i.quantity, 0),
    totalValue: value(all.rows),
    categoryBreakdown: groups((i) => i.categoryName ?? 'Uncategorized', report.categoryBreakdown.map((c) => c.categoryName)).map(({ name, ...sums }) => ({ categoryName: name, ...sums })),
    warehouseBreakdown: groups((i) => i.warehouseName ?? 'Unassigned', report.warehouseBreakdown.map((w) => w.warehouseName)).map(({ name, ...sums }) => ({ warehouseName: name, ...sums })),
  });
  if (!queryClient.getQueryData(LOW_STOCK)) return;
  queryClient.setQueryData<LowStockAlert[]>(LOW_STOCK, all.rows
    .filter((i) => i.quantity <= i.reorderLevel)
    .sort((a, b) => a.quantity - b.quantity)
    .map((i) => ({ itemId: i.id, sku: i.sku, name: i.name, currentQuantity: i.quantity, reorderLevel: i.reorderLevel, categoryName: i.categoryName, warehouseName: i.warehouseName })));
}

/** Changes products wherever they are shown, with what the API has just confirmed. */
export function showItems(queryClient: QueryClient, change: (item: InventoryItem) => InventoryItem) {
  queryClient.setQueriesData<PaginatedResponse<InventoryItem>>({ queryKey: ['inventory', 'list'] }, (list) => list && { ...list, items: list.items.map(change) });
  // Stock from an earlier page that is due to be read again stays due. A change would mark it, and its reports, as current.
  const stock = queryClient.getQueryCache().find({ queryKey: ALL_ITEMS });
  if (!stock || (stock.state.isInvalidated && !stock.isActive())) return;
  showReports(queryClient, queryClient.setQueryData<AllItems>(ALL_ITEMS, (all) => all && { ...all, rows: all.rows.map(change) }));
}

/** Puts a movement that the API has just recorded at the top of the lists that would have it. */
export function showMovement(queryClient: QueryClient, movement: StockMovement | undefined) {
  if (!movement?.id) return;
  markOwn(queryClient, `movement ${movement.id}`);
  for (const [key, list] of queryClient.getQueriesData<StockMovement[]>({ queryKey: ['stockMovements', 'list'] })) {
    const asked = key[2] as { itemId?: number; type?: string; limit?: number } | undefined;
    if (!list || asked?.itemId || (asked?.type && asked.type !== movement.type) || list.some((row) => row.id === movement.id)) continue;
    queryClient.setQueryData(key, [movement, ...list].slice(0, asked?.limit ?? 50));
  }
}

/** Refreshes the cached views that depend on stock counts, in the background. */
export function invalidateStock(queryClient: QueryClient) {
  // A read that is still running may be older than the write. On a first load, the refresh below would join it.
  // On a page that is not open, its late answer would unmark the view. Cancel ignores that answer and sends nothing.
  for (const view of STOCK_VIEWS) void queryClient.cancelQueries({ queryKey: [view] });
  for (const view of STOCK_VIEWS) void queryClient.invalidateQueries({ queryKey: [view] });
  markPlaces(queryClient);
  void queryClient.invalidateQueries({ queryKey: ['categories'], refetchType: 'none' }); // They count their items.
}

/**
 * How full the buildings are depends on stock, but the pages that write stock work that out or only list the names. So
 * they are read again on the next visit instead of once per write, to stay within the API's rate limit.
 */
export function markPlaces(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ['warehouses'], refetchType: 'none' });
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
