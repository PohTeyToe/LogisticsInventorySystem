import { useDeferredValue } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import Header from '../components/layout/Header';
import LoadingDock from '../components/dock/LoadingDock';
import type { LayoutOffer } from '../components/layout/Header';
import Roll from '../components/dashboard/Roll';
import Card from '../components/shared/Card';
import { useDashboardMovements } from '../hooks/queries/useDashboardQueries';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import { useReportState } from '../utils/reportState';
import type { StockMovement } from '../types';
import styles from './Dashboard.module.css';

const NONE: StockMovement[] = [];

/** The loading dock, and under it what has just come and gone. Everything else about the stock has a page of its own. */
export default function Dashboard() {
  const layout = useOutletContext<LayoutOffer>();
  const query = useDashboardMovements();
  const movements = useDeferredValue(query.data ?? NONE); // The hand on the floor goes first.
  const { gap } = useReportState(query); // Why the list is not there yet. An empty one would look like a real one.
  useLiveRefresh();

  return (
    <>
      <LoadingDock />
      <div className={styles.activity}>{layout?.navigation}<Header quiet title="Activity" /></div>
      <main className={styles.content}>
        <Card title="Recent Stock Movements" actions={<Link to="/stock-movements">All movements</Link>} noPadding>
          <Roll brief movements={movements} most={5} empty={gap ?? 'No recent activity'} />
        </Card>
      </main>
    </>
  );
}
