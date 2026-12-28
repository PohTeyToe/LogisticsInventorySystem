import { describe, it, expect } from 'vitest'
import { manifest, project, purchase } from './stock'
import { answer, reel } from './story'
import { past } from './past'
import { sample } from './sample'
import { bookKey, readBook, queue, confirmed, resolve, pendingStock } from './journal'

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
    expect(answer(manifest(sent)).title).toBe('4 low. Covered.')
    const delivered = project(sent, { kind: 'receive', id: first.loads[0].id })
    expect(answer(manifest(delivered)).title).toBe('3 low. Covered.')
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
    expect(play(25).quantities?.get('LBL-SHP-024')).toBe(8)
    expect(play(31).quantities?.size).toBe(3)
    expect(JSON.stringify(m)).toBe(before)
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
})
