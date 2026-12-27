import { useCallback, useRef, useMemo, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, DollarSign, AlertTriangle, ClipboardList, Lock, Unlock, RotateCcw } from 'lucide-react';
import {
  ResponsiveGridLayout, GRID_GAP, GRID_ROW_HEIGHT, fromFirstDashboard, growWidget, layoutsToSave, rowsForHeight, type GridLayouts, type GridLayoutItem,
} from '../lib/gridLayout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import Header from '../components/layout/Header';
import Floor from '../components/floor/Floor';
import LowTickets from '../components/dashboard/LowTickets';
import OrderStops from '../components/dashboard/OrderStops';
import Roll from '../components/dashboard/Roll';
import StockPlan from '../components/dashboard/StockPlan';
import ValueBars from '../components/dashboard/ValueBars';
import KpiCard from '../components/shared/KpiCard';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import ReportNotice from '../components/shared/ReportNotice';
import SkeletonKpiRow from '../components/shared/SkeletonKpiRow';
import SkeletonTable from '../components/shared/SkeletonTable';
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useToast } from '../hooks/useToastSimple';
import ToastContainer from '../components/shared/ToastContainer';
import {
  useDashboardValuation,
  useDashboardLowStock,
  useDashboardMovements,
  useDashboardWarehouses,
  useDashboardOrders,
  useDashboardInventory,
  useDashboardCategories,
} from '../hooks/queries/useDashboardQueries';
import { formatCurrency, formatCurrencyCounter } from '../hooks/useSettings';
import { isAffected, reportFigure, reportTitle, useReportState } from '../utils/reportState';
import styles from './Dashboard.module.css';

const LAYOUT_STORAGE_KEY = 'logistics-dashboard-layout-v3';
const FIRST_LAYOUT_STORAGE_KEY = 'logistics-dashboard-layout-v2'; // From the dashboard before this one, with other widgets.
const LOCK_STORAGE_KEY = 'logistics-dashboard-locked';
const DRAG_HANDLE_HEIGHT = 4; // As in Dashboard.module.css. Counted when locked too, so that unlocking moves nothing.

// Rows high enough for what the cards show at first.
const DEFAULT_LAYOUTS: GridLayouts = {
  lg: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 3, minH: 3 },
    { i: 'movements', x: 0, y: 3, w: 7, h: 19, minW: 3, minH: 4 },
    { i: 'pipeline', x: 7, y: 3, w: 5, h: 7, minW: 3, minH: 5 },
    { i: 'chart', x: 7, y: 10, w: 5, h: 12, minW: 3, minH: 5 },
    { i: 'heatmap', x: 0, y: 22, w: 12, h: 14, minH: 4 },
  ],
  md: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 3, minH: 3 },
    { i: 'movements', x: 0, y: 3, w: 12, h: 16, minH: 4 },
    { i: 'pipeline', x: 0, y: 19, w: 6, h: 11, minW: 3, minH: 5 },
    { i: 'chart', x: 6, y: 19, w: 6, h: 11, minW: 3, minH: 5 },
    { i: 'heatmap', x: 0, y: 30, w: 12, h: 16, minH: 4 },
  ],
  sm: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 5, minH: 3 },
    { i: 'movements', x: 0, y: 5, w: 12, h: 16, minH: 4 },
    { i: 'pipeline', x: 0, y: 21, w: 12, h: 7, minH: 5 },
    { i: 'chart', x: 0, y: 28, w: 12, h: 11, minH: 5 },
    { i: 'heatmap', x: 0, y: 39, w: 12, h: 18, minH: 4 },
  ],
};

function loadLayouts(): GridLayouts {
  try {
    const stored = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (stored) return JSON.parse(stored);
    const first = localStorage.getItem(FIRST_LAYOUT_STORAGE_KEY);
    if (first) return fromFirstDashboard(JSON.parse(first), DEFAULT_LAYOUTS);
  } catch { /* ignore */ }
  return DEFAULT_LAYOUTS;
}

function loadLocked(): boolean {
  try {
    const stored = localStorage.getItem(LOCK_STORAGE_KEY);
    if (stored !== null) return stored === 'true';
  } catch { /* ignore */ }
  return true;
}

const fmt = (n: number) => n.toLocaleString();
const fmtCurrency = (n: number) => formatCurrency(n, 0);

/** A gap already has its own note, which says why there is no figure. */
const withNote = (figure: ReturnType<typeof reportFigure>, note: string) => ('note' in figure ? figure : { ...figure, note });

export default function Dashboard() {
  const navigate = useNavigate();
  const { toasts, addToast, dismiss } = useToast();
  const toastRef = useRef(addToast);
  useEffect(() => { toastRef.current = addToast; }, [addToast]);

  // Grid layout state
  const [layouts, setLayouts] = useState<GridLayouts>(loadLayouts);
  const [locked, setLocked] = useState(loadLocked);
  // Where the sidebar goes away, the cards follow each other at their own height, and there is nothing to arrange.
  const stacked = useMediaQuery('(max-width: 1024px)');

  // The summary cards stack on a narrow window and get taller with a note or larger text, so a number of rows that is
  // set in advance cuts them off. Their widget is shown at least as high as they are now. What is saved stays the user's.
  const [kpiRows, setKpiRows] = useState(0);
  const kpiRowRef = useCallback((row: HTMLDivElement | null) => {
    if (!row || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setKpiRows(rowsForHeight(row.offsetHeight + DRAG_HANDLE_HEIGHT)));
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  const shownLayouts = useMemo(() => growWidget(layouts, 'kpi', kpiRows), [layouts, kpiRows]);

  const handleLayoutChange = useCallback((_layout: GridLayoutItem[], allLayouts: GridLayouts) => {
    const next = layoutsToSave(allLayouts, shownLayouts, layouts, 'kpi');
    setLayouts(next);
    // Only what somebody arranged. The grid also reports the default, and that may change with the next version.
    if (!locked) localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
  }, [shownLayouts, layouts, locked]);

  const handleResetLayout = useCallback(() => {
    setLayouts(DEFAULT_LAYOUTS);
    localStorage.removeItem(LAYOUT_STORAGE_KEY);
    localStorage.removeItem(FIRST_LAYOUT_STORAGE_KEY);
    addToast('Dashboard layout reset to default', 'success');
  }, [addToast]);

  const handleToggleLock = useCallback(() => {
    setLocked((prev) => {
      const next = !prev;
      localStorage.setItem(LOCK_STORAGE_KEY, String(next));
      return next;
    });
  }, []);

  const valuationQuery = useDashboardValuation();
  const lowStockQuery = useDashboardLowStock();
  const report = valuationQuery.data;
  const { data: lowStock = [], dataUpdatedAt: lowStockUpdatedAt } = lowStockQuery;
  const movementsQuery = useDashboardMovements();
  const warehousesQuery = useDashboardWarehouses();
  const ordersQuery = useDashboardOrders();
  const inventoryQuery = useDashboardInventory();
  const { data: movements = [] } = movementsQuery;
  const { data: warehouses = [] } = warehousesQuery;
  const { data: orders = [] } = ordersQuery;
  const { data: inventoryData } = inventoryQuery;
  const { data: categories = [] } = useDashboardCategories();

  const inventoryItems = inventoryData?.rows ?? [];
  const valuation = useReportState(valuationQuery);
  const alerts = useReportState(lowStockQuery);
  const loading = valuation.gap === 'Loading';
  // Why a list is not there yet. Without it, an empty list would look like a real one.
  const movementsGap = useReportState(movementsQuery).gap;
  const warehousesGap = useReportState(warehousesQuery).gap;
  const orderList = useReportState(ordersQuery);
  const ordersGap = orderList.gap;
  const inventoryGap = useReportState(inventoryQuery).gap;

  useLiveRefresh();

  // Track low stock count changes for toast notifications
  const ownChangeRef = useRef(0); // The floor already shows what the visitor does there.
  const prevLowStockCountRef = useRef<number | null>(null);
  useEffect(() => {
    if (!lowStockUpdatedAt) return; // Not loaded yet. The first list is not news.
    if (prevLowStockCountRef.current !== null && lowStock.length > prevLowStockCountRef.current && Date.now() - ownChangeRef.current > 3000) {
      toastRef.current(
        `${lowStock.length - prevLowStockCountRef.current} new low stock alert${lowStock.length - prevLowStockCountRef.current > 1 ? 's' : ''} detected`,
        'warning',
      );
    }
    prevLowStockCountRef.current = lowStock.length;
  }, [lowStock.length, lowStockUpdatedAt]);

  // One time cannot speak for both reports when one of them is missing or old. The notice gives the time of old figures.
  const lastUpdated = lowStockUpdatedAt && ![valuation, alerts].some(isAffected) ? new Date(lowStockUpdatedAt) : null;

  // Stable formatters for animated counters (avoid new refs each render)
  const fmtItems = useCallback((n: number) => fmt(Math.round(n)), []);
  const fmtCount = useCallback((n: number) => String(Math.round(n)), []);

  // Animated counters
  const totalItems = useAnimatedCounter({
    target: report?.totalItems || 0,
    formatter: fmtItems,
    enabled: !loading,
  });
  const totalValue = useAnimatedCounter({
    target: report?.totalValue || 0,
    formatter: formatCurrencyCounter,
    enabled: !loading,
  });
  const lowStockCounter = useAnimatedCounter({
    target: lowStock.length,
    formatter: fmtCount,
    enabled: !loading,
    duration: 800,
  });
  const openOrders = orders.filter((o) => ['Pending', 'Approved', 'Shipped'].includes(o.status));
  const openOrderCounter = useAnimatedCounter({
    target: openOrders.length,
    formatter: fmtCount,
    enabled: !loading,
    duration: 800,
  });

  const chartData = report?.categoryBreakdown?.map((c) => ({
    name: c.categoryName,
    value: c.totalValue,
    items: c.itemCount,
  })) || [];

  const lastUpdatedStr = lastUpdated
    ? `Last updated: ${lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : '';

  const widgets: { key: string; className?: string; content: ReactNode }[] = [
    {
      key: 'kpi',
      className: styles.kpiWidget,
      content: loading ? <SkeletonKpiRow /> : (
        <div className={styles.kpiRow} ref={kpiRowRef}>
          <KpiCard {...withNote(reportFigure('Total Items', valuation, totalItems), `in ${chartData.length} ${chartData.length === 1 ? 'category' : 'categories'}`)} icon={<Package size={18} />} variant="teal" delay={50} />
          <KpiCard {...withNote(reportFigure('Inventory Value', valuation, totalValue), 'Quantity in stock × unit price')} icon={<DollarSign size={18} />} variant="blue" delay={100} />
          <KpiCard {...withNote(reportFigure('Low Stock Alerts', alerts, lowStockCounter), 'At or below the reorder level')} icon={<AlertTriangle size={18} />} variant="amber" delay={150} />
          <KpiCard {...withNote(reportFigure('Open Purchase Orders', orderList, openOrderCounter), `${fmtCurrency(openOrders.reduce((sum, o) => sum + o.totalAmount, 0))} not delivered yet`)} icon={<ClipboardList size={18} />} variant="green" delay={200} />
        </div>
      ),
    },
    {
      key: 'movements',
      content: (
        <Card title="Recent Stock Movements" actions={<Link to="/stock-movements">All movements</Link>} noPadding>
          {loading ? <SkeletonTable rows={5} cols={3} standalone /> : <Roll movements={movements} orders={orders} most={11} empty={movementsGap ?? ordersGap ?? 'No recent activity'} />}
        </Card>
      ),
    },
    {
      key: 'pipeline',
      content: (
        <Card title="Purchase Order Pipeline" noPadding><OrderStops orders={orders} gap={ordersGap} /></Card>
      ),
    },
    {
      key: 'chart',
      content: (
        <Card title={reportTitle('Inventory Value by Category', valuation)}>
          {chartData.length > 0 ? <ValueBars rows={chartData} /> : <div className={styles.emptyState}>{valuation.gap ?? 'No category data available'}</div>}
        </Card>
      ),
    },
    {
      key: 'heatmap',
      content: (
        <Card title="What Is Where" noPadding>
          {inventoryItems.length > 0 && categories.length > 0 && warehouses.length > 0
            ? <StockPlan items={inventoryItems} categories={categories} warehouses={warehouses} />
            : <div className={styles.emptyState}>{warehouses.length === 0 ? warehousesGap ?? 'No warehouses configured' : inventoryGap ?? 'No items yet'}</div>}
        </Card>
      ),
    },
  ];

  return (
    <>
      <Header quiet title="Operations Dashboard" subtitle={lastUpdatedStr} />
      <Floor onChange={() => { ownChangeRef.current = Date.now(); }} />
      <main className={styles.content}>
        <ReportNotice reports={[{ name: 'inventory valuation', query: valuationQuery, state: valuation }, { name: 'low-stock alerts', query: lowStockQuery, state: alerts }]} />
        {!loading && lowStock.length > 0 && (
          <Card title={reportTitle('Low Stock Actions', alerts)} count={lowStock.length} noPadding actions={<Button onClick={() => navigate('/reports')}>Review alerts</Button>}>
            <LowTickets alerts={lowStock} />
          </Card>
        )}

        {stacked ? (
          <div className={styles.stack}>
            {widgets.map(({ key, className, content }) => <div key={key} className={className}>{content}</div>)}
          </div>
        ) : (
          <>
            <div className={styles.gridControls}>
              <Button variant="ghost" size="sm" onClick={handleToggleLock} title={locked ? 'Unlock layout to drag and resize widgets' : 'Lock layout'}>
                {locked ? <Lock size={14} /> : <Unlock size={14} />}
                {locked ? 'Unlock Layout' : 'Lock Layout'}
              </Button>
              {!locked && (
                <Button variant="ghost" size="sm" onClick={handleResetLayout}>
                  <RotateCcw size={14} /> Reset Layout
                </Button>
              )}
            </div>

            <ResponsiveGridLayout
              className={`${styles.gridLayout} ${locked ? styles.gridLocked : ''}`}
              layouts={shownLayouts}
              breakpoints={{ lg: 1200, md: 996, sm: 0 }}
              cols={{ lg: 12, md: 12, sm: 12 }}
              rowHeight={GRID_ROW_HEIGHT}
              isDraggable={!locked}
              isResizable={!locked}
              onLayoutChange={handleLayoutChange}
              draggableHandle={`.${styles.widgetDragHandle}`}
              compactType="vertical"
              margin={[GRID_GAP, GRID_GAP]}
            >
              {widgets.map(({ key, className = '', content }) => (
                <div key={key} className={`${styles.gridWidget} ${className}`}>
                  <div className={styles.widgetDragHandle} />
                  {content}
                </div>
              ))}
            </ResponsiveGridLayout>
          </>
        )}
      </main>
      <ToastContainer toasts={toasts} dismiss={dismiss} />
    </>
  );
}
