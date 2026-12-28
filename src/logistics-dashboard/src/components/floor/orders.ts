import type { InventoryItem, PurchaseOrder, PurchaseOrderStatus, Supplier } from '../../types';

export const STEPS: PurchaseOrderStatus[] = ['Pending', 'Approved', 'Shipped', 'Delivered'];
/** Where an order goes next, and what the button does that sends it there. */
export const NEXT_STATUS: Partial<Record<PurchaseOrderStatus, PurchaseOrderStatus>> = { Pending: 'Approved', Approved: 'Shipped', Shipped: 'Delivered' };
export const STEP: Partial<Record<PurchaseOrderStatus, string>> = { Pending: 'Approve', Approved: 'Ship', Shipped: 'Deliver' };
/** The same step where there is room for the whole of it. */
export const NEXT: Partial<Record<PurchaseOrderStatus, { status: PurchaseOrderStatus; label: string; sending: string }>> = {
  Pending: { status: 'Approved', label: 'Approve the order', sending: 'Approving' },
  Approved: { status: 'Shipped', label: 'Mark as shipped', sending: 'Shipping' },
  Shipped: { status: 'Delivered', label: 'Receive the delivery', sending: 'Receiving' },
};
export const UNCONFIRMED = 'No answer from the server. Check the purchase orders before you try again.';
/** Not delivered yet, and still coming. */
export const isOpen = (order: Pick<PurchaseOrder, 'status'>) => order.status !== 'Delivered' && order.status !== 'Cancelled';

/** Orders that will bring this product, the next one to arrive first. */
export const openOrdersFor = (orders: PurchaseOrder[], sku: string) =>
  orders.filter((o) => isOpen(o) && o.items.some((line) => line.itemSku === sku)).sort((a, b) => STEPS.indexOf(b.status) - STEPS.indexOf(a.status) || a.id - b.id);

export const unitsOf = (order: PurchaseOrder, sku: string) => order.items.filter((line) => line.itemSku === sku).reduce((sum, line) => sum + line.quantity, 0);

export function unitsOnOrder(orders: PurchaseOrder[]) {
  const units = new Map<string, number>();
  for (const order of orders.filter(isOpen)) for (const line of order.items ?? []) units.set(line.itemSku, (units.get(line.itemSku) ?? 0) + line.quantity);
  return units;
}

/** Enough to stand at twice the reorder level. */
export const suggestedQuantity = (item: Pick<InventoryItem, 'quantity' | 'reorderLevel'>) => Math.max(1, item.reorderLevel * 2 - item.quantity);

/** Who delivered this product last, or else its category. */
export function likelySupplier(item: InventoryItem, orders: PurchaseOrder[], items: InventoryItem[], suppliers: Supplier[]) {
  const latest = [...orders].sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  const category = new Map(items.map((i) => [i.sku, i.categoryName]));
  const order = latest.find((o) => o.items.some((l) => l.itemSku === item.sku)) ?? latest.find((o) => o.items.some((l) => category.get(l.itemSku) === item.categoryName));
  return suppliers.find((s) => s.name === order?.supplierName);
}
