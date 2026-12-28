import { useRef } from 'react';
import { useKeepFocus } from '../../hooks/useKeepFocus';
import { formatCurrency } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import Barcode from './barcode';
import Piece from './Piece';
import { DeliveredSlip, DraftSlip, OrderSlip } from './OrderSlip';
import { openOrdersFor } from './orders';
import { isLow, unitsPerPiece } from './stack';
import styles from './ItemLabel.module.css';

interface ItemLabelProps {
  /** As the hand has it now. */
  item: InventoryItem;
  /** As it was before the hand took it. An order is printed only for what was let go. */
  settled: InventoryItem;
  /** The units that the stack shows while pieces are still leaving or landing. */
  counted?: number;
  items: InventoryItem[];
  orders: PurchaseOrder[];
  error?: string;
  /** Units that were pulled up over it, when the order still needs an answer. */
  ordering?: number;
  onOrdered?: () => void;
  /** The order that has just brought some. */
  arrived?: PurchaseOrder;
  onChange: (by: number) => void;
  /** Takes all that is above the reorder level. */
  onEmpty: () => void;
  onDelivered: (order: PurchaseOrder) => void;
}

/** Where the focus goes when the button that had it is gone: the order, or else the name, where another Enter does nothing. */
const NEXT = ['[data-next]', '[data-rest]'];
const n = (value: number) => value.toLocaleString();

/** The label of the chosen stack: what it is, how much is left, and what to do about it. */
export default function ItemLabel({ item, settled, counted, ordering, onOrdered, items, orders, error, arrived, onChange, onEmpty, onDelivered }: ItemLabelProps) {
  const { quantity, reorderLevel } = item;
  const units = counted ?? quantity;
  const spare = quantity - reorderLevel;
  const step = Math.min(unitsPerPiece(item.sku, reorderLevel, 38, 72), Math.max(quantity, 1));
  const onItsWay = openOrdersFor(orders, item.sku)[0];
  const slip = arrived ? <DeliveredSlip order={arrived} item={item} />
    : ordering ? <DraftSlip key={`${item.id} ${ordering}`} item={settled} items={items} orders={orders} units={ordering} onOrdered={onOrdered} />
    : onItsWay ? <OrderSlip key={onItsWay.id} order={onItsWay} item={item} onDelivered={onDelivered} />
    : isLow(settled) && <DraftSlip key={item.id} item={settled} items={items} orders={orders} />;

  // Taking the last ones above the yellow prints an order, and each step of an order brings the next.
  const area = useRef<HTMLElement>(null);
  useKeepFocus(area, NEXT);

  return (
    <section ref={area} className={`${styles.label} ${slip ? styles.printed : ''}`} aria-label="Chosen product">
      <div className={styles.card}>
        <div className={styles.top}>
          <Piece sku={item.sku} width={52} className={styles.picture} />
          <h3 tabIndex={-1} data-rest>{item.name}</h3>
        </div>
        <dl className={styles.facts}>
          <div className={isLow({ quantity: units, reorderLevel }) ? styles.inYellow : ''}><dt>In stock</dt><dd>{n(units)}</dd></div>
          <div><dt>Reorder at</dt><dd>{n(reorderLevel)}</dd></div>
        </dl>
        <span className={styles.spoken} aria-live="polite">{n(quantity)} in stock</span>
        <div className={styles.moves}>
          <button type="button" onClick={() => onChange(-step)} aria-disabled={quantity === 0} aria-label={`Take ${n(step)}`}>−{n(step)}</button>
          {spare > 0
            ? <button type="button" className={styles.main} onClick={onEmpty}>Take {n(spare)} <span>to the yellow</span></button>
            : <p>{quantity === 0 ? 'None left.' : spare === 0 ? 'At the reorder level.' : `${n(-spare)} below the reorder level.`}</p>}
          <button type="button" onClick={() => onChange(step)} aria-label={`Put back ${n(step)}`}>+{n(step)}</button>
        </div>
        <details className={styles.more}>
          <summary>Details</summary>
          <p>{item.description}</p>
          <dl>
            <div><dt>Each</dt><dd>{formatCurrency(item.unitPrice, 2)}</dd></div>
            <div><dt>Value</dt><dd>{formatCurrency(units * item.unitPrice, 2)}</dd></div>
          </dl>
          <div className={styles.code}><Barcode text={item.sku} height={24} /><span>{item.sku}</span></div>
        </details>
        {error && <p role="alert" className={styles.problem}>{error}</p>}
      </div>
      {slip}
    </section>
  );
}
