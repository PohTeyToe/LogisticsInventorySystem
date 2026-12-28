import { isAxiosError } from 'axios'
import type { QueryClient } from '@tanstack/react-query'
import { getSuppliers } from '../../api/suppliers'
import { createPurchaseOrder, getPurchaseOrder, updatePurchaseOrderStatus } from '../../api/purchaseOrders'
import { createStockMovement, reverseStockMovement } from '../../api/stockMovements'
import { updateInventoryItem } from '../../api/inventory'
import {
  markOwn,
  showItems,
  showMovement,
  refreshSoon,
  STOCK_VIEWS,
  writeAhead,
} from '../../hooks/queries/stockWrites'
import { showOrder } from '../../hooks/queries/usePurchaseOrderQueries'
import { NEXT_STATUS, isOpen } from '../floor/orders'
import { resolve, type Job, type Undo } from './journal'
import type { Stock } from './stock'

export class Refusal extends Error {}
export async function save(
  job: Job,
  stock: Stock,
  client: QueryClient,
  persist: () => void,
  checkCopy: () => void,
) {
  const change = resolve(job, stock)
  const key = job.number
  const item = (sku: string) => {
    const i = stock.items.find((i) => i.sku === sku)
    if (!i) throw new Refusal('This product is no longer here.')
    return i
  }
  let undo: Undo | undefined, orderId: number | undefined
  checkCopy()
  await writeAhead(client, async () => {
    switch (change.kind) {
      case 'stock': {
        const { from, to, sku } = change
        const movement = await createStockMovement(
          {
            inventoryItemId: item(sku).id,
            type: to < from ? 'OUT' : 'IN',
            quantity: Math.abs(to - from),
            expectedStock: from,
            reason: to < from ? 'Taken from the stack' : 'Returned to the stack',
          },
          key,
        )
        showItems(client, (i) => (i.sku === sku && i.quantity === from ? { ...i, quantity: to } : i))
        showMovement(client, movement)
        undo = to < from ? { kind: 'reverse', id: movement.id } : { kind: 'stock', sku, from: to, to: from }
        break
      }
      case 'line': {
        const i = item(change.sku)
        if (i.reorderLevel !== change.from && i.reorderLevel !== change.to)
          throw new Refusal('The line has moved elsewhere. Check the new level.')
        const result = await updateInventoryItem(i.id, {
          reorderLevel: change.to,
          expectedQuantity: i.quantity,
        })
        markOwn(client, 'item ' + i.id + ' Updated')
        // The edit response can omit the warehouse and category names.
        showItems(client, (row) => (row.id === i.id ? { ...row, reorderLevel: result.reorderLevel } : row))
        undo = { ...change, from: change.to, to: change.from }
        break
      }
      case 'reverse': {
        try {
          const movement = await reverseStockMovement(change.id, key)
          showItems(client, (i) =>
            i.sku === movement.itemSku && !stock.movements.some((m) => m.id === movement.id)
              ? { ...i, quantity: i.quantity + movement.quantity }
              : i,
          )
          showMovement(client, movement)
        } catch (error) {
          if (!isAxiosError(error) || error.response?.status !== 409) throw error
        }
        break
      }
      case 'send': {
        if (!job.supplierId) {
          const suppliers = await getSuppliers()
          // A single slip goes to the supplier who has filled the most of these lines before.
          const names = change.lines.map(
            (l) => stock.orders.find((o) => o.items.some((i) => i.itemSku === l.sku))?.supplierName,
          )
          const score = (name: string) => names.filter((n) => n === name).length
          const supplier = suppliers.sort(
            (a, b) => score(b.name) - score(a.name) || a.name.localeCompare(b.name),
          )[0]
          if (!supplier) throw new Refusal('Add a supplier before sending an order.')
          job.supplierId = supplier.id
          persist()
        }
        checkCopy()
        const order = await createPurchaseOrder(
          {
            supplierId: job.supplierId,
            items: change.lines.map((l) => ({
              inventoryItemId: item(l.sku).id,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
            })),
          },
          key,
        )
        showOrder(client, order)
        orderId = order.id
        if (isOpen(order)) undo = { kind: 'cancel', id: order.id }
        break
      }
      case 'cancel':
      case 'receive': {
        const { id } = change
        if (id <= 0) throw new Refusal('This load could not be matched to an order. Check Purchase Orders.')
        let order = await getPurchaseOrder(id)
        if (change.kind === 'cancel' && order.status !== 'Cancelled') {
          checkCopy()
          order = await updatePurchaseOrderStatus(id, 'Cancelled', key)
        } else if (change.kind === 'receive') {
          if (order.status === 'Cancelled') throw new Refusal('The order was cancelled.')
          while (isOpen(order)) {
            checkCopy()
            const status = NEXT_STATUS[order.status]!
            order = await updatePurchaseOrderStatus(id, status, key + '-' + status)
          }
          if (stock.orders.some((o) => o.id === id && isOpen(o)))
            showItems(client, (i) => {
              const n = order.items.reduce((sum, l) => sum + (l.itemSku === i.sku ? l.quantity : 0), 0)
              return n ? { ...i, quantity: i.quantity + n } : i
            })
        }
        orderId = id
        showOrder(client, order)
        break
      }
    }
  })
  refreshSoon(client, [...STOCK_VIEWS, 'purchaseOrders'], { own: true })
  return { undo, orderId }
}
