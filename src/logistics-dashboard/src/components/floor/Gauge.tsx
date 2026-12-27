import { drawingOf } from './goods';
import { levels } from './stack';
import styles from './Gauge.module.css';

const SCALE = 6.5;
const tiles = new Map<string, string>();

/** The product itself, as a tile to line up along the bar. */
function tileOf(sku: string) {
  let tile = tiles.get(sku);
  if (!tile) {
    tile = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="26" height="17">${drawingOf(sku)(26, 17, 0)}</svg>`)}")`;
    tiles.set(sku, tile);
  }
  return tile;
}

/** A stack laid on its side: the yellow ends at the reorder level, and what is on order is dashed. */
export default function Gauge({ sku, quantity, reorderLevel, incoming = 0 }: { sku: string; quantity: number; reorderLevel: number; incoming?: number }) {
  const at = (units: number) => `${Math.min(levels(units, reorderLevel) / SCALE, 1) * 100}%`;
  const over = levels(quantity, reorderLevel) > SCALE;
  return (
    <span className={styles.gauge} aria-hidden="true">
      {reorderLevel > 0 && <span className={styles.zone} style={{ width: `${100 / SCALE}%` }} />}
      {incoming > 0 && <span className={styles.incoming} style={{ width: at(quantity + incoming) }} />}
      <span className={`${styles.bar} ${over ? styles.over : ''}`} style={{ width: at(quantity), backgroundImage: tileOf(sku) }} />
    </span>
  );
}
