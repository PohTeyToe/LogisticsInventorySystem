import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InternalAxiosRequestConfig } from 'axios'
import { forgetCopy, onSampleEvent, sampleAdapter } from '../adapter'

const ask = async (method: string, url: string, body?: unknown, params?: unknown) =>
  (await sampleAdapter({ method, url, params, data: body && JSON.stringify(body) } as InternalAxiosRequestConfig)).data
const refused = (request: Promise<unknown>) => request.then(() => { throw new Error('It was accepted') }, (e) => [e.response?.status, e.response?.data])

const item = async (sku: string) => (await ask('get', '/api/inventory', undefined, { search: sku })).items[0]

beforeEach(() => { localStorage.clear(); forgetCopy() })

describe('the sample copy in the browser', () => {
  it('starts from what a guest gets: 32 products in 4 warehouses, 4 of them low', async () => {
    expect((await ask('get', '/api/inventory')).totalCount).toBe(32)
    expect(await ask('get', '/api/warehouse')).toHaveLength(4)
    expect((await ask('get', '/api/report/low-stock')).map((a: { currentQuantity: number }) => a.currentQuantity)).toEqual([2, 3, 5, 8])
    expect(await ask('get', '/api/report/valuation')).toMatchObject({ totalItems: 32, totalQuantity: 12337, totalValue: 30492.44 })
  })

  it('keeps a change after a reload, and drops it when the visitor starts over', async () => {
    const { id } = await item('LBL-SHP-024')
    await ask('post', '/api/stockmovement', { inventoryItemId: id, type: 'OUT', quantity: 4 })
    expect((await item('LBL-SHP-024')).quantity).toBe(8)
    forgetCopy()
    expect((await item('LBL-SHP-024')).quantity).toBe(12)
  })

  it('ends after four hours', async () => {
    const { id } = await item('LBL-SHP-024')
    await ask('post', '/api/stockmovement', { inventoryItemId: id, type: 'OUT', quantity: 4 })
    vi.useFakeTimers({ now: Date.now() + 4 * 60 * 60 * 1000 + 1000, toFake: ['Date'] })
    expect((await item('LBL-SHP-024')).quantity).toBe(12)
    vi.useRealTimers()
  })

  it('takes an order from Pending to the shelf, one step at a time', async () => {
    const before = await item('LBL-SHP-024')
    const order = await ask('post', '/api/purchaseorder', { supplierId: (await ask('get', '/api/supplier'))[0].id, items: [{ inventoryItemId: before.id, quantity: 8, unitPrice: 14.99 }] })
    expect(order).toMatchObject({ status: 'Pending', totalAmount: 119.92 })
    const go = (status: string) => ask('put', `/api/purchaseorder/${order.id}/status`, { status })
    expect(await refused(go('Delivered'))).toEqual([400, "Cannot transition from 'Pending' to 'Delivered'."])
    await go('Approved')
    await go('Shipped')
    expect((await item('LBL-SHP-024')).quantity).toBe(12)
    await go('Delivered')
    expect((await item('LBL-SHP-024')).quantity).toBe(20)
    expect(await refused(go('Delivered'))).toEqual([400, "Cannot transition from 'Delivered' to 'Delivered'."])
    expect((await item('LBL-SHP-024')).quantity).toBe(20)
  })

  it('refuses what the API refuses', async () => {
    const { id } = await item('LBL-SHP-024')
    expect(await refused(ask('post', '/api/stockmovement', { inventoryItemId: id, type: 'OUT', quantity: 13 }))).toEqual([400, 'Insufficient stock. Available: 12, Requested: 13'])
    expect((await refused(ask('put', `/api/inventory/${id}`, { quantity: 3, expectedQuantity: 11 })))[0]).toBe(409)
    expect((await item('LBL-SHP-024')).quantity).toBe(12)
    expect((await refused(ask('post', '/api/import/inventory')))[1]).toMatch(/needs the live server/)
    expect((await refused(ask('post', '/api/auth/login', { email: 'a@example.com' })))[1]).toMatch(/needs the live server/)
  })

  it('moves the whole stock of a product to another warehouse, and only the whole', async () => {
    const { id } = await item('LBL-SHP-024')
    const at = Object.fromEntries((await ask('get', '/api/warehouse')).map((w: { name: string; id: number }) => [w.name, w.id]))
    const move = (quantity: number) => ask('post', '/api/stockmovement/transfer', { inventoryItemId: id, quantity, sourceWarehouseId: at['Overflow Storage B'], destinationWarehouseId: at['Hazmat Bay'] })
    expect((await refused(move(5)))[1]).toBe('An item can only be stored in one warehouse. Transfer the full quantity (12).')
    await move(12)
    expect(await item('LBL-SHP-024')).toMatchObject({ warehouseName: 'Hazmat Bay', quantity: 12 })
    expect((await ask('get', `/api/stockmovement/item/${id}/history`)).slice(0, 2).map((m: { type: string }) => m.type).sort()).toEqual(['IN', 'OUT'])
  })

  it('tells the page about a change, as the live updates do', async () => {
    const heard: string[] = []
    const stop = onSampleEvent((event) => heard.push(event))
    await ask('post', '/api/stockmovement', { inventoryItemId: (await item('LBL-SHP-024')).id, type: 'OUT', quantity: 4 })
    stop()
    expect(heard).toEqual(['StockMovementCreated', 'InventoryUpdated', 'LowStockAlert'])
  })
})

it('refuses a repeated order after deletion, even when a new order has replaced it', async () => {
  const labels = await item('LBL-SHP-024')
  const request = {
    supplierId: (await ask('get', '/api/supplier'))[0].id,
    items: [{ inventoryItemId: labels.id, quantity: 8, unitPrice: labels.unitPrice }],
    requestId: 'deleted-order',
  }
  const order = await ask('post', '/api/purchaseorder', request)
  await ask('delete', '/api/purchaseorder/' + order.id)
  const next = await ask('post', '/api/purchaseorder', { ...request, requestId: 'new-order' })
  expect(next.id).not.toBe(order.id)
  expect(await refused(ask('post', '/api/purchaseorder', request))).toEqual([400, 'This order was already placed and has since been deleted.'])
})
