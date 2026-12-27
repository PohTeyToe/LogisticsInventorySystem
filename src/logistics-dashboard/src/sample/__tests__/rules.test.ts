import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetCopy, sampleAdapter } from '../adapter'
import type { InternalAxiosRequestConfig } from 'axios'

/**
 * The copy in the browser must refuse what the API refuses, in the same words, and change nothing when it does. The cases
 * follow tests/LogisticsAPI.Tests. To put the same questions to a real API, start one and run
 * VITE_RULES_API=http://localhost:5081 npx vitest run src/sample
 */
const API: string | undefined = import.meta.env.VITE_RULES_API
vi.setConfig({ testTimeout: 30_000 })

let token = ''
let visits = 0
const run = Date.now() % 250
async function ask(method: string, url: string, body?: unknown): Promise<{ status: number; data: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!API) {
    const [path, query] = url.split('?')
    return sampleAdapter({ method, url: path, params: Object.fromEntries(new URLSearchParams(query)), data: body && JSON.stringify(body) } as InternalAxiosRequestConfig).then(({ data }) => ({ status: 200, data }), (e) => ({ status: e.response.status, data: e.response.data }))
  }
  // Its own address for every test: the API allows each one a hundred requests a minute.
  const reply = await fetch(API + url, { method: method.toUpperCase(), body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.77.${run}.${visits}`, ...(token && { Authorization: `Bearer ${token}` }) } })
  const text = await reply.text()
  let data: unknown = text
  try { data = JSON.parse(text) } catch { /* Plain text. */ }
  return { status: reply.status < 300 ? 200 : reply.status, data }
}

const MOST = 2_147_483_647
const all = async () => (await ask('get', '/api/inventory?pageSize=100')).data.items as { id: number; sku: string; name: string; quantity: number; warehouseName: string; unitPrice: number }[]
const labels = async () => (await all()).find((i) => i.sku === 'LBL-SHP-024')!
const ids = async (area: string) => (await ask('get', `/api/${area}`)).data as { id: number; name: string }[]
const moves = async (id: number) => (await ask('get', `/api/stockmovement/item/${id}/history`)).data as { type: string; quantity: number; reason: string }[]
const orders = async () => (await ids('purchaseorder')).length
const field = (name: string) => ({ status: 400, data: expect.objectContaining({ errors: expect.objectContaining({ [name]: expect.anything() }) }) })
const text = (reason: string, status = 400) => ({ status, data: reason })

beforeEach(async () => {
  localStorage.clear()
  forgetCopy()
  visits += 1
  token = ''
  if (API) token = (await ask('post', '/api/auth/guest')).data.token
})

describe(`the rules of the API, kept by ${API ?? 'the copy in the browser'}`, () => {
  it('stock movements: refused ones change neither the count nor the log', async () => {
    const { id } = await labels()
    const before = (await moves(id)).length
    const move = (change: object) => ask('post', '/api/stockmovement', { inventoryItemId: id, type: 'OUT', quantity: 1, ...change })
    expect(await move({ quantity: 13 })).toEqual(text('Insufficient stock. Available: 12, Requested: 13'))
    expect(await move({ type: 'IN', quantity: MOST })).toEqual(text('Receipt exceeds the maximum stock quantity.'))
    expect(await move({ inventoryItemId: 999_999 })).toEqual(text('Inventory item not found.'))
    expect(await move({ quantity: 0 })).toEqual(field('Quantity'))
    expect(await move({ quantity: -4 })).toEqual(field('Quantity'))
    expect(await move({ type: 'ADJUSTMENT', quantity: -4 })).toEqual(field('Quantity'))
    expect((await move({ quantity: 1.5 })).status).toBe(400)
    expect(await move({ type: 'LOST' })).toEqual(field('Type'))
    expect(await move({ reason: 'x'.repeat(501) })).toEqual(field('Reason'))
    expect((await labels()).quantity).toBe(12)
    expect(await moves(id)).toHaveLength(before)
    expect((await move({ quantity: 12, reason: 'x'.repeat(500) })).status).toBe(200)
    expect((await labels()).quantity).toBe(0)
  })

  it('a delivery that does not fit is refused as a whole', async () => {
    const [first, second] = (await all()).filter((i) => i.quantity > 0)
    const supplierId = (await ids('supplier'))[0].id
    const { data: order } = await ask('post', '/api/purchaseorder', { supplierId, items: [{ inventoryItemId: first.id, quantity: 5, unitPrice: 1 }, { inventoryItemId: second.id, quantity: MOST, unitPrice: 0.01 }] })
    const go = (status: string) => ask('put', `/api/purchaseorder/${order.id}/status`, { status })
    await go('Approved')
    await go('Shipped')
    const before = (await moves(first.id)).length
    expect(await go('Delivered')).toEqual(text('Delivery exceeds the maximum stock quantity.'))
    expect((await all()).filter((i) => [first.id, second.id].includes(i.id)).map((i) => i.quantity)).toEqual([first.quantity, second.quantity])
    expect(await moves(first.id)).toHaveLength(before)
    expect((await ask('get', `/api/purchaseorder/${order.id}`)).data.status).toBe('Shipped')
    // It can still be cancelled, and then it is over.
    expect((await go('Cancelled')).status).toBe(200)
    expect(await go('Approved')).toEqual(text("Cannot transition from 'Cancelled' to 'Approved'."))
  })

  it('two lines for one product must fit together', async () => {
    const item = await labels()
    const supplierId = (await ids('supplier'))[0].id
    const line = { inventoryItemId: item.id, quantity: 1_500_000_000, unitPrice: 0.01 }
    const { data: order } = await ask('post', '/api/purchaseorder', { supplierId, items: [line, line] })
    for (const status of ['Approved', 'Shipped']) await ask('put', `/api/purchaseorder/${order.id}/status`, { status })
    expect(await ask('put', `/api/purchaseorder/${order.id}/status`, { status: 'Delivered' })).toEqual(text('Delivery exceeds the maximum stock quantity.'))
    expect((await labels()).quantity).toBe(12)
  })

  it('orders: a price, a whole number of units, a known supplier and known products', async () => {
    const { id } = await labels()
    const supplierId = (await ids('supplier'))[0].id
    const before = await orders()
    const order = (line: object, change: object = {}) => ask('post', '/api/purchaseorder', { supplierId, items: [{ inventoryItemId: id, quantity: 8, unitPrice: 14.99, ...line }], ...change })
    expect((await order({ unitPrice: 0 })).status).toBe(400)
    expect((await order({ unitPrice: -1 })).status).toBe(400)
    expect((await order({ quantity: 0 })).status).toBe(400)
    expect((await order({ quantity: 1.5 })).status).toBe(400)
    expect((await order({}, { items: [] })).status).toBe(400)
    expect(await order({}, { supplierId: 999_999 })).toEqual(text('Supplier not found.'))
    expect(await order({ inventoryItemId: 999_999 })).toEqual(text('Inventory item with ID 999999 not found.'))
    expect(await orders()).toBe(before)
    const { data } = await order({})
    expect((await ask('put', `/api/purchaseorder/${data.id}/status`, { status: 'Lost' })).status).toBe(400)
    expect(await ask('put', `/api/purchaseorder/${data.id}/status`, { status: 'Shipped' })).toEqual(text("Cannot transition from 'Pending' to 'Shipped'."))
    expect((await ask('get', `/api/purchaseorder/${data.id}`)).data).toMatchObject({ status: 'Pending', totalAmount: 119.92 })
    expect((await ask('delete', `/api/purchaseorder/${data.id}`)).status).toBe(200)
    const delivered = ((await ids('purchaseorder')) as unknown as { id: number; status: string }[]).find((o) => o.status === 'Delivered')!
    expect(await ask('delete', `/api/purchaseorder/${delivered.id}`)).toEqual(text('Cannot delete a delivered order.'))
  })

  it('categories: one of each name', async () => {
    const [first, second] = await ids('category')
    const taken = text(`A category named '${first.name}' already exists.`)
    expect(await ask('post', '/api/category', { name: first.name })).toEqual(taken)
    expect(await ask('put', `/api/category/${second.id}`, { name: first.name })).toEqual(taken)
    expect(await ask('post', '/api/category', { name: '  ' })).toEqual(field('Name'))
    expect(await ask('post', '/api/category', { name: 'x'.repeat(101) })).toEqual(field('Name'))
    expect(await ask('delete', `/api/category/${first.id}`)).toEqual(text('Cannot delete category with associated inventory items.'))
    expect((await ids('category')).filter((c) => c.name === first.name)).toHaveLength(1)
    expect((await ask('put', `/api/category/${first.id}`, { name: first.name, description: 'New words' })).status).toBe(200)
    const { data } = await ask('post', '/api/category', { name: 'Empty shelf' })
    expect((await ask('delete', `/api/category/${data.id}`)).status).toBe(200)
  })

  it('warehouses and suppliers: what they must have, and when they must stay', async () => {
    const [building] = await ids('warehouse')
    expect(await ask('post', '/api/warehouse', { name: 'New', capacity: -1 })).toEqual(field('Capacity'))
    expect((await ask('post', '/api/warehouse', { name: 'New', capacity: 1.5 })).status).toBe(400)
    expect(await ask('put', `/api/warehouse/${building.id}`, { name: '', capacity: 5 })).toEqual(field('Name'))
    expect(await ask('delete', `/api/warehouse/${building.id}`)).toEqual(text('Cannot delete warehouse with associated inventory items.'))
    // Two buildings may have the same name. The stock stays with the first.
    const { data: twin } = await ask('post', '/api/warehouse', { name: building.name, capacity: 100 })
    expect((await ids('warehouse')).find((w) => w.id === twin.id)).toMatchObject({ itemCount: 0, utilizationPercentage: 0 })
    expect((await ask('delete', `/api/warehouse/${twin.id}`)).status).toBe(200)

    expect(await ask('post', '/api/supplier', { name: 'New', contactEmail: 'nobody' })).toEqual(field('ContactEmail'))
    expect(await ask('post', '/api/supplier', { name: 'New', phone: 'call me' })).toEqual(field('Phone'))
    const suppliers = await ids('supplier') as unknown as { id: number; name: string; activeOrderCount: number }[]
    expect(await ask('delete', `/api/supplier/${suppliers.find((s) => s.activeOrderCount)!.id}`)).toEqual(text('Cannot delete supplier with active purchase orders.'))
    expect(await ask('delete', `/api/supplier/${suppliers.find((s) => !s.activeOrderCount)!.id}`)).toEqual(text('Cannot delete a supplier that has past purchase orders.'))
  })

  it('products: a refused edit changes nothing, not even the fields that were right', async () => {
    const { id, name } = await labels()
    const edit = (change: object) => ask('put', `/api/inventory/${id}`, change)
    expect(await edit({ name: 'Other', quantity: -1 })).toEqual(field('Quantity'))
    expect((await edit({ name: 'Other', quantity: 1.5 })).status).toBe(400)
    expect(await edit({ name: 'Other', unitPrice: -1 })).toEqual(field('UnitPrice'))
    expect(await edit({ name: 'Other', quantity: 5, categoryId: 999_999 })).toEqual(text('Category not found.'))
    expect(await edit({ name: 'Other', quantity: 5, warehouseId: 999_999 })).toEqual(text('Warehouse not found.'))
    expect((await edit({ name: 'Other', quantity: 5, expectedQuantity: 11 })).status).toBe(409)
    expect(await labels()).toMatchObject({ name, quantity: 12 })
    const before = (await moves(id)).length
    expect((await edit({ quantity: 5, expectedQuantity: 12 })).status).toBe(200)
    expect((await moves(id)).slice(0, 1)).toMatchObject([{ type: 'ADJUSTMENT', quantity: 5, reason: 'Quantity edited on the item' }])
    expect((await edit({ quantity: 5 })).status).toBe(200) // The same count again is no movement.
    expect(await moves(id)).toHaveLength(before + 1)
  })

  it('products: one of each SKU, in any case, and none is deleted with a history', async () => {
    const { id } = await labels()
    const add = (change: object) => ask('post', '/api/inventory', { sku: 'NEW-1', name: 'New', quantity: 1, unitPrice: 1, ...change })
    expect(await add({ sku: 'LBL-SHP-024 ' })).toEqual(text("An item with SKU 'LBL-SHP-024' already exists."))
    expect(await add({ sku: 'lbl-shp-024' })).toEqual(text("An item with SKU 'lbl-shp-024' already exists."))
    expect(await add({ sku: '' })).toEqual(field('SKU'))
    expect(await add({ name: '' })).toEqual(field('Name'))
    expect(await add({ reorderLevel: -1 })).toEqual(field('ReorderLevel'))
    expect(await add({ quantity: MOST + 1 }).then((r) => r.status)).toBe(400)
    expect(await add({ warehouseId: 999_999 })).toEqual(text('Warehouse not found.'))
    expect(await all()).toHaveLength(32)
    expect(await ask('delete', `/api/inventory/${id}`)).toEqual(text('Cannot delete an item that has stock movements or purchase orders.'))
    const { data } = await add({})
    expect(data).toMatchObject({ reorderLevel: 10, unitOfMeasure: 'EA', currencyCode: 'USD' })
    expect((await ask('delete', `/api/inventory/${data.id}`)).status).toBe(200)
    expect((await ask('delete', `/api/inventory/${data.id}`)).status).toBe(404)
  })

  it('transfers: the whole stock, between two buildings that are there', async () => {
    const item = await labels()
    const at = Object.fromEntries((await ids('warehouse')).map((w) => [w.name, w.id]))
    const source = at[item.warehouseName]
    const destination = Object.values(at).find((id) => id !== source)!
    const carry = (change: object) => ask('post', '/api/stockmovement/transfer', { inventoryItemId: item.id, quantity: 12, sourceWarehouseId: source, destinationWarehouseId: destination, ...change })
    const before = (await moves(item.id)).length
    expect(await carry({ destinationWarehouseId: source })).toEqual(text('Source and destination warehouses must be different.'))
    expect(await carry({ quantity: 0 })).toEqual(field('Quantity'))
    expect(await carry({ sourceWarehouseId: 999_999 })).toEqual(text('Source warehouse not found.'))
    expect(await carry({ destinationWarehouseId: 999_999 })).toEqual(text('Destination warehouse not found.'))
    expect(await carry({ inventoryItemId: 999_999 })).toEqual(text('Inventory item not found.'))
    expect(await carry({ quantity: 13 })).toEqual(text('Insufficient stock. Available: 12, Requested: 13'))
    expect(await carry({ quantity: 5 })).toEqual(text('An item can only be stored in one warehouse. Transfer the full quantity (12).'))
    expect(await moves(item.id)).toHaveLength(before)
    expect((await carry({})).status).toBe(200)
    expect(await carry({})).toEqual(text(`Item '${item.name}' is not located in the source warehouse.`)) // Sent twice, it moves once.
    expect(await moves(item.id)).toHaveLength(before + 2)
    expect((await labels()).quantity).toBe(12)
  })
})
