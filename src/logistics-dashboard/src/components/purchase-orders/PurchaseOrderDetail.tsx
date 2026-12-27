import { useState, useEffect } from 'react';
import Piece from '../floor/Piece';
import { getPurchaseOrder } from '../../api/purchaseOrders';
import { orderNumber } from '../../utils/orderNumber';
import type { PurchaseOrder } from '../../types';
import styles from '../shared/Detail.module.css';

interface PurchaseOrderDetailProps {
  orderId: number;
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

export default function PurchaseOrderDetail({ orderId }: PurchaseOrderDetailProps) {
  const [result, setResult] = useState<{ id: number; order: PurchaseOrder | null } | null>(null);

  const loading = !result || result.id !== orderId;
  const order = result?.id === orderId ? result.order : null;

  useEffect(() => {
    let cancelled = false;
    getPurchaseOrder(orderId)
      .then((data) => { if (!cancelled) setResult({ id: orderId, order: data }); })
      .catch(() => { if (!cancelled) setResult({ id: orderId, order: null }); });
    return () => { cancelled = true; };
  }, [orderId]);

  if (loading) return <div className={styles.wait}>Loading order details...</div>;
  if (!order) return <div className={styles.wait}>Unable to load order details.</div>;
  const lines = order.items ?? [];

  return (
    <div>
      <div className={styles.head}>
        <h3 className={styles.title}>{orderNumber(order.id)}</h3>
        <p className={styles.sub}>From {order.supplierName}, ordered on {formatDate(order.orderDate)}</p>
      </div>
      <dl className={styles.figures}>
        <div><dt>Status</dt><dd>{order.status}</dd></div>
        <div><dt>Total Value</dt><dd>{formatCurrency(order.totalAmount)}</dd></div>
        <div><dt>Line Items</dt><dd>{lines.length}</dd></div>
        <div><dt>Total Qty</dt><dd>{lines.reduce((s, li) => s + li.quantity, 0).toLocaleString()}</dd></div>
      </dl>
      <section className={styles.section}>
        <h4>What it brings</h4>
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
