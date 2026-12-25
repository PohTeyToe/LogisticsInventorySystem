import styles from './ChartLegend.module.css';

export default function ChartLegend({ entries }: { entries: { color: string; label: string; line?: boolean }[] }) {
  return (
    <ul className={styles.legend}>
      {entries.map(({ color, label, line }) => (
        <li key={label}>
          <span className={line ? styles.line : styles.swatch} style={{ background: color }} />
          {label}
        </li>
      ))}
    </ul>
  );
}
