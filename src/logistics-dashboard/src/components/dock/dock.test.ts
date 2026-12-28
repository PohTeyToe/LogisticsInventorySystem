import { describe, it, expect } from 'vitest'
import { stockHeight } from './layout'
import { manifest, orderSlip, project, purchase } from './stock'
import { answer, contents, reel } from './story'
import { past } from './past'
import { sample, previewStock } from './sample'
import {
  beginCopy,
  keepPreview,
  storeBook,
  bookKey,
  readBook,
  queue,
  confirmed,
  resolve,
  pendingStock,
  refused,
} from './journal'

describe('The loading dock', () => {
  it('follows a stack across the line in both directions and deducts outstanding units before buying', () => {
    const first = manifest(sample)
    expect(answer(first).title).toBe('4 low. Order 3.')
    expect(purchase(first.goods)).toEqual({
      kind: 'send',
      lines: [
        { sku: 'CPR-WRE-002', quantity: 16, unitPrice: 62 },
        { sku: 'RBR-GSK-033', quantity: 18, unitPrice: 24 },
        { sku: 'RLY-SSR-005', quantity: 27, unitPrice: 18.9 },
      ],
    })
    for (const i of first.goods.filter((i) => !first.belt.includes(i))) {
      const result = project(sample, { kind: 'stock', sku: i.sku, from: i.quantity, to: i.reorderLevel })
      const after = manifest(result)
      expect(after.belt.map((i) => i.sku)).toContain(i.sku)
      expect(after.missing.length).toBe(i.incoming ? 3 : 4)
      const moved = project(result, {
        kind: 'line',
        sku: i.sku,
        from: i.reorderLevel,
        to: i.reorderLevel - 1,
      })
      expect(answer(manifest(moved)).title).toBe('4 low. Order 3.')
    }
    const sent = project(sample, purchase(first.goods))
    expect(answer(manifest(sent)).title).toBe('4 low. Sending…')
    const delivered = project(sent, { kind: 'receive', id: first.loads[0].id })
    expect(answer(manifest(delivered)).title).toBe('3 low. Sending…')
    expect(manifest(delivered).index.get('PPE-RSP-042')?.quantity).toBe(30)
  })
  it('keeps the real name when a product changes or has a similar SKU', () => {
    const first = sample.items[0]
    const { goods } = manifest({
      ...sample,
      items: [
        { ...first, name: 'Coffee' },
        { ...first, sku: 'WRE-OTHER', name: 'Tea' },
      ],
    })
    expect(goods.map((i) => i.name)).toEqual(['Coffee', 'Tea'])
  })
  it('keeps counts, unknown stock, transfers and deliveries distinct', () => {
    const history = past(sample)
    expect(
      history.events.filter((e) => e.sku === 'RLY-SSR-005').map((e) => [e.before, e.delta, e.after]),
    ).toEqual([
      [7, 40, 47],
      [47, -44, 3],
    ])
    expect(history.count('RBR-GSK-033', 0, 2)).toBeNull()
    expect(history.count('CPR-WRE-002', 0, 8)).toBe(10)
    expect(history.events.some((e) => e.sku === 'PPE-RSP-042')).toBe(false)
    expect(history.events.filter((e) => e.delta === 0)).toHaveLength(1)
  })
  it('runs five different rounds without changing the manifest', () => {
    const m = manifest(sample),
      before = JSON.stringify(m)
    const play = reel(m, past(sample))
    expect([0, 11, 18, 25, 31, 34].map((t) => play(t).kind)).toEqual([
      'today',
      'twice',
      'then',
      'take',
      'truck',
      'today',
    ])
    expect(play(11)).toMatchObject({ title: '$850 extra.', tag: 'What if' })
    expect(play(22.5).title).toBe('Take 5?')
    expect(play(26).quantities?.get('LBL-SHP-024')).toBe(7)
    expect(play(31).quantities?.size).toBe(3)
    expect(JSON.stringify(m)).toBe(before)
  })
  it('lists all products on every order, including duplicate lines and the next delivery', () => {
    const m = manifest(sample)
    expect(answer(m).note).toBe('25 masks, 30 hard hats, 40 gloves on order.')
    for (const load of m.loads) {
      for (const line of load.lines)
        expect(answer(m, load).note).toContain(line.n + ' ' + line.i.name.toLowerCase())
    }
    const first = m.loads[0].order
    const duplicate = { ...first, items: [...first.items, first.items[0]] }
    const copy = manifest({ ...sample, orders: [duplicate] })
    expect(copy.loads[0].lines).toHaveLength(3)
    const combined = copy.loads[0].lines.find((line) => line.i.sku === first.items[0].itemSku)!
    expect(combined.n).toBe(2 * first.items[0].quantity)
    expect(combined.i.incoming).toBe(combined.n)
    expect(contents(copy.loads[0])).toContain(combined.n + ' ' + combined.i.name.toLowerCase())
  })
  it('starts with the duplicate over the first delivery and never writes', () => {
    const m = manifest(sample)
    const play = reel(m, past(sample))
    expect(play(4.8).note).toBe('25 masks due. Another 25?')
    expect([...play(4.8).quantities!.values()]).toEqual([30, 95, 88])
    expect([...play(9.5).quantities!.values()]).toEqual([30, 95, 88])
    expect(play(11).quantities?.get('PPE-RSP-042')).toBe(30)
    expect(m.index.get('PPE-RSP-042')?.quantity).toBe(5)
  })
  it('keeps every round intact into the second loop, and separates rewind, arrival and dispatch', () => {
    const play = reel(manifest(sample), past(sample))
    const shots = Array.from({ length: Math.round(play.duration * 60 * 2) }, (_, j) => play(j / 60))
    const starts = shots.filter((s, j) => s.kind !== shots[j - 1]?.kind)
    expect(starts.map((s) => s.kind)).toEqual(
      Array(2).fill(['today', 'twice', 'then', 'take', 'truck']).flat(),
    )
    for (const shot of starts) expect(shot.t).toBeLessThan(0.02)
    expect(shots.filter((s) => s.title === 'Take 5?').length).toBeGreaterThan(360)
    const q = (t: number) => play(t).quantities!.get('RLY-SSR-005')
    expect([q(15), q(16.5), q(19)]).toEqual([7, 47, 3])
    expect(play(15).quantities?.get('RBR-GSK-033')).toBeNull()
    expect(play(19).note).toBe('3 switches left.')
    expect(play(21).note).toBe('7 + 40 − 44 = 3 switches.')
    const arrival = play(16.5).tag
    const dispatch = play(19).tag
    expect(dispatch).not.toBe(arrival)
    expect(shots.filter((shot) => shot.title === '+40 in.').every((shot) => shot.tag === arrival)).toBe(true)
    expect(shots.filter((shot) => shot.title === '−44 out.').every((shot) => shot.tag === dispatch)).toBe(
      true,
    )
  })
  it('maps only the original guest load, and uses the answer ID for a hand order', () => {
    const waiting = readBook(bookKey())
    const first = manifest(sample)
    const bringing = queue(waiting, { kind: 'receive', id: first.loads[0].id }, sample)
    const copy = { ...sample, orders: sample.orders.map((o) => ({ ...o, id: o.id + 500 })) }
    expect(resolve(bringing.pending[0], copy)).toEqual({ kind: 'receive', id: first.loads[0].id + 500 })
    expect(manifest(pendingStock(copy, bringing)).belt).toHaveLength(3)
    const sent = queue(waiting, purchase(first.goods))
    const delivered = queue(sent, { kind: 'receive', id: sent.pending[0].tempId })
    expect(confirmed(delivered, sent.pending[0], undefined, 100).pending[0].change).toEqual({
      kind: 'receive',
      id: 100,
    })
  })
  it('keeps the dates relative to the day the visitor arrives, including before guest sign-in', () => {
    const feb = previewStock(Date.parse('2027-02-20T12:00:00Z'))
    const history = past(feb)
    expect(history.events).toHaveLength(past(sample).events.length)
    expect(history.events.every((e) => e.at <= feb.today && e.at >= history.start)).toBe(true)
    expect(reel(manifest(feb), history)(16.5).tag).toMatch(/^Feb /)
    expect(feb.orders.every((o) => o.orderDate.startsWith('2027-'))).toBe(true)
  })
  it('joins only unsent consecutive edits of the same limit and retains the original level for Undo', () => {
    let b = readBook(bookKey())
    for (let n = 150; n > 40; n--) b = queue(b, { kind: 'line', sku: 'X', from: n, to: n - 1 })
    expect(b.pending).toHaveLength(1)
    expect(b.pending[0].change).toMatchObject({ from: 150, to: 40 })
    b.pending[0].started = true
    const next = queue(b, { kind: 'line', sku: 'X', from: 40, to: 39 })
    expect(next.pending).toHaveLength(2)
    expect(b.pending[0].change).toMatchObject({ from: 150, to: 40 })
  })
  it('drops dependent edits after a refusal and keeps the exact separate order and its request number', () => {
    let b = queue(readBook(bookKey()), { kind: 'stock', sku: 'LBL-SHP-024', from: 12, to: 11 })
    b = queue(b, { kind: 'stock', sku: 'LBL-SHP-024', from: 11, to: 10 })
    b = queue(b, purchase(manifest(sample).goods))
    b = queue(b, { kind: 'line', sku: 'CPR-WRE-002', from: 12, to: 11 })
    const next = refused(b, sample, 'Count changed.')
    expect(next.pending).toEqual(b.pending.slice(2))
    expect(next.problem).toMatch(/Label rolls.*skipped 1/)
    expect(confirmed(next, next.pending[0]).problem).toBe(next.problem)
  })
  it('uses one linear height for the stock and its marker, even as the line is dragged', () => {
    for (const span of [70, 101, 165, 190]) {
      for (const i of sample.items) {
        for (const q of [0, 1, Math.floor(i.reorderLevel / 2), i.reorderLevel])
          expect(stockHeight(q, i.reorderLevel, span)).toBeCloseTo((q * span) / i.reorderLevel)
      }
      expect(stockHeight(5, 12, span)).toBeCloseTo((5 * span) / 12)
      expect(stockHeight(7, 10, span)).toBeCloseTo(0.7 * span)
      expect(stockHeight(8, 12, span)).toBeCloseTo((span * 2) / 3)
      expect(stockHeight(0, 0, span)).toBe(0)
      expect(stockHeight(1, 0, span)).toBeCloseTo(1.18 * span)
    }
  })
  it('prices the proposed quantities, with separate totals when currencies differ', () => {
    const { missing } = manifest(sample)
    const slip = orderSlip(missing)
    expect(slip.lines.map((line) => line.n)).toEqual([16, 18, 27])
    expect(slip.total).toBe('$1,934.30')
    expect(slip.review).toBe(false)
    const mixed = orderSlip([missing[0], { ...missing[1], currencyCode: 'EUR' }])
    expect(mixed.review).toBe(true)
    expect(mixed.total).toBe('$992.00 + €432.00')
  })
  it('rejects a repeated purchase at the queue even through retry and overlapping tickets', () => {
    const m = manifest(sample)
    const order = purchase(m.goods)
    const sent = queue(readBook(bookKey()), order)
    expect(queue(sent, order)).toBe(sent)
    const retry = { ...sent, retry: true }
    expect(queue(retry, purchase([m.missing[1]]))).toBe(retry)
  })
  it('carries wake-up edits to the replacement guest once, leaving Undo and uncertain writes behind', () => {
    const user = { guest: true, email: '', tenantId: 7, visit: 'old' }
    const replacement = { ...user, visit: 'new' }
    let b = queue(readBook(bookKey(user)), { kind: 'stock', sku: 'LBL-SHP-024', from: 12, to: 11 })
    b.pending[0].started = true
    b = queue(b, { kind: 'line', sku: 'CPR-WRE-002', from: 12, to: 11 }, sample)
    b = queue(b, purchase(manifest(sample).goods), sample)
    storeBook(bookKey(user), { ...b, undo: [{ kind: 'cancel', id: 1 }] })
    try {
      keepPreview(user)
      beginCopy({ ...replacement, guest: false })
      expect(readBook(bookKey({ ...replacement, guest: false })).pending).toHaveLength(0)
      beginCopy(replacement)
      const transferred = readBook(bookKey(replacement))
      expect(transferred.pending.map((j) => j.number)).toEqual(b.pending.slice(1).map((j) => j.number))
      expect(transferred.undo).toEqual([])
      expect(transferred.problem).toContain('1 change could not be carried over')
      expect(readBook(bookKey()).pending).toHaveLength(0)
    } finally {
      for (const key of [bookKey(), bookKey(user), bookKey(replacement)]) sessionStorage.removeItem(key)
    }
  })
})
