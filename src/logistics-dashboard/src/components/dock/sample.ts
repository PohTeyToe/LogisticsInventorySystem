import guest from '../../sample/guest.json'
import type { Stock } from './stock'
import type { StockMovement, PurchaseOrderStatus } from '../../types'
import { utc } from './past'

/** Keep the same relative dates as a brand-new guest copy, even before the API answers. */
export function previewStock(today = Date.now()): Stock {
  const shift = today - Date.parse(guest.capturedAt)
  const date = (s: string) => new Date(utc(s) + shift).toISOString()
  return {
    items: guest.items,
    orders: guest.orders.map((o) => ({
      ...o,
      orderDate: date(o.orderDate),
      status: o.status as PurchaseOrderStatus,
      items: o.items.map((i) => ({ ...i, itemSku: i.itemSKU })),
    })),
    movements: guest.movements.map((m) => ({
      ...m,
      timestamp: date(m.timestamp),
      itemSku: m.itemSKU,
      type: m.type as StockMovement['type'],
    })),
    today,
  }
}
export const sample = previewStock()
