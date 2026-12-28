import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useKeepFocus } from '../../hooks/useKeepFocus';
import { useSuppliersList } from '../../hooks/queries/useSupplierQueries';
import { formatCurrency } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import { likelySupplier, suggestedQuantity, unitsOf } from './orders';
import Piece from './Piece';
import { isLow } from './stack';
import type { Change, Failure } from './useChanges';
import styles from './StackCard.module.css';

interface StackCardProps {
  item: InventoryItem;
  /** The units that the stack shows at this moment. */
  units: number;
  /** Which way a hand pulls it at this moment, and whether it does so with the keys. */
  pulling: { way: number; keyed?: boolean };
  items: InventoryItem[];
  orders: PurchaseOrder[];
  /** The one order that the words and the button are about. */
  order?: PurchaseOrder;
  /** All that bring this product. */
  open: PurchaseOrder[];
  receiving: boolean;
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
  onReceive: (order: PurchaseOrder) => void;
}

/** Where the focus goes when the button that had it is gone: the next step, or else the name, where another Enter does nothing. */
const FOCUS = ['[data-next]', '[data-rest]'];
const n = (value: number) => value.toLocaleString();

/** The chosen stack: what it is, what has just happened to it, and the one step that makes sense next. */
export default function StackCard({ item, units, pulling, items, orders, order, open, receiving, change, failure, arrived, supplier, asking, onSupplier, onOrder, onUndo, onSeen, onReceive }: StackCardProps) {
  const { data: suppliers = [], isError } = useSuppliersList();
  const area = useRef<HTMLElement>(null);
  useKeepFocus(area, FOCUS);

  const { quantity, reorderLevel, sku } = item;
  const total = open.reduce((sum, o) => sum + unitsOf(o, sku), 0);
  const from = supplier || (likelySupplier(item, orders, items, suppliers)?.id ?? 0);

  const coming = order && (open.length > 1 ? `${n(unitsOf(order, sku))} of ${n(total)} on order.` : `${n(unitsOf(order, sku))} on order.`);
  const said = pulling.way ? `${pulling.keyed ? 'Press Enter' : 'Let go'} to ${pulling.way > 0 ? 'order' : 'use'} them.`
    : change ? { saving: change.doing, saved: change.done, undoing: change.undoing }[change.state]
    : arrived ? (units === quantity ? `${n(arrived)} delivered.` : `${n(arrived)} coming down.`)
    : coming ?? (isLow(item) ? (quantity === 0 ? 'None left.' : quantity === reorderLevel ? 'At the reorder level.' : `${n(reorderLevel - quantity)} below the reorder level.`)
    : `Reorder at ${n(reorderLevel)}.`);
  const busy = receiving || (!!change && change.state !== 'saved');
  const refill = suggestedQuantity(item);
  // Whoever receives an order receives all of it, so the card says what else comes with it.
  const others = order?.items.filter((line) => line.itemSku !== sku).map((line) => `${n(line.quantity)} ${line.itemName}`) ?? [];
  const also = others.length > 2 ? `${others[0]} and ${others.length - 1} other products` : others.join(' and ');
  /** An order that stood here when the card came. The button of any other one waits until its words have been there. */
  const [first] = useState(order?.id);
  const stuck = failure?.orderId ? open.find((o) => o.id === failure.orderId) : undefined;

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
          {stuck
            ? <button type="button" data-next className={styles.main} onClick={() => onReceive(stuck)}>Try again</button>
            : <button type="button" className={styles.main} onClick={() => onSeen(failure)}>OK</button>}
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
        <div className={styles.now}>
          <p aria-live="polite">{said}{change && !pulling.way && !receiving && <button type="button" data-undo className={styles.undo} aria-disabled={change.state === 'undoing'} onClick={() => onUndo(change)}>Undo</button>}
            {change && !change.ordering && coming && !pulling.way && <span className={styles.also}>{coming}</span>}
            {also && !pulling.way && <span className={styles.also}>Also brings {also}.</span>}
          </p>
          {!pulling.way && (order
            ? <Receive key={order.id} order={order} busy={busy} late={order.id !== first && !(change?.pulled && change.orderId === order.id)} receiving={receiving} onReceive={onReceive} />
            : change?.ordering ? <button type="button" data-next className={styles.main} aria-disabled>Bring it in</button>
            : isLow(item) && !open.length && !arrived && <button type="button" data-next className={styles.main} aria-disabled={busy} onClick={() => { if (!busy) onOrder(refill); }}>Order {n(refill)} to reach {n(quantity + refill)}</button>)}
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

/** Long enough to notice that the words above it are about another order now, and longer than a double click. */
const READ_MS = 800;

/** The button of one order. It never becomes the button of another one. */
function Receive({ order, busy, receiving, late, onReceive }: { order: PurchaseOrder; busy: boolean; receiving: boolean; late: boolean; onReceive: (order: PurchaseOrder) => void }) {
  const [ready, setReady] = useState(!late);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setReady(true), READ_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  const waits = busy || !ready;
  return (
    <button type="button" data-next data-order={order.id} className={styles.main} aria-disabled={waits} aria-busy={receiving} onClick={() => { if (!waits) onReceive(order); }}>
      {receiving ? 'Bringing it in' : 'Bring it in'}
    </button>
  );
}
