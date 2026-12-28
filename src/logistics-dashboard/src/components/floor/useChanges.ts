import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

/** What a pull has done, and how it is taken back. `saved` and `back` resolve to what went wrong, or to nothing. */
export interface Change {
  key: number;
  itemId: number;
  /** The same thing while it is on its way, and once it is true. */
  doing: string;
  done: string;
  undoing: string;
  state: 'saving' | 'saved' | 'undoing';
  saved: Promise<string>;
  back: () => Promise<string>;
  /** The order that it placed, once there is one. */
  orderId?: number;
}
export interface Failure { key: number; text: string }
interface Book { changes: Change[]; failures: Failure[] }

const MOST = 20;
const EMPTY: Book = { changes: [], failures: [] };
/**
 * By the cache of the visitor, so that they are still there after another pull and after a look at another page, and gone
 * with the sign-in.
 */
const books = new WeakMap<QueryClient, { now: Book; listeners: Set<() => void> }>();
const bookOf = (queryClient: QueryClient) => {
  const book = books.get(queryClient) ?? { now: EMPTY, listeners: new Set<() => void>() };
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
    if (all.now.changes.some((c) => c.state !== 'saved')) window.addEventListener('beforeunload', stay);
    else window.removeEventListener('beforeunload', stay);
    all.listeners.forEach((tell) => tell());
  }, [queryClient]);

  const fail = useCallback((text: string) => write((now) => (now.failures.some((f) => f.text === text) ? now : { ...now, failures: [...now.failures, { key: ++keys, text }] })), [write]);
  const seen = useCallback((key: number) => write((now) => ({ ...now, failures: now.failures.filter((f) => f.key !== key) })), [write]);
  const update = useCallback((key: number, change: Partial<Change>) => write((now) => ({ ...now, changes: now.changes.map((c) => (c.key === key ? { ...c, ...change } : c)) })), [write]);
  const forget = useCallback((gone: (change: Change) => boolean) => write((now) => ({ ...now, changes: now.changes.filter((c) => !gone(c)) })), [write]);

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
    const problem = await change.back();
    if (problem) { update(key, { state: 'saved' }); fail(problem); } else forget((c) => c.key === key);
  }, [queryClient, update, forget, fail]);

  return { ...book, add, undo, update, forget, fail, seen };
}
