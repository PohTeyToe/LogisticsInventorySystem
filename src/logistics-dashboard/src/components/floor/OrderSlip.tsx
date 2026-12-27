import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCreatePurchaseOrder, useUpdatePurchaseOrderStatus } from '../../hooks/queries/usePurchaseOrderQueries';
import { useSuppliersList } from '../../hooks/queries/useSupplierQueries';
import { formatCurrency } from '../../hooks/useSettings';
import { describeWriteError } from '../../utils/writeError';
import { orderNumber } from '../../utils/orderNumber';
import type { InventoryItem, PurchaseOrder, PurchaseOrderStatus } from '../../types';
import { STEPS, likelySupplier, suggestedQuantity, unitsOf } from './orders';
import { wantsStillness } from './stack';
import styles from './ItemLabel.module.css';

const NEXT: Partial<Record<PurchaseOrderStatus, { status: PurchaseOrderStatus; label: string }>> = {
  Pending: { status: 'Approved', label: 'Approve the order' },
  Approved: { status: 'Shipped', label: 'Mark as shipped' },
  Shipped: { status: 'Delivered', label: 'Receive the delivery' },
};
const UNCONFIRMED = 'No answer from the server. Check the purchase orders before you try again.';

/** On a phone the paper can come out below the window. Follows it down, just far enough and after the pieces have flown. */
function useInSight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const timer = setTimeout(() => ref.current?.scrollIntoView?.({ block: 'nearest', behavior: wantsStillness() ? 'instant' : 'smooth' }), 650);
    return () => clearTimeout(timer);
  }, []);
  return ref;
}

/** The order that a product in the yellow needs, filled in. */
export function DraftSlip({ item, items, orders }: { item: InventoryItem; items: InventoryItem[]; orders: PurchaseOrder[] }) {
  const { data: suppliers = [], isError } = useSuppliersList();
  const create = useCreatePurchaseOrder();
  const paper = useInSight<HTMLFormElement>();
  const [typed, setTyped] = useState<string>();
  const [chosen, setChosen] = useState<number>();
  const quantity = typed === undefined ? suggestedQuantity(item) : Number(typed);
  const supplierId = chosen ?? likelySupplier(item, orders, items, suppliers)?.id ?? 0;
  const valid = Number.isInteger(quantity) && quantity > 0;

  return (
    <form
      ref={paper}
      className={styles.slip}
      aria-label={`Order for ${item.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && supplierId && !create.isPending) create.mutate({ supplierId, items: [{ inventoryItemId: item.id, quantity, unitPrice: item.unitPrice }] });
      }}
    >
      <div className={styles.slipHead}><b>Purchase order</b><span>Draft</span></div>
      <label className={styles.slipRow}>
        <span>From</span>
        <select value={supplierId} onChange={(e) => setChosen(Number(e.target.value))}>
          {!supplierId && <option value={0}>{isError ? 'Suppliers not loaded' : 'Choose a supplier'}</option>}
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label className={styles.slipRow}>
        <span>Order</span>
        <input type="number" inputMode="numeric" min={1} value={typed ?? quantity} aria-label="Units to order" onChange={(e) => setTyped(e.target.value)} />
        <span className={styles.sum}>× {formatCurrency(item.unitPrice, 2)} = <b>{valid ? formatCurrency(quantity * item.unitPrice, 2) : '–'}</b></span>
      </label>
      {create.isError && <p role="alert" className={styles.problem}>{describeWriteError(create.error, 'Not ordered. Check the supplier and the units.', UNCONFIRMED)}</p>}
      <button type="submit" className={styles.main} disabled={!valid || !supplierId || create.isPending}>
        {create.isPending ? 'Placing the order' : valid ? `Order ${quantity.toLocaleString()}` : 'Enter how many'}
      </button>
    </form>
  );
}

/** An order on its way to the floor, and its next step. */
export function OrderSlip({ order, item }: { order: PurchaseOrder; item: InventoryItem }) {
  const update = useUpdatePurchaseOrderStatus();
  const paper = useInSight<HTMLDivElement>();
  const next = NEXT[order.status];
  const others = order.items.filter((line) => line.itemSku !== item.sku);

  return (
    <div ref={paper} className={styles.slip} role="group" aria-label={`Order ${orderNumber(order.id)}`}>
      <div className={styles.slipHead}>
        <b>{orderNumber(order.id)}</b>
        <Link to="/purchase-orders">All orders</Link>
      </div>
      <p className={styles.slipText}><b>{unitsOf(order, item.sku).toLocaleString()} on order</b> from {order.supplierName}</p>
      <ol className={styles.steps}>
        {STEPS.map((step, i) => (
          <li key={step} className={i <= STEPS.indexOf(order.status) ? styles.done : ''} aria-current={step === order.status ? 'step' : undefined}>{step}</li>
        ))}
      </ol>
      {others.length > 0 && <p className={styles.slipText}>Also brings {others.map((l) => `${l.quantity.toLocaleString()} ${l.itemName}`).join(' and ')}.</p>}
      {update.isError && <p role="alert" className={styles.problem}>{describeWriteError(update.error, 'The order was not changed.', UNCONFIRMED)}</p>}
      {next && (
        <button type="button" className={styles.main} disabled={update.isPending} onClick={() => update.mutate({ id: order.id, status: next.status })}>{next.label}</button>
      )}
    </div>
  );
}
