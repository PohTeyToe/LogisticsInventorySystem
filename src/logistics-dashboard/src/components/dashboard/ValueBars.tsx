import { formatCurrency } from '../../hooks/useSettings';
import styles from './ValueBars.module.css';

/** Money per group, each with its name and its figure written out. */
export default function ValueBars({ rows }: { rows: { name: string; value: number; items: number }[] }) {
  const most = Math.max(...rows.map((r) => r.value), 1);
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return (
    <ul className={styles.bars}>
      {rows.map((row) => (
        <li key={row.name}>
          <span className={styles.name}>{row.name}</span>
          <span className={styles.value}>{formatCurrency(row.value, 0)}</span>
          <span className={styles.note}>{row.items} {row.items === 1 ? 'item' : 'items'}, {total ? Math.round((row.value / total) * 100) : 0}% of the value</span>
          <span className={styles.track}><i style={{ width: `${(row.value / most) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
