import { ArrowRight } from 'lucide-react';
import Button from '../shared/Button';
import { STEP } from '../floor/orders';
import Piece from '../floor/Piece';
import { usePurchaseOrder } from '../../hooks/queries/usePurchaseOrderQueries';
import type { PurchaseOrder } from '../../types';
import styles from '../shared/Detail.module.css';

interface PurchaseOrderDetailProps {
  orderId: number;
  mayAdvance: boolean;
  onAdvance: (order: PurchaseOrder) => void;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** What the next step does, for someone who opened the order to decide on it. */
const MEANS: Partial<Record<PurchaseOrder['status'], string>> = {
  Pending: 'It waits for approval.', Approved: 'The supplier can send it.', Shipped: 'It is on the way. Receiving it puts the goods on the shelf.',
  Delivered: 'It has arrived, and the goods are on the shelf.', Cancelled: 'It was cancelled.',
};

export default function PurchaseOrderDetail({ orderId, mayAdvance, onAdvance }: PurchaseOrderDetailProps) {
  const { data: order, isError } = usePurchaseOrder(orderId);
  if (!order) return <div className={styles.wait}>{isError ? 'Unable to load order details.' : 'Loading order details...'}</div>;
  const lines = order.items ?? [];
  const step = STEP[order.status];

  return (
    <div>
      <div className={styles.head}>
        <p className={styles.sub}>From <b>{order.supplierName}</b>, ordered on {formatDate(order.orderDate)}</p>
      </div>
      <dl className={styles.figures}>
        <div><dt>Status</dt><dd>{order.status}</dd></div>
        <div><dt>Total Value</dt><dd>{formatCurrency(order.totalAmount)}</dd></div>
        <div><dt>Line Items</dt><dd>{lines.length}</dd></div>
        <div><dt>Total Qty</dt><dd>{lines.reduce((s, li) => s + li.quantity, 0).toLocaleString()}</dd></div>
      </dl>
      <div className={styles.next} role="status">
        <p>{MEANS[order.status]}</p>
        {step && <Button variant="primary" size="md" aria-busy={!mayAdvance} onClick={() => { if (mayAdvance) onAdvance(order); }}>{step} <ArrowRight size={16} aria-hidden="true" /></Button>}
      </div>
      <section className={styles.section}>
        <h3>What it brings</h3>
        {lines.length === 0 ? <p className={styles.empty}>No line items on this order.</p> : (
          <table className={styles.lines}>
            <thead><tr><th>Item</th><th>Qty</th><th>Unit Price</th><th>Total</th></tr></thead>
            <tbody>
              {lines.map((li) => (
                <tr key={li.id}>
                  <td><div><Piece sku={li.itemSku} width={42} /><span><b>{li.itemName}</b>{li.itemSku}</span></div></td>
                  <td>{li.quantity.toLocaleString()}</td>
                  <td>{formatCurrency(li.unitPrice)}</td>
                  <td>{formatCurrency(li.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={3}>Total</td><td>{formatCurrency(order.totalAmount)}</td></tr></tfoot>
          </table>
        )}
      </section>
    </div>
  );
}
