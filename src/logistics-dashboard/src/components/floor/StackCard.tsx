import { useRef } from 'react';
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
  /** Which way a hand pulls it at this moment. */
  pulling: number;
  items: InventoryItem[];
  orders: PurchaseOrder[];
  /** Those that bring this product. The first one is what the button is for. */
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
export default function StackCard({ item, units, pulling, items, orders, open, receiving, change, failure, arrived, supplier, asking, onSupplier, onOrder, onUndo, onSeen, onReceive }: StackCardProps) {
  const { data: suppliers = [], isError } = useSuppliersList();
  const area = useRef<HTMLElement>(null);
  useKeepFocus(area, FOCUS);

  const { quantity, reorderLevel, sku } = item;
  const total = open.reduce((sum, o) => sum + unitsOf(o, sku), 0);
  const from = supplier || (likelySupplier(item, orders, items, suppliers)?.id ?? 0);

  const said = pulling ? `Let go to ${pulling > 0 ? 'order' : 'use'} them.`
    : change ? { saving: change.doing, saved: change.done, undoing: change.undoing }[change.state]
    : arrived ? (units === quantity ? `${n(arrived)} delivered.` : `${n(arrived)} coming down.`)
    : open.length ? `${n(unitsOf(open[0], sku))}${open.length > 1 ? ` of ${n(total)}` : ''} on order.`
    : isLow(item) ? (quantity === 0 ? 'None left.' : quantity === reorderLevel ? 'At the reorder level.' : `${n(reorderLevel - quantity)} below the reorder level.`)
    : `Reorder at ${n(reorderLevel)}.`;
  const busy = receiving || (!!change && change.state !== 'saved');
  // The step for what was just done. An order that is still being placed has its button already, which waits with it.
  const main = change ? (change.ordering ? 'receive' : isLow(item) && !open.length ? 'order' : undefined)
    : open.length ? 'receive' : isLow(item) && !arrived ? 'order' : undefined;
  const label = main === 'receive' ? (receiving ? 'Receiving' : 'Receive the delivery') : `Order ${n(suggestedQuantity(item))} more`;
  // Whoever receives an order receives all of it, so the card says what else comes with it.
  const others = main === 'receive' && open[0] ? open[0].items.filter((line) => line.itemSku !== sku) : [];
  const also = others.length > 1 ? `${others.length} other products` : others.map((line) => `${n(line.quantity)} ${line.itemName}`)[0];
  const go = () => { if (main === 'order') onOrder(suggestedQuantity(item)); else if (open[0]) onReceive(open[0]); };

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
          {failure.orderId && failure.orderId === open[0]?.id
            ? <button type="button" data-next className={styles.main} onClick={() => onReceive(open[0])}>Try again</button>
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
          <p aria-live="polite">{said}{change && !pulling && !receiving && <button type="button" data-undo className={styles.undo} aria-disabled={change.state === 'undoing'} onClick={() => onUndo(change)}>Undo</button>}
            {also && !pulling && <span className={styles.also}>Also brings {also}.</span>}
          </p>
          {/* The same button all the way, so that the focus stays on it. While something is saved, it waits. */}
          {main && !pulling && <button type="button" data-next className={styles.main} aria-disabled={busy} aria-busy={busy} onClick={() => { if (!busy) go(); }}>{label}</button>}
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
