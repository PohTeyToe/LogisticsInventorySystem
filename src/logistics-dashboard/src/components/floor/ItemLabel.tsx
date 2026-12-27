import { formatCurrency } from '../../hooks/useSettings';
import type { InventoryItem, PurchaseOrder } from '../../types';
import Barcode from './barcode';
import Piece from './Piece';
import { DraftSlip, OrderSlip } from './OrderSlip';
import { openOrdersFor } from './orders';
import { isLow, unitsPerPiece } from './stack';
import styles from './ItemLabel.module.css';

interface ItemLabelProps {
  item: InventoryItem;
  /** The units that the stack shows while pieces are still leaving or landing. */
  counted?: number;
  items: InventoryItem[];
  orders: PurchaseOrder[];
  error?: string;
  onChange: (by: number) => void;
}

const n = (value: number) => value.toLocaleString();

/** The label of the chosen stack: what it is, how much is left, and what to do about it. */
export default function ItemLabel({ item, counted, items, orders, error, onChange }: ItemLabelProps) {
  const { quantity, reorderLevel } = item;
  const units = counted ?? quantity;
  const low = isLow(item);
  const spare = quantity - reorderLevel;
  const step = Math.min(unitsPerPiece(item.sku, reorderLevel, 38, 72), Math.max(quantity, 1));
  const onItsWay = openOrdersFor(orders, item.sku)[0];
  const slip = onItsWay
    ? <OrderSlip key={onItsWay.id} order={onItsWay} item={item} />
    : low && <DraftSlip key={item.id} item={item} items={items} orders={orders} />;

  return (
    <section className={`${styles.label} ${slip ? styles.printed : ''}`} aria-label="Chosen product">
      <div className={styles.card}>
        <div className={styles.top}>
          <Piece sku={item.sku} width={66} className={styles.picture} />
          <div className={styles.what}>
            <h3>{item.name}</h3>
            <p>{item.description}</p>
          </div>
        </div>
        <div className={styles.code}>
          <Barcode text={item.sku} height={24} />
          <span>{item.sku}</span>
        </div>
        <dl className={styles.facts}>
          <div className={isLow({ quantity: units, reorderLevel }) ? styles.inYellow : ''}><dt>In stock</dt><dd>{n(units)}</dd></div>
          <div><dt>Reorder at</dt><dd>{n(reorderLevel)}</dd></div>
          <div><dt>Each</dt><dd>{formatCurrency(item.unitPrice, 2)}</dd></div>
          <div><dt>Value</dt><dd>{formatCurrency(units * item.unitPrice, 2)}</dd></div>
        </dl>
        <span className={styles.spoken} aria-live="polite">{n(quantity)} in stock</span>
        <div className={styles.moves}>
          <button type="button" onClick={() => onChange(-step)} disabled={quantity === 0} aria-label={`Take ${n(step)}`}>−{n(step)}</button>
          {spare > 0
            ? <button type="button" className={styles.main} onClick={() => onChange(-spare)}>Take {n(spare)} <span>down to the yellow</span></button>
            : <p>{quantity === 0 ? 'None left.' : spare === 0 ? 'At the reorder level.' : `${n(-spare)} below the reorder level.`}</p>}
          <button type="button" onClick={() => onChange(step)} aria-label={`Put back ${n(step)}`}>+{n(step)}</button>
        </div>
        {error && <p role="alert" className={styles.problem}>{error}</p>}
      </div>
      {slip}
    </section>
  );
}
