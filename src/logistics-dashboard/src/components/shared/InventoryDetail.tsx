import type { ReactNode } from 'react';
import type { InventoryItem, StockMovement } from '../../types';
import { movementQuantity } from '../../utils/movement';
import Barcode from '../floor/barcode';
import Gauge from '../floor/Gauge';
import Piece from '../floor/Piece';
import StatusBadge from './StatusBadge';
import styles from './InventoryDetail.module.css';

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

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function movementVariant(type: string): 'in' | 'out' | 'adjustment' {
  if (type === 'IN') return 'in';
  if (type === 'OUT') return 'out';
  return 'adjustment';
}

export default function InventoryDetail({ item, movements, notice }: InventoryDetailProps) {
  const isLowStock = item.quantity <= item.reorderLevel;
  const totalValue = item.quantity * item.unitPrice;

  return (
    <div className={styles.root}>
      {/* Header area */}
      <div className={styles.headerArea}>
        <Piece sku={item.sku} width={132} className={styles.picture} />
        <h3 className={styles.itemName}>{item.name}</h3>
        <div className={styles.badges}>
          <span className={styles.skuBadge}>{item.sku}</span>
          {isLowStock ? (
            <StatusBadge variant="danger">Low Stock</StatusBadge>
          ) : (
            <StatusBadge variant="success">In Stock</StatusBadge>
          )}
        </div>
        {item.description && (
          <p className={styles.description}>{item.description}</p>
        )}
      </div>

      <div className={styles.code}><Barcode text={item.sku} height={34} /></div>

      {/* Quick Stats Grid */}
      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>Quick Stats</h4>
        <div className={styles.statsGrid}>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Current Qty</span>
            <span className={`${styles.statValue} ${isLowStock ? styles.danger : ''}`}>
              {item.quantity.toLocaleString()}
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Unit Price</span>
            <span className={styles.statValue}>{formatCurrency(item.unitPrice, item.currencyCode)}</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Total Value</span>
            <span className={styles.statValue}>{formatCurrency(totalValue, item.currencyCode)}</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statLabel}>Reorder Level</span>
            <span className={styles.statValue}>{item.reorderLevel.toLocaleString()}</span>
          </div>
        </div>
      </section>

      {/* Details */}
      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>Details</h4>
        <dl className={styles.detailList}>
          <div className={styles.detailRow}>
            <dt className={styles.detailLabel}>Category</dt>
            <dd className={styles.detailValue}>{item.categoryName || 'None'}</dd>
          </div>
          <div className={styles.detailRow}>
            <dt className={styles.detailLabel}>Warehouse</dt>
            <dd className={styles.detailValue}>{item.warehouseName || 'None'}</dd>
          </div>
          <div className={styles.detailRow}>
            <dt className={styles.detailLabel}>Location</dt>
            <dd className={styles.detailValue}>{item.location || 'Not specified'}</dd>
          </div>
          {item.warehouseZone && (
            <div className={styles.detailRow}>
              <dt className={styles.detailLabel}>Warehouse Zone</dt>
              <dd className={styles.detailValue}>{item.warehouseZone}</dd>
            </div>
          )}
          <div className={styles.detailRow}>
            <dt className={styles.detailLabel}>Unit of Measure</dt>
            <dd className={styles.detailValue}>{item.unitOfMeasure || 'EA'}</dd>
          </div>
          <div className={styles.detailRow}>
            <dt className={styles.detailLabel}>Currency</dt>
            <dd className={styles.detailValue}>{item.currencyCode || 'USD'}</dd>
          </div>
          {item.lotNumber && (
            <div className={styles.detailRow}>
              <dt className={styles.detailLabel}>Lot Number</dt>
              <dd className={styles.detailValue}>{item.lotNumber}</dd>
            </div>
          )}
          {item.serialNumber && (
            <div className={styles.detailRow}>
              <dt className={styles.detailLabel}>Serial Number</dt>
              <dd className={styles.detailValue}>{item.serialNumber}</dd>
            </div>
          )}
          {item.expiryDate && (
            <div className={styles.detailRow}>
              <dt className={styles.detailLabel}>Expiry Date</dt>
              <dd className={styles.detailValue}>{formatDate(item.expiryDate)}</dd>
            </div>
          )}
          <div className={styles.detailRow}>
            <dt className={styles.detailLabel}>Created</dt>
            <dd className={styles.detailValue}>{formatDate(item.createdAt)}</dd>
          </div>
          <div className={styles.detailRow}>
            <dt className={styles.detailLabel}>Last Updated</dt>
            <dd className={styles.detailValue}>{formatDate(item.updatedAt)}</dd>
          </div>
        </dl>
      </section>

      {/* Stock Level Gauge */}
      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>Stock Level</h4>
        <Gauge sku={item.sku} quantity={item.quantity} reorderLevel={item.reorderLevel} />
        <p className={styles.under}>Reorder at {item.reorderLevel.toLocaleString()}</p>
      </section>

      {/* Movement History */}
      <section className={styles.section}>
        <h4 className={styles.sectionTitle}>Movement History</h4>
        {notice}
        {!movements?.length ? (
          <p className={styles.emptyState}>{movements ? 'No stock movements recorded for this item.' : 'Movement history not loaded'}</p>
        ) : (
          <table className={styles.movementTable}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Qty</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className={styles.mono}>{formatTimestamp(m.timestamp)}</td>
                  <td>
                    <StatusBadge variant={movementVariant(m.type)}>{m.type}</StatusBadge>
                  </td>
                  <td className={styles.mono}>{movementQuantity(m)}</td>
                  <td>{m.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
