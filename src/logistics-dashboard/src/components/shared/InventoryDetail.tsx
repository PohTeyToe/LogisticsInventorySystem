import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { InventoryItem, PurchaseOrder, StockMovement } from '../../types';
import { DeliveredSlip, DraftSlip, OrderSlip } from '../floor/OrderSlip';
import { openOrdersFor, unitsOf } from '../floor/orders';
import { useKeepFocus } from '../../hooks/useKeepFocus';
import Button from './Button';
import Barcode from '../floor/barcode';
import Gauge from '../floor/Gauge';
import Piece from '../floor/Piece';
import Roll from '../dashboard/Roll';
import styles from './Detail.module.css';

interface InventoryDetailProps {
  item: InventoryItem;
  /** All the page has, to tell who delivers this kind. */
  items: InventoryItem[];
  /** Undefined until they have loaded. */
  orders?: PurchaseOrder[];
  /** Undefined until they have loaded. */
  movements?: StockMovement[];
  /** Says that the movements are missing or out of date. */
  notice?: ReactNode;
}

function formatCurrency(value: number, currencyCode?: string | null): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: currencyCode || 'USD' }).format(value);
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function InventoryDetail({ item, items, orders, movements, notice }: InventoryDetailProps) {
  const isLowStock = item.quantity <= item.reorderLevel;
  const totalValue = item.quantity * item.unitPrice;

  // The same slip as on the floor: what is on its way and its next step, or else the order that would refill it.
  const open = openOrdersFor(orders ?? [], item.sku);
  const incoming = open.reduce((sum, order) => sum + unitsOf(order, item.sku), 0);
  const [writing, setWriting] = useState(false);
  const [arrived, setArrived] = useState<PurchaseOrder>();
  useEffect(() => {
    if (!arrived) return;
    const timer = setTimeout(() => setArrived(undefined), 6_000);
    return () => clearTimeout(timer);
  }, [arrived]);
  const area = useRef<HTMLElement>(null);
  useKeepFocus(area, ['[data-next]', '[data-rest]']);

  const extra = ([
    ['Warehouse Zone', item.warehouseZone], ['Lot Number', item.lotNumber], ['Serial Number', item.serialNumber],
    ['Expiry Date', item.expiryDate && formatDate(item.expiryDate)],
  ] as const).filter(([, value]) => value);

  return (
    <div>
      <div className={styles.head}>
        <Piece sku={item.sku} width={150} className={styles.picture} />
        {item.description && <p className={styles.sub}>{item.description}</p>}
        <div className={styles.code}><Barcode text={item.sku} height={34} />{item.sku}</div>
      </div>

      <dl className={styles.figures}>
        <div className={isLowStock ? styles.low : ''}><dt>Current Qty{isLowStock && ', Low Stock'}</dt><dd>{item.quantity.toLocaleString()}</dd></div>
        <div><dt>Reorder Level</dt><dd>{item.reorderLevel.toLocaleString()}</dd></div>
        <div><dt>Unit Price</dt><dd>{formatCurrency(item.unitPrice, item.currencyCode)}</dd></div>
        <div><dt>Total Value</dt><dd>{formatCurrency(totalValue, item.currencyCode)}</dd></div>
      </dl>

      <section ref={area} className={styles.section}>
        <h3 tabIndex={-1} data-rest>On Order</h3>
        <p className={styles.coming}>
          <span>{!orders ? 'The orders are not loaded.' : incoming ? <><b>{incoming.toLocaleString()} on order</b>{open.length > 1 && ` in ${open.length} orders`}</> : `Nothing is on order.${isLowStock ? ' It is time to reorder.' : ''}`}</span>
          {orders && !open.length && !arrived && !isLowStock && !writing && <Button onClick={() => setWriting(true)}>Reorder</Button>}
        </p>
        {arrived ? <div className={styles.paper}><DeliveredSlip order={arrived} item={item} /></div>
          : open.length ? <div className={styles.paper}><OrderSlip key={open[0].id} order={open[0]} item={item} onDelivered={(order) => { setArrived(order); setWriting(false); }} /></div>
            : orders && (isLowStock || writing) && <div className={styles.paper}><DraftSlip item={item} items={items} orders={orders} /></div>}
      </section>

      <section className={styles.section}>
        <h3>Stock Level</h3>
        <Gauge sku={item.sku} quantity={item.quantity} reorderLevel={item.reorderLevel} incoming={incoming} />
        <p className={styles.under}>The yellow ends at the reorder level of {item.reorderLevel.toLocaleString()}.</p>
      </section>

      <section className={styles.section}>
        <h3>Details</h3>
        <dl className={styles.rows}>
          {([
            ['Category', item.categoryName || 'None'], ['Warehouse', item.warehouseName || 'None'], ['Location', item.location || 'Not specified'], ...extra,
            ['Unit of Measure', item.unitOfMeasure || 'EA'], ['Currency', item.currencyCode || 'USD'], ['Created', formatDate(item.createdAt)], ['Last Updated', formatDate(item.updatedAt)],
          ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>

      <section className={styles.section}>
        <h3>Movement History</h3>
        {notice}
        {movements?.length ? <Roll movements={movements} empty="" /> : (
          <p className={styles.empty}>{movements ? 'No stock movements recorded for this item.' : 'Movement history not loaded'}</p>
        )}
      </section>
    </div>
  );
}
