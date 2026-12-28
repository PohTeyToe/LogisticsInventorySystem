import { useMemo, useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { SESSION } from '../../lib/demo'
import { describeWriteError, isUnconfirmed } from '../../utils/writeError'
import { invalidateStock } from '../../hooks/queries/stockWrites'
import { inventoryKeys } from '../../hooks/queries/useInventoryQueries'
import { stockMovementKeys } from '../../hooks/queries/useStockMovementQueries'
import { purchaseOrderKeys, refreshOrders } from '../../hooks/queries/usePurchaseOrderQueries'
import { bookKey, confirmed, pendingStock, queue, readBook, storeBook, refused, type Job } from './journal'
import { Refusal, save } from './save'
import { manifest, type Change, type Stock } from './stock'

/** save() synchronously updates these cache entries. Observer props arrive in a later batch. */
export function currentStock(client: QueryClient, fallback?: Stock): Stock | undefined {
  const items = client.getQueryData<{ rows: Stock['items'] }>([...inventoryKeys.all, 'all-items'])
  const orders = client.getQueryData<Stock['orders']>(purchaseOrderKeys.list())
  const movements =
    client.getQueryData<Stock['movements']>(stockMovementKeys.list({ limit: 50 })) ?? fallback?.movements
  if (items && orders && movements) return { items: items.rows, orders, movements, today: Date.now() }
}

/** There is one writer per copy, shared by the dock and the authenticated session. */
function writer(key: string) {
  let book = readBook(key)
  const listeners = new Set<() => void>()
  // Publish the queue and its base together. Pin the base
  // through save() so observers cannot project a job onto its own partial response.
  let active: Stock | undefined
  let snapshot = { book, base: undefined as Stock | undefined, saving: false }
  const update = (next: typeof book, base?: Stock) => {
    book = next
    snapshot = { book, base: active ?? base ?? snapshot.base, saving: !!active }
    storeBook(key, book)
    for (const notify of listeners) notify()
  }
  const run = async (job: Job, stock: Stock, client: QueryClient) => {
    if (job !== book.pending[0] || active || book.retry) return
    active = stock
    job.started = true
    update(book)
    try {
      const check = () => {
        if (bookKey(JSON.parse(localStorage.getItem(SESSION.user) ?? 'null')) !== key)
          throw new Refusal('Your copy has changed.')
      }
      const { undo, orderId } = await save(job, stock, client, () => storeBook(key, book), check)
      active = undefined
      update(confirmed(book, job, undo, orderId), currentStock(client))
    } catch (error) {
      active = undefined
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
    }
  }
  return {
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    current: () => snapshot,
    run,
    change: (change: Change, seed?: Stock, client?: QueryClient) => {
      if (change.kind === 'send' && client) {
        const base = active ?? currentStock(client)
        if (base) {
          const needed = manifest(pendingStock(base, book)).missing
          if (change.lines.some((line) => !needed.some((i) => i.sku === line.sku))) return
        }
      }
      const next = queue(book, change, seed)
      if (next !== book) update(next)
    },
    retry: () => update({ ...book, retry: false, problem: undefined }),
    undo: () => {
      if (!active && book.pending.length && !book.retry)
        update({ ...book, pending: book.pending.slice(0, -1) })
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
  const snapshot = useSyncExternalStore(pen.subscribe, pen.current)
  return { pen, ...snapshot }
}

export function useHand(key: string, stock: Stock, client?: QueryClient) {
  const { pen, book, base, saving } = useJournal(key)
  const projected = useMemo(() => {
    if (!client || !base) return pendingStock(stock, book)
    // Use the pinned pre-write stock during save and the committed references
    // afterwards. Only the cache itself can be newer than this snapshot. Keep
    // the dashboard's longer movement history in either case.
    const latest = saving ? base : (currentStock(client, stock) ?? stock)
    return pendingStock({ ...stock, items: latest.items, orders: latest.orders }, book)
  }, [stock, book, base, saving, client])
  return {
    stock: projected,
    change: (c: Change) => pen.change(c, client ? undefined : stock, client),
    undo: (book.pending.length ? !client && !book.retry : book.undo.length > 0) ? pen.undo : undefined,
    problem: book.problem,
    retry: book.retry ? pen.retry : undefined,
    pending: book.pending.length > 0,
  }
}
