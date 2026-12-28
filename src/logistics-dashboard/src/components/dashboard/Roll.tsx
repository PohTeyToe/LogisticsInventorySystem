import { memo, type ReactNode } from 'react';
import Piece from '../floor/Piece';
import type { StockMovement } from '../../types';
import { movementQuantity, movementTime } from '../../utils/movement';
import { timeAgo } from '../../utils/timeAgo';
import styles from './Roll.module.css';

interface RollProps {
  movements: StockMovement[];
  /** Only what, how many and how long ago. The page of the movements has the rest. */
  brief?: boolean;
  most?: number;
  /** In the order that they are given, instead of the newest first. */
  asGiven?: boolean;
  /** With the year and the seconds. */
  exact?: boolean;
  empty: ReactNode;
}

const SIDE = { IN: styles.in, OUT: styles.out, ADJUSTMENT: styles.count } as const;

/** What came in on the left, what went out on the right, and the time between them. A new count stands across. */
export default memo(function Roll({ movements, brief, most = Infinity, asGiven, exact, empty }: RollProps) {
  if (movements.length === 0) return <div className={styles.empty}>{empty}</div>;
  const entries = asGiven ? movements : [...movements].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

  return (
    <div className={styles.roll}>
      {!brief && <div className={styles.sides} aria-hidden="true"><b>In</b><b>Out</b></div>}
      <ol>
        {entries.slice(0, most).map((m) => (
          <li key={m.id} className={`${styles.entry} ${SIDE[m.type]} ${brief ? styles.brief : ''}`} data-movement={m.type}>
            <time className={`${styles.time} ${exact ? '' : styles.short}`} dateTime={m.timestamp} title={new Date(m.timestamp).toLocaleString()}>
              {brief ? timeAgo(m.timestamp) : <>{exact ? new Date(m.timestamp).toLocaleString() : movementTime(m.timestamp)}<i>{timeAgo(m.timestamp)}</i></>}
            </time>
            <div className={styles.what}>
              <Piece sku={m.itemSku} width={brief ? 62 : 42} />
              <div>
                <b>{m.itemName}</b>
                {!brief && <><span>{m.itemSku}</span>{m.reason && <p>{m.reason}</p>}</>}
              </div>
              <strong><i className={styles.spoken}>{m.type}</i>{movementQuantity(m)}</strong>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
});
