import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { useKeepFocus } from '../../hooks/useKeepFocus';
import { useOnce } from '../../hooks/useOnce';
import { useUpdatePurchaseOrderStatus } from '../../hooks/queries/usePurchaseOrderQueries';
import { useSuppliersList } from '../../hooks/queries/useSupplierQueries';
import { formatCurrency } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import { describeWriteError } from '../../utils/writeError';
import { NEXT, UNCONFIRMED, likelySupplier, openOrdersFor, suggestedQuantity, unitsOf } from './orders';
import Piece from './Piece';
import { isLow } from './stack';
import type { Change, Failure } from './useChanges';
import styles from './StackCard.module.css';

interface StackCardProps {
  item: InventoryItem;
  /** The units that the stack shows at this moment. */
  units: number;
  /** A hand is on it, so there is nothing to do here. */
  held: boolean;
  items: InventoryItem[];
  orders: PurchaseOrder[];
  /** What was last done to this stack and can be taken back. */
  change?: Change;
  /** What went wrong and nobody has seen yet, here or on another stack. */
  failure?: Failure;
  /** Units that have just been delivered. */
  arrived?: number;
  supplier?: number;
  /** Units that were pulled up, when nobody knows yet who delivers them. */
  asking?: number;
  onSupplier: (id: number) => void;
  onOrder: (units: number) => void;
  onUndo: (change: Change) => void;
  onSeen: (failure: Failure) => void;
  /** An order has taken a step, and it is not something that was only just done any more. */
  onStep: (order: PurchaseOrder, delivered: boolean) => void;
  onFail: (text: string) => void;
}

/** Where the focus goes when the button that had it is gone: the next step, or else the name, where another Enter does nothing. */
const FOCUS = ['[data-next]', '[data-rest]'];
const n = (value: number) => value.toLocaleString();

/** The chosen stack: what it is, what has just happened to it, and the one step that makes sense next. */
export default function StackCard({ item, units, held, items, orders, change, failure, arrived, supplier, asking, onSupplier, onOrder, onUndo, onSeen, onStep, onFail }: StackCardProps) {
  const { data: suppliers = [], isError } = useSuppliersList();
  const update = useUpdatePurchaseOrderStatus();
  const once = useOnce();
  const area = useRef<HTMLElement>(null);
  useKeepFocus(area, FOCUS);

  const { quantity, reorderLevel, sku } = item;
  const open = openOrdersFor(orders, sku);
  // The step is for the order that the words are about, or else for the one that is closest to arriving.
  const order = open.find((o) => o.id === change?.orderId) ?? open[0];
  const total = open.reduce((sum, o) => sum + unitsOf(o, sku), 0);
  const from = supplier || (likelySupplier(item, orders, items, suppliers)?.id ?? 0);
  const step = order && NEXT[order.status];
  const advance = () => order && step && void once(`${order.id} ${step.status}`, () => update.mutateAsync({ id: order.id, status: step.status })).then(
    (sent) => { if (sent) onStep(order, step.status === 'Delivered'); },
    (e) => onFail(`${item.name}: ${describeWriteError(e, 'The order was not changed.', UNCONFIRMED)}`),
  );

  const said = change ? { saving: change.doing, saved: change.done, undoing: change.undoing }[change.state]
    : arrived ? (units === quantity ? `${n(arrived)} delivered.` : `${n(arrived)} coming down.`)
    : order ? `${n(unitsOf(order, sku))}${open.length > 1 ? ` of ${n(total)}` : ''} on order, ${order.status.toLowerCase()}.`
    : isLow(item) ? (quantity === 0 ? 'None left.' : quantity === reorderLevel ? 'At the reorder level.' : `${n(reorderLevel - quantity)} below the reorder level.`)
    : `Reorder at ${n(reorderLevel)}.`;
  const busy = !!change && change.state !== 'saved';
  const main = step ? { label: update.isPending ? step.sending : step.label, go: advance }
    : isLow(item) && !arrived ? { label: `Order ${n(suggestedQuantity(item))} more`, go: () => onOrder(suggestedQuantity(item)) } : undefined;

  return (
    <section ref={area} className={styles.card} aria-label="Chosen product">
      <div className={styles.top}>
        <Piece sku={sku} width={52} className={styles.picture} />
        <h3 tabIndex={-1} data-rest>{item.name}</h3>
        <p className={isLow({ quantity: units, reorderLevel }) ? styles.few : ''}><b data-units>{n(units)}</b> in stock</p>
      </div>
      {failure ? (
        <div className={styles.now} role="alert">
          <p>{failure.text}</p>
          <button type="button" className={styles.main} onClick={() => onSeen(failure)}>OK</button>
        </div>
      ) : asking ? (
        <div className={styles.now}>
          <label>Who delivers it?
            <select value={from} onChange={(e) => onSupplier(Number(e.target.value))}>
              {!from && <option value={0}>{isError ? 'Suppliers not loaded' : 'Choose'}</option>}
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <button type="button" className={styles.main} aria-disabled={!from} onClick={() => { if (from) onOrder(asking); }}>Order {n(asking)}</button>
        </div>
      ) : (
        <div className={`${styles.now} ${held ? styles.held : ''}`}>
          <p aria-live="polite">{said}{change && <button type="button" data-undo className={styles.undo} aria-disabled={change.state === 'undoing'} onClick={() => onUndo(change)}>Undo</button>}</p>
          {/* The same button all the way, so that the focus stays on it. While something is saved, it waits. */}
          {main && <button type="button" data-next className={styles.main} aria-disabled={busy} aria-busy={busy || update.isPending} onClick={() => { if (!busy) main.go(); }}>{main.label}</button>}
        </div>
      )}
      <details className={styles.more}>
        <summary>Details</summary>
        <p>{item.description}</p>
        <dl>
          <div><dt>Reorder at</dt><dd>{n(reorderLevel)}</dd></div>
          <div><dt>Each</dt><dd>{formatCurrency(item.unitPrice, 2)}</dd></div>
          <div><dt>Value</dt><dd>{formatCurrency(units * item.unitPrice, 2)}</dd></div>
          <div><dt>SKU</dt><dd>{sku}</dd></div>
        </dl>
        <label>Supplier for the next order
          <select value={from} onChange={(e) => onSupplier(Number(e.target.value))}>
            {!from && <option value={0}>{isError ? 'Suppliers not loaded' : 'Choose a supplier'}</option>}
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {open.length > 0 && <Link to="/purchase-orders">{open.length === 1 ? 'The order' : `All ${open.length} orders`}</Link>}
      </details>
    </section>
  );
}
