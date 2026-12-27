import Skeleton from './Skeleton';
import card from './KpiCard.module.css';
import styles from '../../styles/shared.module.css';

export default function SkeletonKpiRow() {
  return (
    <div className={styles.kpiRow}>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className={card.card}>
          <div className={card.header}><Skeleton width={110} height={14} /></div>
          <Skeleton width={130} height={40} />
          <div className={card.note}><Skeleton width={150} height={13} /></div>
        </div>
      ))}
    </div>
  );
}
