import type { ReactNode } from 'react';
import type { InventoryItem, StockMovement } from '../../types';
import Barcode from '../floor/barcode';
import Gauge from '../floor/Gauge';
import Piece from '../floor/Piece';
import Roll from '../dashboard/Roll';
import styles from './Detail.module.css';

interface InventoryDetailProps {
  item: InventoryItem;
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

export default function InventoryDetail({ item, movements, notice }: InventoryDetailProps) {
  const isLowStock = item.quantity <= item.reorderLevel;
  const totalValue = item.quantity * item.unitPrice;

  const extra = ([
    ['Warehouse Zone', item.warehouseZone], ['Lot Number', item.lotNumber], ['Serial Number', item.serialNumber],
    ['Expiry Date', item.expiryDate && formatDate(item.expiryDate)],
  ] as const).filter(([, value]) => value);

  return (
    <div>
      <div className={styles.head}>
        <Piece sku={item.sku} width={150} className={styles.picture} />
        <h3 className={styles.title}>{item.name}</h3>
        {item.description && <p className={styles.sub}>{item.description}</p>}
        <div className={styles.code}><Barcode text={item.sku} height={34} />{item.sku}</div>
      </div>

      <dl className={styles.figures}>
        <div className={isLowStock ? styles.low : ''}><dt>Current Qty{isLowStock && ', Low Stock'}</dt><dd>{item.quantity.toLocaleString()}</dd></div>
        <div><dt>Reorder Level</dt><dd>{item.reorderLevel.toLocaleString()}</dd></div>
        <div><dt>Unit Price</dt><dd>{formatCurrency(item.unitPrice, item.currencyCode)}</dd></div>
        <div><dt>Total Value</dt><dd>{formatCurrency(totalValue, item.currencyCode)}</dd></div>
      </dl>

      <section className={styles.section}>
        <h4>Stock Level</h4>
        <Gauge sku={item.sku} quantity={item.quantity} reorderLevel={item.reorderLevel} />
        <p className={styles.under}>The yellow ends at the reorder level of {item.reorderLevel.toLocaleString()}.</p>
      </section>

      <section className={styles.section}>
        <h4>Details</h4>
        <dl className={styles.rows}>
          {([
            ['Category', item.categoryName || 'None'], ['Warehouse', item.warehouseName || 'None'], ['Location', item.location || 'Not specified'], ...extra,
            ['Unit of Measure', item.unitOfMeasure || 'EA'], ['Currency', item.currencyCode || 'USD'], ['Created', formatDate(item.createdAt)], ['Last Updated', formatDate(item.updatedAt)],
          ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>

      <section className={styles.section}>
        <h4>Movement History</h4>
        {notice}
        {movements?.length ? <Roll movements={movements} empty="" /> : (
          <p className={styles.empty}>{movements ? 'No stock movements recorded for this item.' : 'Movement history not loaded'}</p>
        )}
      </section>
    </div>
  );
}
