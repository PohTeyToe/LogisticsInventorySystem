import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import type { InventoryItem, StockMovement } from '../../../types'
import { markOwn, readBetweenWrites, refreshSoon, showItems, showMovement, showReports, writeAhead } from '../stockWrites'

const answerLater = <T,>() => { let answer!: (value: T) => void; const reply = new Promise<T>((go) => { answer = go }); return { reply, answer } }
let client: QueryClient
let reads: string[]
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  client = new QueryClient()
  reads = []
  vi.spyOn(client, 'invalidateQueries').mockImplementation(async (filters) => { if (filters?.refetchType !== 'none') reads.push(String(filters!.queryKey![0])) })
})
afterEach(() => { vi.useRealTimers() })

describe('reading counts between the page\'s own movements', () => {
  it('reads again when a movement was sent and saved during the read', async () => {
    const first = answerLater<number>()
    const read = vi.fn().mockReturnValueOnce(first.reply).mockResolvedValue(9)
    const count = readBetweenWrites(client, read)
    await pass(0)
    await writeAhead(client, async () => {}) // Over before the read is.
    first.answer(12) // From before it.
    await pass(1_000)
    expect(await count).toBe(9)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('does not read at all while a movement is on its way', async () => {
    const movement = answerLater<void>()
    void writeAhead(client, () => movement.reply)
    const read = vi.fn().mockResolvedValue(9)
    const count = readBetweenWrites(client, read)
    await pass(60_000)
    expect(read).not.toHaveBeenCalled()
    movement.answer()
    expect(await count).toBe(9)
  })
})

describe('when the page reads again', () => {
  it('after its own changes: once they are over, or every twelve seconds of a long burst', async () => {
    for (let i = 0; i < 30; i++) { refreshSoon(client, ['inventory'], { own: true }); await pass(2_000) }
    expect(reads.length).toBeGreaterThanOrEqual(4) // In a minute.
    expect(reads.length).toBeLessThanOrEqual(5)
    await pass(5_000)
    reads.length = 0
    refreshSoon(client, ['inventory'], { own: true })
    await pass(2_900)
    expect(reads).toEqual([])
    await pass(200)
    expect(reads).toEqual(['inventory'])
    await pass(60_000)
    expect(reads).toEqual(['inventory'])
  })

  it('soon after a change from somewhere else, and then less and less often', async () => {
    refreshSoon(client, ['inventory'], { name: 'movement 5' })
    await pass(600)
    expect(reads).toEqual(['inventory'])
    for (let i = 0; i < 30; i++) { refreshSoon(client, ['inventory'], { name: `movement ${6 + i}` }); await pass(500) }
    expect(reads.length).toBeLessThanOrEqual(3)
    await pass(13_000)
    reads.length = 0
    await pass(60_000)
    expect(reads).toEqual([])
  })

  it('not for the live update about its own change, but for the next one like it', async () => {
    refreshSoon(client, ['inventory'], { name: 'movement 5' }) // The update can come before the answer.
    markOwn(client, 'movement 5')
    await pass(2_000)
    expect(reads).toEqual([])
    refreshSoon(client, ['inventory'], { name: 'movement 5' })
    await pass(5_000)
    expect(reads).toEqual(['inventory'])
  })
})

describe('what the page works out by itself after a change', () => {
  const item = (id: number, quantity: number, unitPrice: number, categoryName: string) => ({ id, sku: `S-${id}`, name: `Part ${id}`, quantity, unitPrice, reorderLevel: 5, categoryName, warehouseName: 'West' }) as InventoryItem
  const report = { totalItems: 2, totalQuantity: 30, totalValue: 50, categoryBreakdown: [{ categoryName: 'A', itemCount: 1, totalValue: 20 }, { categoryName: 'B', itemCount: 1, totalValue: 30 }], warehouseBreakdown: [{ warehouseName: 'West', itemCount: 2, totalValue: 50 }] }

  it('is the same as in the reports of the API', () => {
    client.setQueryData(['inventory', 'all-items'], { rows: [item(1, 20, 1, 'A'), item(2, 10, 3, 'B')], complete: true })
    client.setQueryData(['reports', 'valuation'], report)
    client.setQueryData(['reports', 'low-stock', undefined], [])
    showItems(client, (row) => (row.id === 2 ? { ...row, quantity: 5 } : row))
    expect(client.getQueryData(['reports', 'valuation'])).toMatchObject({ totalQuantity: 25, totalValue: 35, categoryBreakdown: [{ totalValue: 20 }, { totalValue: 15 }], warehouseBreakdown: [{ totalValue: 35 }] })
    expect(client.getQueryData(['reports', 'low-stock', undefined])).toMatchObject([{ itemId: 2, currentQuantity: 5, reorderLevel: 5 }])
  })

  it('counts products that were added, deleted or moved', () => {
    client.setQueryData(['reports', 'valuation'], report)
    const moved = { ...item(3, 4, 2, 'C'), warehouseName: 'East' }
    showReports(client, { rows: [item(4, 1, 5, 'C'), moved, item(2, 10, 3, 'B')], complete: true })
    expect(client.getQueryData(['reports', 'valuation'])).toEqual({
      totalItems: 3, totalQuantity: 15, totalValue: 43,
      categoryBreakdown: [{ categoryName: 'B', itemCount: 1, totalValue: 30 }, { categoryName: 'C', itemCount: 2, totalValue: 13 }],
      warehouseBreakdown: [{ warehouseName: 'West', itemCount: 2, totalValue: 35 }, { warehouseName: 'East', itemCount: 1, totalValue: 8 }],
    })
  })

  it('is left alone when the page does not have every product', () => {
    client.setQueryData(['inventory', 'all-items'], { rows: [item(1, 20, 1, 'A')], complete: false })
    client.setQueryData(['reports', 'valuation'], report)
    showItems(client, (row) => ({ ...row, quantity: 1 }))
    expect(client.getQueryData(['reports', 'valuation'])).toEqual(report)
  })

  it('leaves stock from an earlier page alone when that is due to be read again', () => {
    client.setQueryData(['inventory', 'all-items'], { rows: [item(1, 20, 1, 'A')], complete: true })
    client.setQueryData(['reports', 'valuation'], report)
    client.getQueryCache().find({ queryKey: ['inventory', 'all-items'] })!.invalidate()
    showItems(client, (row) => ({ ...row, quantity: 1 }))
    expect(client.getQueryState(['inventory', 'all-items'])!.isInvalidated).toBe(true)
    expect(client.getQueryData(['reports', 'valuation'])).toEqual(report)
  })

  it('puts a movement in the lists that ask for its kind, once', () => {
    const movement = { id: 9, type: 'OUT', quantity: 1 } as StockMovement
    const old = { id: 8, type: 'IN', quantity: 1 } as StockMovement
    const key = (asked?: object) => ['stockMovements', 'list', asked]
    for (const asked of [undefined, { limit: 1 }, { type: 'IN' }, { itemId: 3 }]) client.setQueryData(key(asked), [old])
    showMovement(client, movement)
    showMovement(client, movement)
    expect([undefined, { limit: 1 }, { type: 'IN' }, { itemId: 3 }].map((asked) => client.getQueryData<StockMovement[]>(key(asked))!.map((m) => m.id))).toEqual([[9, 8], [9], [8], [8]])
  })
})
