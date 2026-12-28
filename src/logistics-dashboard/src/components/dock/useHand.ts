import { useMemo, useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { SESSION } from '../../lib/demo'
import { describeWriteError, isUnconfirmed } from '../../utils/writeError'
import { invalidateStock } from '../../hooks/queries/stockWrites'
import { refreshOrders } from '../../hooks/queries/usePurchaseOrderQueries'
import { bookKey, confirmed, pendingStock, queue, readBook, storeBook, refused, type Job } from './journal'
import { Refusal, save } from './save'
import type { Change, Stock } from './stock'

/** There is one writer per copy, shared by the dock and the authenticated session. */
function writer(key: string) {
  let book = readBook(key)
  const listeners = new Set<() => void>()
  let busy = false
  const update = (next: typeof book) => {
    book = next
    storeBook(key, book)
    for (const notify of listeners) notify()
  }
  const run = async (job: Job, stock: Stock, client: QueryClient) => {
    if (job !== book.pending[0] || busy || book.retry) return
    busy = true
    job.started = true
    storeBook(key, book)
    try {
      const check = () => {
        if (bookKey(JSON.parse(localStorage.getItem(SESSION.user) ?? 'null')) !== key)
          throw new Refusal('Your copy has changed.')
      }
      const { undo, orderId } = await save(job, stock, client, () => storeBook(key, book), check)
      update(confirmed(book, job, undo, orderId))
    } catch (error) {
      const retry = isAxiosError(error) && (isUnconfirmed(error) || error.response?.status === 429)
      const problem =
        error instanceof Refusal
          ? error.message
          : describeWriteError(
              error,
              'This change was refused. Check the stock.',
              'No reply. Try the same request again.',
            )
      invalidateStock(client)
      refreshOrders(client)
      update(retry ? { ...book, problem, retry } : refused(book, stock, problem))
    } finally {
      busy = false
    }
  }
  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    current: () => book,
    run,
    change: (change: Change, seed?: Stock) => update(queue(book, change, seed)),
    retry: () => update({ ...book, retry: false, problem: undefined }),
    undo: () => {
      if (!busy && book.pending.length && !book.retry) update({ ...book, pending: book.pending.slice(0, -1) })
      else if (!book.pending.length && book.undo.length) update(queue(book, book.undo[0], undefined, true))
    },
  }
}
const writers = new Map<string, ReturnType<typeof writer>>()

export function useJournal(key: string) {
  const pen = useMemo(() => {
    if (!writers.has(key)) writers.set(key, writer(key))
    return writers.get(key)!
  }, [key])
  const book = useSyncExternalStore(pen.subscribe, pen.current)
  return { pen, book }
}

export function useHand(key: string, stock: Stock, connected: boolean) {
  const { pen, book } = useJournal(key)
  const projected = useMemo(() => pendingStock(stock, book), [stock, book])
  return {
    stock: projected,
    change: (c: Change) => pen.change(c, connected ? undefined : stock),
    undo: (book.pending.length ? !connected && !book.retry : book.undo.length > 0) ? pen.undo : undefined,
    problem: book.problem,
    retry: book.retry ? pen.retry : undefined,
    pending: book.pending.length > 0,
  }
}
