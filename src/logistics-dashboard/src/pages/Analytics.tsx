import { useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import Header from '../components/layout/Header';
import Button from '../components/shared/Button';
import {
  AnalyticsKpiRow,
  AbcAnalysis,
  MovementTrends,
  CategoryDistribution,
  TopMovers,
} from '../components/analytics';
import {
  computeAbcAnalysis,
  computeMovementTrends,
  computeTopMovers,
  movementScope,
  computeCategoryTreemap,
} from '../components/analytics/analyticsHelpers';
import { useAllInventoryItems } from '../hooks/queries/useInventoryQueries';
import { useStockMovementsList } from '../hooks/queries/useStockMovementQueries';
import { useValuationReport } from '../hooks/queries/useReportQueries';
import type { InventoryItem, StockMovement } from '../types';
import styles from './Analytics.module.css';

const NO_ITEMS: InventoryItem[] = [];
const NO_MOVEMENTS: StockMovement[] = [];

export default function Analytics() {
  const { onSearchClick } = useOutletContext<{ onSearchClick?: () => void }>();

  const inventory = useAllInventoryItems();
  const movementList = useStockMovementsList();
  const valuation = useValuationReport();
  const inventoryItems = inventory.data?.rows ?? NO_ITEMS;
  const movements = movementList.data ?? NO_MOVEMENTS;
  const report = valuation.data;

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
  const treemapData = useMemo(() => (report ? computeCategoryTreemap(report) : []), [report]);

  // Adjustments add nothing to the trend or the volumes.
  const inOutScope = movementScope(movements, 'IN', 'OUT');

  // ---------- KPI calculations ----------
  const totalOutQty = useMemo(
    () => movements.filter((m) => m.type === 'OUT').reduce((s, m) => s + m.quantity, 0),
    [movements],
  );
  const avgInventoryValue = useMemo(() => {
    if (!report) return 0;
    return report.totalValue || 0;
  }, [report]);

  const turnoverRate = useMemo(
    () => avgInventoryValue > 0 ? totalOutQty / (avgInventoryValue / 100) : 0,
    [totalOutQty, avgInventoryValue],
  );

  const avgDaysRestock = useMemo(() => {
    const inMovements = movements
      .filter((m) => m.type === 'IN')
      .map((m) => new Date(m.timestamp).getTime())
      .sort((a, b) => a - b);
    if (inMovements.length < 2) return 0;
    let totalGap = 0;
    for (let i = 1; i < inMovements.length; i++) {
      totalGap += inMovements[i] - inMovements[i - 1];
    }
    return Math.round(totalGap / (inMovements.length - 1) / (1000 * 60 * 60 * 24));
  }, [movements]);

  const stockAccuracy = useMemo(() => {
    if (inventoryItems.length === 0) return 0;
    const inStock = inventoryItems.filter((it) => it.quantity > 0).length;
    return (inStock / inventoryItems.length) * 100;
  }, [inventoryItems]);

  const carryingCost = useMemo(() => (report?.totalValue || 0) * 0.25, [report]);

  return (
    <>
      <Header title="Analytics" subtitle="Inventory performance insights" onSearchClick={onSearchClick} />
      <main className={styles.content}>
        {(offline || retryable.length > 0) && (
          <div className={styles.notice} role="alert">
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
            turnoverRate={turnoverRate}
            avgDaysRestock={avgDaysRestock}
            stockAccuracy={stockAccuracy}
            carryingCost={carryingCost}
            turnoverScope={movementScope(movements, 'OUT')}
            restockScope={movementScope(movements, 'IN')}
            loading={sources.some(({ query }) => query.isPending)}
          />
        )}

        <div className={styles.chartGrid}>
          {!inventory.isLoadingError && <AbcAnalysis data={abcData} loading={inventory.isPending} />}
          {!movementList.isLoadingError && <MovementTrends data={trendData} scope={inOutScope} loading={movementList.isPending} />}
        </div>

        {!valuation.isLoadingError && (
          <div className={styles.chartGridFull}>
            <CategoryDistribution data={treemapData} loading={valuation.isPending} />
          </div>
        )}

        {!movementList.isLoadingError && <TopMovers data={topMovers} scope={inOutScope} loading={movementList.isPending} />}
      </main>
    </>
  );
}
