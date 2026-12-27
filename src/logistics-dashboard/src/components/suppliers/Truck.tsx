import type { PurchaseOrderItem } from '../../types';
import { drawingOf, shapeOf } from '../floor/goods';
import styles from './Truck.module.css';

const ROOM = 3;

/** The supplier's truck, loaded with what is on order. An empty bed means that nothing is coming. */
export default function Truck({ load }: { load: PurchaseOrderItem[] }) {
  const kinds = load.filter((line, i) => load.findIndex((l) => l.itemSku === line.itemSku) === i);
  const text = kinds.length ? kinds.map((l) => `${l.quantity.toLocaleString()} ${l.itemName}`).join(', ') : 'Nothing on order';
  return (
    <svg className={styles.truck} viewBox="0 0 172 62" role="img" aria-label={text}>
      <title>{text}</title>
      {kinds.slice(0, ROOM).map((line, i) => {
        const height = Math.min(32 * shapeOf(line.itemSku), 17);
        const pieces = Math.max(1, Math.floor(35 / (height + 0.5)));
        const x = 6 + i * 36;
        return <g key={line.id} dangerouslySetInnerHTML={{ __html: Array.from({ length: Math.min(pieces, 4) }, (_, k) => `<g transform="translate(${x} ${43 - (k + 1) * height})">${drawingOf(line.itemSku)(33, height, k)}</g>`).join('') }} />;
      })}
      <path className={styles.bed} d="M2 43H124V49H2Z" />
      <path className={styles.cab} d="M124 49V17H147L161 32H168V49Z" />
      <path className={styles.glass} d="M131 23H144L154 33H131Z" />
      {[24, 42, 146].map((x) => <circle key={x} className={styles.wheel} cx={x} cy="51" r="8" />)}
      <path className={styles.road} d="M0 60H172" />
    </svg>
  );
}
