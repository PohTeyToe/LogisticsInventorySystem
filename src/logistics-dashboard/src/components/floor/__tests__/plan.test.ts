import { describe, expect, it } from 'vitest'
import { byCategory, lowestFirst, standsOnFloor, TIGHTEST, type SceneItem } from '../plan'
import { SLOP, drawStack, isLow, levels, measure, pulledBy, unitsPerPiece, wholePieces } from '../stack'

const product = (id: number, quantity: number, more: Partial<SceneItem> = {}): SceneItem => ({
  id, sku: `SYN-${id}`, name: `Part ${id}`, quantity, reorderLevel: 10, incoming: 0, ordered: 0, warehouse: `Hall ${id % 3}`, category: `Kind ${id % 4}`, ...more,
})

const draw = (sku: string, quantity: number, reorderLevel: number, line: number) => drawStack(sku, quantity, measure(sku, quantity, reorderLevel, 38, line), 38, 1)

describe('the reorder level', () => {
  it.each([[9, true], [10, true], [11, false], [0, true]])('%i of 10 is low: %s', (quantity, low) => {
    expect(isLow({ quantity, reorderLevel: 10 })).toBe(low)
  })

  it('is one line for every product, whatever its numbers are', () => {
    const line = 70
    for (const [quantity, reorderLevel] of [[2, 2], [15, 15], [500, 500], [1000, 1000]]) {
      expect(draw('SYN-1', quantity, reorderLevel, line).height).toBeCloseTo(line)
    }
    expect(levels(4500, 1000)).toBe(4.5)
  })

  it('needs no level: a product without one is not drawn endlessly high', () => {
    expect(draw('SYN-1', 90_000, 0, 70).height).toBe(140)
    expect(draw('SYN-1', 0, 0, 70).pieces).toBe(0)
  })

  it('draws the pieces of a full stack to its height', () => {
    const { pieces, height } = draw('LBL-SHP-024', 12, 8, 72)
    const { pieceHeight } = measure('LBL-SHP-024', 12, 8, 38, 72)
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

  it('begins with the scarcest, and with the fewer units where two are equally scarce', () => {
    expect(lowestFirst(some)).toEqual([{ name: 'In the yellow', ids: [2, 4] }, { name: 'Above it', ids: [3, 5, 1] }])
    expect(lowestFirst([product(1, 3, { reorderLevel: 15 }), product(2, 2)]).flatMap((g) => g.ids)).toEqual([2, 1])
  })

  it('gives every product one place in its category', () => {
    expect(byCategory(some).flatMap((g) => g.ids).sort()).toEqual([1, 2, 3, 4, 5])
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
