import Card from '../shared/Card';
import SkeletonTable from '../shared/SkeletonTable';
import StatusBadge from '../shared/StatusBadge';
import type { TopMover } from './analyticsHelpers';
import styles from './TopMovers.module.css';

interface TopMoversProps {
  data: TopMover[];
  scope: string;
  loading: boolean;
}

export default function TopMovers({ data, scope, loading }: TopMoversProps) {
  if (loading) {
    return (
      <Card title="Top Movers by Volume" count="Top 10" noPadding>
        <SkeletonTable rows={10} cols={6} standalone />
      </Card>
    );
  }

  return (
    <Card title="Top Movers by Volume" count={data.length > 0 ? `Top ${data.length} from ${scope}` : scope} noPadding>
      <table className={styles.dataTable}>
        <thead>
          <tr>
            <th className={styles.hideMobile}>SKU</th>
            <th>Name</th>
            <th>Units In</th>
            <th>Units Out</th>
            <th>Net<span className={styles.hideMobile}> Change</span></th>
            <th className={styles.hideMobile}>Direction</th>
          </tr>
        </thead>
        <tbody>
          {data.length === 0 && (
            <tr><td colSpan={6} className={styles.empty}>No movement data</td></tr>
          )}
          {data.map((m) => (
            <tr key={m.sku}>
              <td className={`${styles.mono} ${styles.primaryText} ${styles.hideMobile}`}>{m.sku}</td>
              <td className={`${styles.primaryText} ${styles.name}`}>{m.name}</td>
              <td className={`${styles.mono} ${m.unitsIn ? styles.positive : styles.neutral}`}>{m.unitsIn ? `+${m.unitsIn.toLocaleString()}` : 0}</td>
              <td className={`${styles.mono} ${m.unitsOut ? styles.negative : styles.neutral}`}>{m.unitsOut ? `-${m.unitsOut.toLocaleString()}` : 0}</td>
              <td className={`${styles.mono} ${m.netChange > 0 ? styles.positive : m.netChange < 0 ? styles.negative : styles.neutral}`}>
                {m.netChange > 0 ? '+' : ''}{m.netChange.toLocaleString()}
              </td>
              <td className={styles.hideMobile}>
                <StatusBadge variant={m.netChange > 0 ? 'in' : m.netChange < 0 ? 'out' : 'adjustment'}>
                  {m.netChange > 0 ? 'Net In' : m.netChange < 0 ? 'Net Out' : 'Balanced'}
                </StatusBadge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
