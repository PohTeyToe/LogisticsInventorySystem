import { newNumber } from '../../api/sendOnce'
import type { User } from '../../contexts/authContextDef'
import { SAMPLE } from '../../lib/demo'
import type { Change, Stock, Order } from './stock'
import { project } from './stock'
import { product } from './names'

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
  started?: boolean
  preview?: boolean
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

/**
 * Only unsubmitted gestures made during wake-up can follow a guest to another copy.
 * Never replay the old visit's Undo history or a write with an uncertain outcome.
 */
export function keepPreview(user: User | null) {
  if (!user?.guest) return
  const key = bookKey(user)
  const previous = readBook(key)
  if (!previous.pending.length) return
  const pending = previous.pending.filter((job) => job.preview && !job.started && !job.undoing)
  const skipped = previous.pending.length - pending.length
  const problem = skipped
    ? 'Your previous copy ended. ' +
      skipped +
      (skipped === 1 ? ' change could' : ' changes could') +
      ' not be carried over. Check the stock.'
    : previous.problem
  storeBook(waiting, { pending, next: previous.next, undo: [], problem })
  // A reload opens the waiting book. Leaving the same work under the old visit as
  // well could send it twice if the visitor returns from the browser copy.
  storeBook(key, { ...previous, pending: previous.pending.filter((job) => !pending.includes(job)) })
}

/** Called only for a newly created guest. An account can never inherit the preview. */
export function beginCopy(user: User) {
  if (!user.guest) return
  const key = bookKey(user)
  const preview = readBook(waiting)
  if (preview.pending.length || preview.problem) storeBook(key, preview)
  try {
    sessionStorage.removeItem(waiting)
  } catch {
    /* Storage may be disabled. */
  }
}

export function queue(book: Journal, change: Change | Undo, seed?: Stock, undoing = false): Journal {
  // Guard the write itself, including retries, stale clicks and orders from a ticket.
  // Do not silently turn a purchase into a different, partial purchase.
  if (change.kind === 'send') {
    const requested = new Set(change.lines.map((line) => line.sku))
    if (
      !requested.size ||
      book.pending.some(
        ({ change: prior }) => prior.kind === 'send' && prior.lines.some((line) => requested.has(line.sku)),
      )
    )
      return book
  }
  // A run of keys edits one limit. Never change a request that may already have reached the server.
  const tail = book.pending.at(-1)
  if (
    !undoing &&
    change.kind === 'line' &&
    tail?.change.kind === 'line' &&
    !!tail.preview === !!seed &&
    !tail.started &&
    !tail.undoing &&
    tail.change.sku === change.sku &&
    tail.change.to === change.from
  ) {
    const pending = book.pending.slice(0, -1)
    if (tail.change.from !== change.to) pending.push({ ...tail, change: { ...tail.change, to: change.to } })
    return { ...book, pending }
  }
  const job: Job = { number: newNumber(), change, tempId: book.next, undoing, preview: !!seed }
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
    retry: false,
  }
}

/** Refusing a write invalidates later edits based on its result, never a separate instruction.
 * A numbered purchase keeps the exact lines the visitor approved, even if another change fails. */
export function refused(book: Journal, stock: Stock, reason: string): Journal {
  const [first, ...later] = book.pending
  const failed = resolve(first, stock)
  const lostCounts = new Set<string>()
  const lostLimits = new Set<string>()
  const lostOrders = new Set<number>()
  const lost: string[] = []
  function drop(change: Job['change']) {
    if (change.kind === 'stock') lostCounts.add(change.sku)
    if (change.kind === 'line') lostLimits.add(change.sku)
    if (change.kind === 'receive') {
      const order = stock.orders.find((o) => o.id === change.id) ?? first.seedOrder
      order?.items.forEach((line) => lostCounts.add(line.itemSku))
    }
  }
  drop(failed)
  if (failed.kind === 'send') lostOrders.add(first.tempId)
  const pending = later.filter((job) => {
    const change = job.change
    if (
      (change.kind === 'stock' && lostCounts.has(change.sku)) ||
      (change.kind === 'line' && lostLimits.has(change.sku)) ||
      (change.kind === 'receive' && lostOrders.has(change.id))
    ) {
      drop(change)
      lost.push(change.kind === 'receive' ? 'receipt' : change.kind === 'stock' ? 'count' : 'limit')
      return false
    }
    return true
  })
  const subject = 'sku' in failed ? stock.items.find((i) => i.sku === failed.sku) : undefined
  const name = subject ? product(subject.sku, subject.name).name : ''
  const action = first.undoing
    ? 'Undo failed.'
    : failed.kind === 'send'
      ? 'Order not sent.'
      : failed.kind === 'receive'
        ? 'Delivery not received.'
        : name + (failed.kind === 'line' ? ' limit not changed.' : ' stock not changed.')
  const extra = lost.length
    ? ' Also skipped ' + lost.length + ' dependent ' + (lost.length === 1 ? lost[0] : 'changes') + '.'
    : ''
  return {
    ...book,
    pending,
    undo: first.undoing ? book.undo.slice(1) : book.undo,
    retry: false,
    problem: [book.problem, action + ' ' + reason + extra].filter(Boolean).join(' '),
  }
}
