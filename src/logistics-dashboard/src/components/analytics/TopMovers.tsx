import Card from '../shared/Card';
import SkeletonTable from '../shared/SkeletonTable';
import Piece from '../floor/Piece';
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
        <SkeletonTable rows={10} cols={5} standalone />
      </Card>
    );
  }

  const most = Math.max(1, ...data.map((m) => Math.max(m.unitsIn, m.unitsOut)));
  return (
    <Card title="Top Movers by Volume" count={data.length > 0 ? `Top ${data.length} from ${scope}` : scope} noPadding>
      <table className={styles.dataTable}>
        <thead>
          <tr>
            <th>Name</th>
            <th className={styles.units}>Units In</th>
            <th className={styles.units}>Units Out</th>
            <th className={styles.net}>Net<span className={styles.hideMobile}> Change</span></th>
            <th className={styles.hideMobile}>Direction</th>
          </tr>
        </thead>
        <tbody>
          {data.length === 0 && (
            <tr><td colSpan={5} className={styles.empty}>No movement data</td></tr>
          )}
          {data.map((m) => (
            <tr key={m.sku}>
              <td>
                <div className={styles.named}>
                  <Piece sku={m.sku} width={46} />
                  <span><b>{m.name}</b>{m.sku}</span>
                </div>
              </td>
              <td className={styles.units}><i className={styles.in} style={{ width: `${(m.unitsIn / most) * 100}%` }} /><b>{m.unitsIn ? `+${m.unitsIn.toLocaleString()}` : 0}</b></td>
              <td className={styles.units}><i className={styles.out} style={{ width: `${(m.unitsOut / most) * 100}%` }} /><b>{m.unitsOut ? `-${m.unitsOut.toLocaleString()}` : 0}</b></td>
              <td className={styles.net}>{m.netChange > 0 ? '+' : ''}{m.netChange.toLocaleString()}</td>
              <td className={styles.hideMobile}>{m.netChange > 0 ? 'Net In' : m.netChange < 0 ? 'Net Out' : 'Balanced'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
