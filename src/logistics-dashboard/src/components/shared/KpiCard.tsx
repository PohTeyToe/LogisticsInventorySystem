import type { ReactNode } from 'react';
import styles from './KpiCard.module.css';

type Variant = 'teal' | 'blue' | 'amber' | 'green';

interface KpiCardProps {
  label: string;
  value: string;
  icon: ReactNode;
  variant: Variant;
  delay?: number;
  valueRef?: React.RefCallback<HTMLElement>;
  note?: string;
}

export default function KpiCard({ label, value, icon, variant, delay = 0, valueRef, note }: KpiCardProps) {
  return (
    <div
      className={`${styles.card} ${styles[variant]}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className={styles.header}>
        <div className={styles.label}>{label}</div>
        <div className={styles.icon}>{icon}</div>
      </div>
      <div className={styles.value} ref={valueRef}>{value}</div>
      {note && <div className={styles.note}>{note}</div>}
    </div>
  );
}
