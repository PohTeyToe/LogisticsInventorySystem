import { newNumber } from '../../api/sendOnce'
import type { User } from '../../contexts/authContextDef'
import { SAMPLE } from '../../lib/demo'
import type { Change, Stock, Order } from './stock'
import { project } from './stock'

/** The hand can finish before we have a guest, and before the answer to an earlier gesture.
 * Keep the number and the exact intent together until the API confirms it. */
export type Undo =
  | { kind: 'reverse'; id: number }
  | { kind: 'cancel'; id: number }
  | { kind: 'stock' | 'line'; sku: string; from: number; to: number }
export interface Job {
  number: string
  tempId: number
  change: Change | Undo
  undoing?: boolean
  seedOrder?: Order
  supplierId?: number
}
interface Journal {
  pending: Job[]
  undo: Undo[]
  next: number
  problem?: string
  retry?: boolean
}
const waiting = 'loading-dock:waiting'
export function bookKey(user?: User | null) {
  if (!user) return waiting
  return [
    'loading-dock',
    SAMPLE ? 'browser' : 'api',
    user.tenantId,
    user.guest ? (user.visit ?? 'guest') : user.email,
  ].join(':')
}
export function readBook(key: string): Journal {
  try {
    const raw = sessionStorage.getItem(key)
    if (raw) return JSON.parse(raw)
  } catch {
    /* Storage is optional for an open tab. */
  }
  return { pending: [], undo: [], next: -1 }
}
export function storeBook(key: string, book: Journal) {
  try {
    sessionStorage.setItem(key, JSON.stringify(book))
  } catch {
    /* Keep it in memory. */
  }
}

/** Called only for a newly created guest. An account can never inherit the preview. */
export function beginCopy(user: User) {
  const key = bookKey(user)
  const preview = readBook(waiting)
  if (preview.pending.length) storeBook(key, preview)
  try {
    sessionStorage.removeItem(waiting)
  } catch {
    /* Storage may be disabled. */
  }
}

export function queue(book: Journal, change: Change | Undo, seed?: Stock, undoing = false): Journal {
  const job: Job = { number: newNumber(), change, tempId: book.next, undoing }
  if (change.kind === 'receive' && change.id > 0) job.seedOrder = seed?.orders.find((o) => o.id === change.id)
  return {
    ...book,
    next: book.next - 1,
    pending: [...book.pending, job],
    problem: book.retry ? book.problem : undefined,
  }
}

function sameLines(a: Order, b: Order) {
  const key = (o: Order) =>
    o.items
      .map((i) => [i.itemSku, i.quantity, i.unitPrice].join('/'))
      .sort()
      .join('|')
  return key(a) === key(b) && a.supplierName === b.supplierName
}
/** Seed order numbers are local to the sample. Only map a unique matching original load,
 * never use this to infer whether an order created by the hand succeeded. */
export function resolve(job: Job, stock: Stock) {
  if (!job.seedOrder || job.change.kind !== 'receive') return job.change
  const matches = stock.orders.filter((o) => sameLines(o, job.seedOrder!))
  return { ...job.change, id: matches.length === 1 ? matches[0].id : 0 }
}
export function pendingStock(stock: Stock, book: Journal) {
  return book.pending.reduce((s, job) => {
    const c = resolve(job, s)
    return c.kind === 'cancel' || c.kind === 'reverse' ? s : project(s, c, job.tempId)
  }, stock)
}
export function confirmed(book: Journal, job: Job, undo?: Undo, orderId?: number): Journal {
  const pending = book.pending
    .slice(1)
    .map((next) =>
      orderId && next.change.kind === 'receive' && next.change.id === job.tempId
        ? { ...next, change: { ...next.change, id: orderId } }
        : next,
    )
  const actions = job.undoing ? book.undo.slice(1) : undo ? [undo, ...book.undo].slice(0, 30) : book.undo
  return {
    ...book,
    pending,
    undo: actions.filter((a) => a.kind !== 'cancel' || a.id !== orderId || job.change.kind === 'send'),
    problem: undefined,
    retry: false,
  }
}
