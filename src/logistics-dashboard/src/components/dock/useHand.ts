import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { SESSION } from '../../lib/demo'
import { describeWriteError, isUnconfirmed } from '../../utils/writeError'
import { invalidateStock } from '../../hooks/queries/stockWrites'
import { refreshOrders } from '../../hooks/queries/usePurchaseOrderQueries'
import { bookKey, confirmed, pendingStock, queue, readBook, storeBook } from './journal'
import { Refusal, save } from './save'
import type { Change, Stock } from './stock'

/** One writer per copy, including when the user leaves the dock during a request. */
function writer(key: string) {
  let book = readBook(key)
  const listeners = new Set<() => void>()
  let busy = false
  const update = (next: typeof book) => {
    book = next
    storeBook(key, book)
    for (const notify of listeners) notify()
  }
  const run = async (stock: Stock, client: QueryClient) => {
    const job = book.pending[0]
    if (!job || busy || book.retry) return
    busy = true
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
      update({
        ...book,
        problem,
        retry,
        pending: retry ? book.pending : [],
        undo: !retry && job.undoing ? book.undo.slice(1) : book.undo,
      })
      invalidateStock(client)
      refreshOrders(client)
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

export function useHand(key: string, stock: Stock, client?: QueryClient) {
  const pen = useMemo(() => {
    if (!writers.has(key)) writers.set(key, writer(key))
    return writers.get(key)!
  }, [key])
  const book = useSyncExternalStore(pen.subscribe, pen.current)
  useEffect(() => {
    if (client && book.pending.length) void pen.run(stock, client)
  }, [client, book, pen, stock])
  const projected = useMemo(() => pendingStock(stock, book), [stock, book])
  return {
    stock: projected,
    change: (c: Change) => pen.change(c, client ? undefined : stock),
    undo: (book.pending.length ? !client && !book.retry : book.undo.length > 0) ? pen.undo : undefined,
    problem: book.problem,
    retry: book.retry ? pen.retry : undefined,
    pending: book.pending.length > 0,
  }
}
