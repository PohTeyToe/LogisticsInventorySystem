import type { CSSProperties } from 'react';
import styles from './WarehouseStacks.module.css';

/** Products that are far from the yellow, as cartons in one rack. It opens the list of them. */
export default function RackBlock({ count, onOpen, style }: { count: number; onOpen: () => void; style: CSSProperties }) {
  const cartons = Array.from({ length: 24 }, (_, i) => ({ x: 9 + (i % 6) * 22, y: 6 + Math.floor(i / 6) * 40, tall: i % 5 !== 2 }));
  return (
    <button type="button" className={styles.rack} style={style} onClick={onOpen}>
      <svg viewBox="0 0 148 166" aria-hidden="true">
        {cartons.map(({ x, y, tall }, i) => i % 11 !== 7 && (
          <g key={i}>
            <rect x={x} y={y + (tall ? 0 : 10)} width="19" height={tall ? 30 : 20} className={styles.carton} />
            <path d={`M${x + 9.5} ${y + (tall ? 0 : 10)}v6`} className={styles.seam} />
          </g>
        ))}
        {[36, 76, 116, 156].map((y) => <path key={y} d={`M0 ${y + 2}h148`} className={styles.beam} />)}
        <path d="M3 0v166M145 0v166" className={styles.post} />
      </svg>
      <span><b>{count.toLocaleString()} more</b> well above the yellow</span>
    </button>
  );
}
