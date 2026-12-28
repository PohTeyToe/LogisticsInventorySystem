import type { InventoryItem, PurchaseOrder, StockMovement } from '../../types'
import { isOpen, suggestedQuantity } from '../floor/orders'
import { product } from './names'

export type Item = Pick<
  InventoryItem,
  'id' | 'sku' | 'name' | 'quantity' | 'reorderLevel' | 'warehouseName' | 'unitPrice' | 'currencyCode'
>
export type Order = Pick<PurchaseOrder, 'id' | 'orderDate' | 'status' | 'supplierName'> & {
  items: Pick<PurchaseOrder['items'][number], 'itemSku' | 'quantity' | 'unitPrice'>[]
}
export interface Stock {
  items: Item[]
  orders: Order[]
  movements: StockMovement[]
  today: number
}
export interface Good extends Item {
  key: string
  incoming: number
}
export interface Load {
  id: number
  lines: { i: Good; n: number }[]
  order: Order
}
export type Change =
  | { kind: 'stock' | 'line'; sku: string; from: number; to: number }
  | { kind: 'send'; lines: { sku: string; quantity: number; unitPrice: number }[] }
  | { kind: 'receive'; id: number }

export const low = (g: Good) => g.quantity <= g.reorderLevel
export const needs = (g: Good) => g.quantity + g.incoming <= g.reorderLevel
export const amount = (g: Good) => suggestedQuantity({ ...g, quantity: g.quantity + g.incoming })
export const purchase = (goods: Good[]): Change => ({
  kind: 'send',
  lines: goods.filter(needs).map((g) => ({ sku: g.sku, quantity: amount(g), unitPrice: g.unitPrice })),
})

const money = new Map<string, Intl.NumberFormat>()
function price(value: number, code?: string | null) {
  const currency = /^[A-Z]{3}$/.test(code ?? '') ? code! : 'USD'
  if (!money.has(currency))
    money.set(currency, new Intl.NumberFormat('en-US', { style: 'currency', currency }))
  return money.get(currency)!.format(value)
}

/** Use the same quantities as purchase(). Never add amounts in different currencies. */
export function orderSlip(missing: Good[]) {
  const lines = missing.map((i) => ({
    i,
    n: amount(i),
    price: price(amount(i) * i.unitPrice, i.currencyCode),
  }))
  const totals = new Map<string, number>()
  for (const { i, n } of lines) {
    const currency = i.currencyCode || 'USD'
    totals.set(currency, (totals.get(currency) ?? 0) + n * i.unitPrice)
  }
  const total = [...totals].map(([currency, sum]) => price(sum, currency)).join(' + ')
  const review = lines.length > 4 || lines.some(({ i }) => !i.key) || totals.size > 1
  const description = lines.map(({ i, n, price }) => n + ' ' + i.name + ' for ' + price).join(', ')
  return { lines, total, review, description }
}
export type Slip = ReturnType<typeof orderSlip>

/** Identity on the dock is the SKU. A fresh guest's database IDs can all differ from the sample's. */
export function manifest(stock: Stock) {
  const goods = stock.items.map<Good>((i) => ({ ...i, ...product(i.sku, i.name), incoming: 0 }))
  const index = new Map(goods.map((i) => [i.sku, i]))
  const loads: Load[] = []
  for (const order of stock.orders.filter(isOpen)) {
    const lines: Load['lines'] = []
    for (const { itemSku, quantity } of order.items) {
      const i = index.get(itemSku)
      if (i) {
        i.incoming += quantity
        const existing = lines.find((line) => line.i === i)
        if (existing) existing.n += quantity
        else lines.push({ i, n: quantity })
      }
    }
    if (lines.length)
      loads.push({ id: order.id, order, lines: lines.sort((a, b) => Number(low(b.i)) - Number(low(a.i))) })
  }
  loads.sort((a, b) => Number(low(b.lines[0].i)) - Number(low(a.lines[0].i)))
  const belt = goods.filter(low).sort((a, b) => Number(!needs(a)) - Number(!needs(b)))
  return { goods, index, loads, belt, missing: goods.filter(needs) }
}
export type Manifest = ReturnType<typeof manifest>

/** Project one hand gesture without mutating query results. Negative IDs exist only until the write returns. */
export function project(stock: Stock, change: Change, tempId = -1): Stock {
  const { orders, items } = stock
  switch (change.kind) {
    case 'stock':
    case 'line':
      return {
        ...stock,
        items: items.map((i) =>
          i.sku !== change.sku
            ? i
            : { ...i, [change.kind === 'stock' ? 'quantity' : 'reorderLevel']: change.to },
        ),
      }
    case 'send':
      return {
        ...stock,
        orders: [
          {
            id: tempId,
            status: 'Pending',
            supplierName: '',
            orderDate: new Date().toISOString(),
            items: change.lines.map((l) => ({ ...l, itemSku: l.sku })),
          },
          ...orders,
        ],
      }
    case 'receive': {
      const load = orders.find((o) => o.id === change.id && isOpen(o))
      if (!load) return stock
      return {
        ...stock,
        orders: orders.filter((o) => o !== load),
        items: items.map((i) => ({
          ...i,
          quantity:
            i.quantity + load.items.reduce((sum, l) => sum + (l.itemSku === i.sku ? l.quantity : 0), 0),
        })),
      }
    }
  }
}
