import { drawingOf } from './goods';
import { isLow, levels } from './stack';
import styles from './Gauge.module.css';

/** Two pieces reach the reorder level, whatever the product is. */
const PER_LEVEL = 2;
const MOST = 13;
const PIECE = 23;

/** How many pieces stand for a stock. They are always whole, and more than two only when the stock is above the level. */
export function wholePieces(quantity: number, reorderLevel: number) {
  if (quantity <= 0) return 0;
  const pieces = Math.round(levels(quantity, reorderLevel) * PER_LEVEL);
  return isLow({ quantity, reorderLevel }) ? Math.min(PER_LEVEL, Math.max(1, pieces)) : Math.max(PER_LEVEL + 1, pieces);
}

/** A stack laid on its side: the yellow ends at the reorder level, and what is on order is dashed. */
export default function Gauge({ sku, quantity, reorderLevel, incoming = 0 }: { sku: string; quantity: number; reorderLevel: number; incoming?: number }) {
  const pieces = wholePieces(quantity, reorderLevel);
  const shown = Math.min(pieces, MOST);
  const more = Math.min(wholePieces(quantity + incoming, reorderLevel), MOST);
  const draw = drawingOf(sku);
  let goods = '';
  for (let i = 0; i < shown; i++) goods += `<g transform="translate(${i * PIECE} 10)">${draw(PIECE - 1, 16, i)}</g>`;
  return (
    <svg className={styles.gauge} viewBox={`0 0 ${MOST * PIECE + 6} 28`} aria-hidden="true">
      {reorderLevel > 0 && <rect className={styles.zone} width={PER_LEVEL * PIECE} height="27" />}
      {incoming > 0 && more > shown && <path className={styles.incoming} d={`M${shown * PIECE} 10H${more * PIECE - 1}V26`} />}
      <g dangerouslySetInnerHTML={{ __html: goods }} />
      {pieces > MOST && <path className={styles.on} d={`M${MOST * PIECE + 1} 13l4 5l-4 5`} />}
      <path className={styles.ground} d={`M0 27H${MOST * PIECE + 6}`} />
    </svg>
  );
}
