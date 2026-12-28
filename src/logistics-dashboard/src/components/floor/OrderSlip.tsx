import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCreatePurchaseOrder, useUpdatePurchaseOrderStatus } from '../../hooks/queries/usePurchaseOrderQueries';
import { useOnce } from '../../hooks/useOnce';
import { useSuppliersList } from '../../hooks/queries/useSupplierQueries';
import { formatCurrency } from '../../hooks/useSettings';
import { wholeNumber, wholeProblem } from '../../utils/numbers';
import { describeWriteError } from '../../utils/writeError';
import { orderNumber } from '../../utils/orderNumber';
import type { InventoryItem, PurchaseOrder, PurchaseOrderStatus } from '../../types';
import { STEPS, likelySupplier, suggestedQuantity, unitsOf } from './orders';
import { wantsStillness } from './stack';
import styles from './ItemLabel.module.css';

const NEXT: Partial<Record<PurchaseOrderStatus, { status: PurchaseOrderStatus; label: string; sending: string }>> = {
  Pending: { status: 'Approved', label: 'Approve the order', sending: 'Approving' },
  Approved: { status: 'Shipped', label: 'Mark as shipped', sending: 'Shipping' },
  Shipped: { status: 'Delivered', label: 'Receive the delivery', sending: 'Receiving' },
};
export const UNCONFIRMED = 'No answer from the server. Check the purchase orders before you try again.';

/** On a phone the paper can come out below the window. Follows it down, just far enough and after the pieces have flown. */
function useInSight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    // Only for someone who is down there at the buttons, and not for a hand on the floor.
    if (!ref.current?.parentElement?.contains(document.activeElement)) return;
    const timer = setTimeout(() => ref.current?.scrollIntoView?.({ block: 'nearest', behavior: wantsStillness() ? 'instant' : 'smooth' }), 850);
    return () => clearTimeout(timer);
  }, []);
  return ref;
}

/** The order that a product in the yellow needs, filled in. */
export function DraftSlip({ item, items, orders, units, onOrdered }: { item: InventoryItem; items: InventoryItem[]; orders: PurchaseOrder[]; units?: number; onOrdered?: () => void }) {
  const { data: suppliers = [], isError } = useSuppliersList();
  const create = useCreatePurchaseOrder();
  const once = useOnce();
  const paper = useInSight<HTMLFormElement>();
  const [typed, setTyped] = useState<string>();
  const [chosen, setChosen] = useState<number>();
  const quantity = typed === undefined ? units ?? suggestedQuantity(item) : wholeNumber(typed);
  const supplierId = chosen ?? likelySupplier(item, orders, items, suppliers)?.id ?? 0;
  const problem = wholeProblem(quantity, 1);
  const ready = !problem && supplierId > 0;

  return (
    <form
      ref={paper}
      className={styles.slip}
      aria-label={`Order for ${item.name}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        // The order that comes back takes the place of this slip.
        void once('order', () => create.mutateAsync({ supplierId, items: [{ inventoryItemId: item.id, quantity, unitPrice: item.unitPrice }] })).then(onOrdered).catch(() => { /* Shown below. */ });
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
      <div className={styles.slipOrder}>
        <input inputMode="numeric" autoComplete="off" value={typed ?? quantity} aria-label="Units to order" aria-invalid={!!problem} onChange={(e) => setTyped(e.target.value)} />
        <span>× {formatCurrency(item.unitPrice, 2)}<b>{problem ? '–' : formatCurrency(quantity * item.unitPrice, 2)}</b></span>
        <button type="submit" data-next className={styles.main} aria-disabled={!ready}>
          {create.isPending ? 'Ordering' : problem ? 'How many?' : `Order ${quantity.toLocaleString()}`}
        </button>
      </div>
      {problem && <p role="alert" className={styles.problem}>{problem}</p>}
      {create.isError && <p role="alert" className={styles.problem}>{describeWriteError(create.error, 'Not ordered. Check the supplier and the units.', UNCONFIRMED)}</p>}
    </form>
  );
}

const Steps = ({ at }: { at: PurchaseOrderStatus }) => (
  <ol className={styles.steps}>
    {STEPS.map((step, i) => (
      <li key={step} className={i <= STEPS.indexOf(at) ? styles.done : ''} aria-current={step === at ? 'step' : undefined}>{step}</li>
    ))}
  </ol>
);

/** What an order has just brought, for as long as the pieces take to land and a moment more. */
export function DeliveredSlip({ order, item }: { order: PurchaseOrder; item: InventoryItem }) {
  return (
    <div data-next tabIndex={-1} className={styles.slip} role="group" aria-label={`Order ${orderNumber(order.id)}`}>
      <div className={styles.slipHead}>
        <b>{orderNumber(order.id)}</b>
        <Link to="/purchase-orders">All orders</Link>
      </div>
      <Steps at="Delivered" />
      <p role="status" className={styles.brought}><b>+{unitsOf(order, item.sku).toLocaleString()} delivered</b> from {order.supplierName}</p>
    </div>
  );
}

/** An order on its way to the floor, and its next step. */
export function OrderSlip({ order, item, onDelivered }: { order: PurchaseOrder; item: InventoryItem; onDelivered: (order: PurchaseOrder) => void }) {
  const once = useOnce();
  const update = useUpdatePurchaseOrderStatus();
  const paper = useInSight<HTMLDivElement>();
  const next = NEXT[order.status];
  const go = (to: NonNullable<typeof next>) => once(to.status, () => update.mutateAsync({ id: order.id, status: to.status }))
    .then((sent) => { if (sent && to.status === 'Delivered') onDelivered(order); }, () => { /* Shown below. */ });
  const others = order.items.filter((line) => line.itemSku !== item.sku);

  return (
    <div ref={paper} className={styles.slip} role="group" aria-label={`Order ${orderNumber(order.id)}`}>
      <div className={styles.slipHead}>
        <b>{orderNumber(order.id)}</b>
        <Link to="/purchase-orders">All orders</Link>
      </div>
      <Steps at={order.status} />
      <p className={styles.slipText}>
        <b>{unitsOf(order, item.sku).toLocaleString()} on order</b> from {order.supplierName}
        {others.length > 0 && <>, with {others.map((l) => `${l.quantity.toLocaleString()} ${l.itemName}`).join(' and ')}</>}.
      </p>
      {update.isError && <p role="alert" className={styles.problem}>{describeWriteError(update.error, 'The order was not changed.', UNCONFIRMED)}</p>}
      {next && (
        <button type="button" data-next className={styles.main} aria-busy={update.isPending} onClick={() => void go(next)}>{update.isPending ? next.sending : next.label}</button>
      )}
    </div>
  );
}
