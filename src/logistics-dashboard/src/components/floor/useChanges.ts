import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { PurchaseOrder } from '../../types';

/**
 * What a pull has done, and how it is taken back. `saved` and `back` resolve to what went wrong, or to nothing. When the
 * way back is `lost`, nobody knows whether it was saved, and a second one could do it twice.
 */
export interface Change {
  key: number;
  itemId: number;
  /** The same thing while it is on its way, and once it is true. */
  doing: string;
  done: string;
  undoing: string;
  state: 'saving' | 'saved' | 'undoing';
  saved: Promise<string>;
  back: () => Promise<{ problem: string; lost?: boolean }>;
  /** Units that it orders. Nothing when it took some. */
  ordering?: number;
  /** By a hand on the stack, and not by a button that has another one in its place now. */
  pulled?: boolean;
  /** The order that it placed, once there is one. */
  orderId?: number;
}
export interface Failure { key: number; text: string; /** The order that got stuck, and can go on from there. */ orderId?: number }
interface Book {
  changes: Change[];
  failures: Failure[];
  /** Orders that are being received at this moment. */
  receiving: number[];
  /** What was delivered last. Until that has been read, nothing else asks to be received. */
  arrived?: { itemId: number; units: number };
  /** Orders that were placed from the floor, see `mark`. */
  own: string[];
}

const MOST = 20;
/** They are still outlined on the floor after a reload. */
const OWN_KEY = 'logistics-own-orders';
/** By the time too, because the numbers start again with a new copy of the data. The server cuts the seconds differently each time. */
const mark = (order: PurchaseOrder) => `${order.id} ${order.orderDate.slice(0, 16)}`;
const begin = (): Book => {
  let own: string[] = [];
  try { own = JSON.parse(sessionStorage.getItem(OWN_KEY) ?? '[]'); } catch { /* Then there is no outline. */ }
  return { changes: [], failures: [], receiving: [], own };
};
/**
 * By the cache of the visitor, so that they are still there after another pull and after a look at another page, and gone
 * with the sign-in.
 */
const books = new WeakMap<QueryClient, { now: Book; listeners: Set<() => void> }>();
const bookOf = (queryClient: QueryClient) => {
  const book = books.get(queryClient) ?? { now: begin(), listeners: new Set<() => void>() };
  books.set(queryClient, book);
  return book;
};
let keys = 0;

/** A reload in the middle of a save would leave open whether it arrived. */
const stay = (e: BeforeUnloadEvent) => e.preventDefault();

/** The changes that can be taken back, the latest first, and what went wrong until somebody has seen it. */
export function useChanges() {
  const queryClient = useQueryClient();
  const book = useSyncExternalStore(
    useCallback((onChange) => { const { listeners } = bookOf(queryClient); listeners.add(onChange); return () => listeners.delete(onChange); }, [queryClient]),
    () => bookOf(queryClient).now,
  );
  const write = useCallback((next: (now: Book) => Book) => {
    const all = bookOf(queryClient);
    all.now = next(all.now);
    if (all.now.receiving.length || all.now.changes.some((c) => c.state !== 'saved')) window.addEventListener('beforeunload', stay);
    else window.removeEventListener('beforeunload', stay);
    all.listeners.forEach((tell) => tell());
  }, [queryClient]);

  const fail = useCallback((text: string) => write((now) => (now.failures.some((f) => f.text === text) ? now : { ...now, failures: [...now.failures, { key: ++keys, text }] })), [write]);
  const seen = useCallback((key: number) => write((now) => ({ ...now, failures: now.failures.filter((f) => f.key !== key) })), [write]);
  const update = useCallback((key: number, change: Partial<Change>) => write((now) => ({ ...now, changes: now.changes.map((c) => (c.key === key ? { ...c, ...change } : c)) })), [write]);
  const forget = useCallback((gone: (change: Change) => boolean) => write((now) => ({ ...now, changes: now.changes.filter((c) => !gone(c)) })), [write]);

  const isOwn = useCallback((order: PurchaseOrder) => book.own.includes(mark(order)), [book.own]);
  const own = useCallback((order: PurchaseOrder) => write((now) => {
    const all = [...now.own, mark(order)].slice(-50);
    try { sessionStorage.setItem(OWN_KEY, JSON.stringify(all)); } catch { /* It lasts until the next reload. */ }
    return { ...now, own: all };
  }), [write]);

  /**
   * Runs one delivery at a time for each order, also when the page is left and opened again meanwhile. What the page says
   * and offers after it changes in one step, so that no button of another order stands there in between.
   */
  const receive = useCallback(async (orderId: number, itemId: number, steps: () => Promise<{ units?: number; problem?: string; open?: boolean }>) => {
    if (bookOf(queryClient).now.receiving.includes(orderId)) return;
    write((now) => ({ ...now, receiving: [...now.receiving, orderId], failures: now.failures.filter((f) => f.orderId !== orderId) }));
    const { units, problem, open } = await steps();
    write((now) => ({
      ...now,
      receiving: now.receiving.filter((id) => id !== orderId),
      failures: problem ? [...now.failures, { key: ++keys, text: problem, orderId: open ? orderId : undefined }] : now.failures,
      changes: open ? now.changes : now.changes.filter((c) => c.orderId !== orderId && !(units && c.itemId === itemId)), // Whoever goes on has accepted what was done before.
      arrived: units ? { itemId, units } : now.arrived,
    }));
  }, [queryClient, write]);
  const settle = useCallback(() => write((now) => ({ ...now, arrived: undefined })), [write]);

  /** Shows a change while it is saved. When it is refused, it goes and the reason stays. */
  const add = useCallback((change: Omit<Change, 'key' | 'state'>) => {
    const key = ++keys;
    write((now) => ({ ...now, changes: [{ ...change, key, state: 'saving' as const }, ...now.changes].slice(0, MOST) }));
    void change.saved.then((problem) => {
      if (problem) {
        // Undo was asked for in the meantime, and there is nothing to take back.
        const asked = bookOf(queryClient).now.changes.some((c) => c.key === key && c.state === 'undoing');
        forget((c) => c.key === key);
        fail(asked ? `Nothing to undo. ${problem}` : problem);
      } else if (bookOf(queryClient).now.changes.some((c) => c.key === key && c.state === 'saving')) update(key, { state: 'saved' });
    });
    return key;
  }, [queryClient, write, forget, fail, update]);

  /** Only what was saved can be taken back. The other way round would bring in stock that never left. */
  const undo = useCallback(async (key: number, begin: (change: Change) => void) => {
    const change = bookOf(queryClient).now.changes.find((c) => c.key === key);
    if (!change || change.state === 'undoing') return;
    update(key, { state: 'undoing' });
    if (await change.saved) return;
    begin(change);
    const { problem, lost } = await change.back();
    if (problem && !lost) update(key, { state: 'saved' }); else forget((c) => c.key === key);
    if (problem) fail(problem);
  }, [queryClient, update, forget, fail]);

  return { ...book, add, undo, update, forget, fail, seen, isOwn, own, receive, settle };
}
