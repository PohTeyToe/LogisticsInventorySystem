import { useMemo } from 'react';
import Header from '../components/layout/Header';
import Button from '../components/shared/Button';
import {
  AnalyticsKpiRow,
  AbcAnalysis,
  MovementTrends,
  TopMovers,
} from '../components/analytics';
import {
  computeAbcAnalysis,
  computeMovementTrends,
  computeTopMovers,
  movementScope,
} from '../components/analytics/analyticsHelpers';
import { useAllInventoryItems } from '../hooks/queries/useInventoryQueries';
import { useStockMovementsList } from '../hooks/queries/useStockMovementQueries';
import { useValuationReport } from '../hooks/queries/useReportQueries';
import type { InventoryItem, StockMovement } from '../types';
import crud from './CrudPage.module.css';
import styles from './Analytics.module.css';

const NO_ITEMS: InventoryItem[] = [];
const NO_MOVEMENTS: StockMovement[] = [];

export default function Analytics() {
  const inventory = useAllInventoryItems();
  const movementList = useStockMovementsList();
  const valuation = useValuationReport();
  const inventoryItems = inventory.data?.rows ?? NO_ITEMS;
  const movements = movementList.data ?? NO_MOVEMENTS;

  // A failed source has no data to show. Its sections are left out, because zeros would look like real results.
  const sources = [
    { name: 'inventory items', query: inventory },
    { name: 'stock movements', query: movementList },
    { name: 'inventory valuation', query: valuation },
  ];
  const missing = sources.filter(({ query }) => query.isLoadingError);
  const outdated = sources.filter(({ query }) => query.isRefetchError);
  const names = (list: typeof sources) => list.map(({ name }) => name).join(', ');
  const incomplete = inventory.data?.complete === false;
  const offline = sources.some(({ query }) => query.isPaused);
  const retryable = sources.filter(({ query }) => query.isError || (incomplete && query === inventory));

  // ---------- Computed data ----------
  const abcData = useMemo(() => computeAbcAnalysis(inventoryItems), [inventoryItems]);
  const trendData = useMemo(() => computeMovementTrends(movements), [movements]);
  const topMovers = useMemo(() => computeTopMovers(movements), [movements]);

  // Adjustments add nothing to the trend or the volumes.
  const inOutScope = movementScope(movements, 'IN', 'OUT');

  const unitsOf = (type: StockMovement['type']) => movements.reduce((sum, m) => (m.type === type ? sum + m.quantity : sum), 0);

  return (
    <>
      <Header title="Analytics" subtitle="Inventory performance insights" />
      <main className={styles.content}>
        {(offline || retryable.length > 0) && (
          <div className={crud.notice} role="alert">
            <div>
              {offline && <p>You are offline. Loading continues when the connection returns.</p>}
              {missing.length > 0 && <p>Could not load: {names(missing)}. The summary figures and the charts that need this data are hidden.</p>}
              {outdated.length > 0 && <p>Could not refresh: {names(outdated)}. The figures may be out of date.</p>}
              {incomplete && <p>The inventory changed while it was loading. Some items may be missing from these figures.</p>}
            </div>
            {retryable.length > 0 && (
              <Button
                disabled={retryable.some(({ query }) => query.fetchStatus !== 'idle')}
                onClick={() => retryable.forEach(({ query }) => void query.refetch())}
              >
                Try again
              </Button>
            )}
          </div>
        )}

        {missing.length === 0 && (
          <AnalyticsKpiRow
            unitsOut={unitsOf('OUT')}
            unitsIn={unitsOf('IN')}
            wellStocked={inventoryItems.filter((item) => item.quantity > item.reorderLevel).length}
            itemCount={inventoryItems.length}
            inventoryValue={valuation.data?.totalValue ?? 0}
            outScope={movementScope(movements, 'OUT')}
            inScope={movementScope(movements, 'IN')}
            loading={sources.some(({ query }) => query.isPending)}
          />
        )}

        <div className={styles.chartGrid}>
          {!inventory.isLoadingError && <AbcAnalysis data={abcData} loading={inventory.isPending} />}
          {!movementList.isLoadingError && <MovementTrends data={trendData} scope={inOutScope} loading={movementList.isPending} />}
        </div>

        {!movementList.isLoadingError && <TopMovers data={topMovers} scope={inOutScope} loading={movementList.isPending} />}
      </main>
    </>
  );
}
