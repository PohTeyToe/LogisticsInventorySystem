import type { ReactNode } from 'react';
import Piece from '../floor/Piece';
import type { PurchaseOrder, StockMovement } from '../../types';
import { formatCurrency } from '../../hooks/useSettings';
import { movementQuantity, movementTime } from '../../utils/movement';
import { orderNumber } from '../../utils/orderNumber';
import { timeAgo } from '../../utils/timeAgo';
import styles from './Roll.module.css';

type Entry = { key: string; at: string } & ({ movement: StockMovement } | { order: PurchaseOrder });

interface RollProps {
  movements: StockMovement[];
  /** When orders were placed, between the movements. */
  orders?: PurchaseOrder[];
  most?: number;
  /** In the order that they are given, instead of the newest first. */
  asGiven?: boolean;
  /** With the year and the seconds. */
  exact?: boolean;
  empty: ReactNode;
}

const SIDE = { IN: styles.in, OUT: styles.out, ADJUSTMENT: styles.count } as const;

/** What came in on the left, what went out on the right, and the time between them. A new count and an order stand across. */
export default function Roll({ movements, orders = [], most = Infinity, asGiven, exact, empty }: RollProps) {
  const entries: Entry[] = [
    ...movements.map((movement) => ({ key: `m${movement.id}`, at: movement.timestamp, movement })),
    ...orders.map((order) => ({ key: `o${order.id}`, at: order.orderDate, order })),
  ];
  if (!asGiven) entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (entries.length === 0) return <div className={styles.empty}>{empty}</div>;

  return (
    <div className={styles.roll}>
      <div className={styles.sides} aria-hidden="true"><b>In</b><b>Out</b></div>
      <ol>
        {entries.slice(0, most).map((entry) => {
          const time = <time className={`${styles.time} ${exact ? '' : styles.short}`} dateTime={entry.at} title={new Date(entry.at).toLocaleString()}>{exact ? new Date(entry.at).toLocaleString() : movementTime(entry.at)}<i>{timeAgo(entry.at)}</i></time>;
          if ('order' in entry) {
            const { order } = entry;
            return (
              <li key={entry.key} className={`${styles.entry} ${styles.order}`}>
                {time}
                <p className={styles.what}><b>{orderNumber(order.id)} ordered</b> {order.supplierName}, {formatCurrency(order.totalAmount)}, now {order.status.toLowerCase()}</p>
              </li>
            );
          }
          const m = entry.movement;
          return (
            <li key={entry.key} className={`${styles.entry} ${SIDE[m.type]}`} data-movement={m.type}>
              {time}
              <div className={styles.what}>
                <Piece sku={m.itemSku} width={42} />
                <div>
                  <b>{m.itemName}</b>
                  <span>{m.itemSku}</span>
                  {m.reason && <p>{m.reason}</p>}
                </div>
                <strong><i className={styles.spoken}>{m.type}</i>{movementQuantity(m)}</strong>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
