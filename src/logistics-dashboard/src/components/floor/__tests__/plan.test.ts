import { describe, expect, it } from 'vitest'
import { arrange, standsOnFloor, TIGHTEST, type SceneItem } from '../plan'
import { SLOP, drawStack, isLow, levels, pulledBy, unitsPerPiece, wholePieces } from '../stack'

const product = (id: number, quantity: number, more: Partial<SceneItem> = {}): SceneItem => ({
  id, sku: `SYN-${id}`, name: `Part ${id}`, quantity, reorderLevel: 10, incoming: 0, warehouse: `Hall ${id % 3}`, category: `Kind ${id % 4}`, ...more,
})

describe('the reorder level', () => {
  it.each([[9, true], [10, true], [11, false], [0, true]])('%i of 10 is low: %s', (quantity, low) => {
    expect(isLow({ quantity, reorderLevel: 10 })).toBe(low)
  })

  it('is one line for every product, whatever its numbers are', () => {
    const line = 70
    for (const [quantity, reorderLevel] of [[2, 2], [15, 15], [500, 500], [1000, 1000]]) {
      expect(drawStack('SYN-1', quantity, reorderLevel, 38, line, 1).height).toBeCloseTo(line)
    }
    expect(levels(4500, 1000)).toBe(4.5)
  })

  it('needs no level: a product without one is not drawn endlessly high', () => {
    expect(drawStack('SYN-1', 90_000, 0, 38, 70, 1).height).toBe(140)
    expect(drawStack('SYN-1', 0, 0, 38, 70, 1).pieces).toBe(0)
  })

  it('draws the pieces of a full stack to its height', () => {
    const { pieces, pieceHeight, height } = drawStack('LBL-SHP-024', 12, 8, 38, 72, 1)
    expect(pieces).toBe(Math.ceil(12 / unitsPerPiece('LBL-SHP-024', 8, 38, 72)))
    expect(pieces * pieceHeight).toBeGreaterThanOrEqual(height)
  })
})

describe('a gauge', () => {
  it('shows whole pieces, and never reaches past the yellow while the stock is low', () => {
    expect([0, 1, 2, 9, 10, 11, 14, 45].map((quantity) => wholePieces(quantity, 10))).toEqual([0, 1, 1, 2, 2, 3, 3, 9])
  })
})

describe('a floor with 300 products', () => {
  const many = Array.from({ length: 300 }, (_, i) => product(i + 1, i < 9 ? i : 12 + i, { incoming: i >= 290 ? 5 : 0 }))

  it('shows all in the yellow, the tightest of the others, and what is on order', () => {
    const on = standsOnFloor(many)
    expect(many.filter(isLow).every((i) => on.has(i.id))).toBe(true)
    expect(many.filter((i) => i.incoming > 0).every((i) => on.has(i.id))).toBe(true)
    expect(on.size).toBe(9 + TIGHTEST + 10)
    // Nothing that stays in the block is closer to the yellow than the tightest that are shown.
    const tightest = many.filter((i) => !isLow(i)).slice(0, TIGHTEST)
    expect(tightest.every((i) => on.has(i.id))).toBe(true)
  })

  it('leaves out no low product, however many there are', () => {
    const low = Array.from({ length: 120 }, (_, i) => product(i + 1, 3))
    expect(standsOnFloor(low).size).toBe(120)
  })

  it('shows everything on a small floor', () => {
    expect(standsOnFloor(many.slice(0, 40)).size).toBe(40)
    expect(standsOnFloor(many.slice(0, 41)).size).toBeLessThan(41)
  })
})

describe('the order on the floor', () => {
  const some = [product(1, 40), product(2, 4), product(3, 18), product(4, 10), product(5, 25)]

  it('begins with the yellow on a phone and ends with it on a wide screen', () => {
    expect(arrange(some, 'lowest', true)).toEqual([{ name: 'In the yellow', ids: [2, 4] }, { name: 'Above it', ids: [3, 5, 1] }])
    expect(arrange(some, 'lowest', false).flatMap((g) => g.ids)).toEqual([1, 5, 3, 4, 2])
  })

  it.each(['warehouse', 'category'] as const)('gives every product one place by %s', (by) => {
    for (const narrow of [true, false]) {
      expect(arrange(some, by, narrow).flatMap((g) => g.ids).sort()).toEqual([1, 2, 3, 4, 5])
    }
  })
})

describe('What a hand has done', () => {
  it('depends on where it is, and not on how it got there', () => {
    for (const pixels of [0, 3, -SLOP, SLOP]) expect(pulledBy(pixels, 4500, 0.07)).toBe(0)
    expect(pulledBy(SLOP + 70, 4500, 0.07)).toBeCloseTo(1000)
    expect(pulledBy(-SLOP - 7, 4500, 0.07)).toBeCloseTo(-100)
    expect(pulledBy(-5000, 12, 9)).toBe(-12)
  })
})
