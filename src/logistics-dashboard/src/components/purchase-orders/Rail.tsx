import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { PurchaseOrder, PurchaseOrderStatus } from '../../types';
import { formatCurrency } from '../../hooks/useSettings';
import { orderNumber } from '../../utils/orderNumber';
import Button from '../shared/Button';
import { NEXT_STATUS, STEP } from '../floor/orders';
import Piece from '../floor/Piece';
import styles from './Rail.module.css';

const STOPS: PurchaseOrderStatus[] = ['Pending', 'Approved', 'Shipped', 'Delivered'];
const NOTHING: Record<PurchaseOrderStatus, string> = {
  Pending: 'Nothing waits for approval.', Approved: 'Nothing waits to be shipped.', Shipped: 'Nothing is on the way.', Delivered: 'Nothing has arrived yet.', Cancelled: 'No order was cancelled.',
};

interface RailProps {
  orders: PurchaseOrder[];
  /** One stop, when the list is filtered. */
  only?: PurchaseOrderStatus;
  /** How many orders each stop has in all. Unknown until the whole list has loaded. */
  counts?: Partial<Record<PurchaseOrderStatus, number>>;
  mayAdvance: boolean;
  /** The order that was moved on last. Its slip hangs somewhere else now, and the focus goes there with it. */
  moved?: number;
  onAdvance: (order: PurchaseOrder) => void;
  onOpen: (order: PurchaseOrder) => void;
}

/**
 * Printed orders on a rail, from Pending to Delivered, each with the goods it brings. It is one table, so that a screen
 * reader hears rows. A slip can be dragged to the next stop, and its button does the same.
 */
export default function Rail({ orders, only, counts, mayAdvance, moved, onAdvance, onOpen }: RailProps) {
  const [dragged, setDragged] = useState<PurchaseOrder>();
  const [over, setOver] = useState<PurchaseOrderStatus>();
  const [query] = useSearchParams();
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (moved === undefined || !mayAdvance) return;
    const now = document.activeElement;
    if (now && now !== document.body && !now.matches(':disabled')) return; // Someone is somewhere else by now.
    const slip = rail.current?.querySelector(`[data-order="${moved}"]`);
    (slip?.querySelector<HTMLElement>('button') ?? slip?.querySelector('a'))?.focus({ preventScroll: true });
    slip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [moved, mayAdvance]);
  const openLink = (order: PurchaseOrder) => { const next = new URLSearchParams(query); next.set('order', String(order.id)); return `?${next}`; };
  const cancelled = orders.some((o) => o.status === 'Cancelled');
  const stops = only ? [only] : cancelled ? [...STOPS, 'Cancelled' as const] : STOPS;
  const target = dragged && NEXT_STATUS[dragged.status];

  const start = (e: DragEvent, order: PurchaseOrder) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', orderNumber(order.id));
    setDragged(order);
  };
  const end = () => { setDragged(undefined); setOver(undefined); };

  return (
    <div ref={rail} className={`${styles.rail} ${only ? styles.single : ''}`} role="table" aria-label="Purchase orders" style={{ '--stops': stops.length } as CSSProperties}>
      <div role="rowgroup" className={styles.spoken}>
        <div role="row">{['Order', 'Supplier', 'Date', 'Goods', 'Total', 'Status', 'Next step'].map((name) => <span key={name} role="columnheader">{name}</span>)}</div>
      </div>
      {stops.map((status) => {
        const here = orders.filter((o) => o.status === status);
        return (
          <div
            key={status}
            role="rowgroup"
            className={`${styles.stop} ${status === target ? styles.target : ''} ${status === target && status === over ? styles.over : ''}`}
            onDragOver={(e) => { if (status === target) { e.preventDefault(); setOver(status); } }}
            onDragLeave={() => setOver(undefined)}
            onDrop={(e) => { e.preventDefault(); if (dragged && status === target) onAdvance(dragged); end(); }}
          >
            <div className={styles.sign} aria-hidden="true"><i>{counts ? counts[status] ?? 0 : here.length || '–'}</i><span>{status}</span></div>
            {here.map((order) => (
              <div
                key={order.id}
                role="row"
                data-order={order.id}
                className={`${styles.slip} ${dragged?.id === order.id ? styles.dragged : ''}`}
                draggable={mayAdvance && NEXT_STATUS[order.status] !== undefined}
                onDragStart={(e) => start(e, order)}
                onDragEnd={end}
                onClick={() => onOpen(order)}
              >
                <div role="cell" className={styles.head}>
                  <Link to={openLink(order)} onClick={(e) => e.stopPropagation()}>{orderNumber(order.id)}</Link>
                </div>
                <div role="cell" className={styles.supplier}>{order.supplierName}</div>
                <div role="cell" className={styles.date}>{new Date(order.orderDate).toLocaleDateString()}</div>
                <div role="cell" className={styles.goods}>
                  <ul>
                    {(order.items ?? []).map((line) => (
                      <li key={line.id}><Piece sku={line.itemSku} width={34} /><b>{line.quantity.toLocaleString()}</b><span>{line.itemName}</span></li>
                    ))}
                  </ul>
                </div>
                <div role="cell" className={styles.total}>{formatCurrency(order.totalAmount, 2)}</div>
                <div role="cell" className={styles.spoken}>{order.status}</div>
                {/* Here, not on the button: a press on the disabled button must not open the order either. */}
                <div role="cell" className={styles.step} onClick={(e) => e.stopPropagation()}>
                  {STEP[order.status] && (
                    <Button variant="primary" disabled={!mayAdvance} onClick={() => onAdvance(order)}>{STEP[order.status]} <ArrowRight size={14} aria-hidden="true" /></Button>
                  )}
                </div>
              </div>
            ))}
            {here.length === 0 && <p className={styles.nothing}>{NOTHING[status]}</p>}
          </div>
        );
      })}
    </div>
  );
}
