import guest from '../../sample/guest.json'
import type { Stock } from './stock'
import type { StockMovement, PurchaseOrderStatus } from '../../types'

export const sample: Stock = {
  items: guest.items,
  orders: guest.orders.map((o) => ({
    ...o,
    status: o.status as PurchaseOrderStatus,
    items: o.items.map((i) => ({ ...i, itemSku: i.itemSKU })),
  })),
  movements: guest.movements.map((m) => ({
    ...m,
    itemSku: m.itemSKU,
    type: m.type as StockMovement['type'],
  })),
  today: Date.parse(guest.capturedAt),
}
