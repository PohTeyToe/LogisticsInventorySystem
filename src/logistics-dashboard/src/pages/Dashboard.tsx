import { useCallback, useRef, useMemo, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Package, DollarSign, AlertTriangle, ClipboardList, Eye, ShoppingCart, Lock, Unlock, RotateCcw } from 'lucide-react';
import { useSignalRContext } from '../hooks/useSignalRContext';
import {
  ResponsiveGridLayout, GRID_GAP, GRID_ROW_HEIGHT, growWidget, layoutsToSave, rowsForHeight, type GridLayouts, type GridLayoutItem,
} from '../lib/gridLayout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import Header from '../components/layout/Header';
import KpiCard from '../components/shared/KpiCard';
import Card from '../components/shared/Card';
import StatusBadge from '../components/shared/StatusBadge';
import Button from '../components/shared/Button';
import ReportNotice from '../components/shared/ReportNotice';
import SkeletonKpiRow from '../components/shared/SkeletonKpiRow';
import SkeletonTable from '../components/shared/SkeletonTable';
import ActivityFeed from '../components/shared/ActivityFeed';
import InventoryHeatmap from '../components/shared/InventoryHeatmap';
import NotificationCenter from '../components/shared/NotificationCenter';
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useNotifications } from '../hooks/useNotifications';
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
import { formatCurrency, formatCurrencyAxis, formatCurrencyCounter } from '../hooks/useSettings';
import { movementQuantity, movementTime } from '../utils/movement';
import { orderNumber } from '../utils/orderNumber';
import { isAffected, reportFigure, reportTitle, useReportState } from '../utils/reportState';
import type { PurchaseOrderStatus } from '../types';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer as RechartsContainer } from 'recharts';
import styles from './Dashboard.module.css';

const LAYOUT_STORAGE_KEY = 'logistics-dashboard-layout-v2'; // The first version saved heights that cut the cards off.
const LOCK_STORAGE_KEY = 'logistics-dashboard-locked';
const DRAG_HANDLE_HEIGHT = 4; // As in Dashboard.module.css. Counted when locked too, so that unlocking moves nothing.

// Rows high enough for what the cards show at first.
const DEFAULT_LAYOUTS: GridLayouts = {
  lg: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 3, minH: 3 },
    { i: 'movements', x: 0, y: 3, w: 6, h: 9, minW: 3, minH: 4 },
    { i: 'warehouses', x: 6, y: 3, w: 3, h: 9, minW: 2, minH: 4 },
    { i: 'activity', x: 9, y: 3, w: 3, h: 9, minW: 2, minH: 4 },
    { i: 'chart', x: 0, y: 12, w: 6, h: 8, minW: 3, minH: 5 },
    { i: 'pipeline', x: 6, y: 12, w: 6, h: 8, minW: 3, minH: 5 },
    { i: 'heatmap', x: 0, y: 20, w: 12, h: 11, minH: 4 },
  ],
  md: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 3, minH: 3 },
    { i: 'movements', x: 0, y: 3, w: 12, h: 8, minH: 4 },
    { i: 'warehouses', x: 0, y: 11, w: 6, h: 9, minW: 2, minH: 4 },
    { i: 'activity', x: 6, y: 11, w: 6, h: 9, minW: 2, minH: 4 },
    { i: 'chart', x: 0, y: 20, w: 6, h: 8, minW: 3, minH: 5 },
    { i: 'pipeline', x: 6, y: 20, w: 6, h: 8, minW: 3, minH: 5 },
    { i: 'heatmap', x: 0, y: 28, w: 12, h: 11, minH: 4 },
  ],
  sm: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 5, minH: 3 },
    { i: 'movements', x: 0, y: 5, w: 12, h: 8, minH: 4 },
    { i: 'warehouses', x: 0, y: 13, w: 12, h: 9, minH: 4 },
    { i: 'activity', x: 0, y: 22, w: 12, h: 9, minH: 4 },
    { i: 'chart', x: 0, y: 31, w: 12, h: 8, minH: 5 },
    { i: 'pipeline', x: 0, y: 39, w: 12, h: 8, minH: 5 },
    { i: 'heatmap', x: 0, y: 47, w: 12, h: 11, minH: 4 },
  ],
};

function loadLayouts(): GridLayouts {
  try {
    const stored = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (stored) return JSON.parse(stored);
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
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
  }, [shownLayouts, layouts]);

  const handleResetLayout = useCallback(() => {
    setLayouts(DEFAULT_LAYOUTS);
    localStorage.removeItem(LAYOUT_STORAGE_KEY);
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

  // SignalR: real-time updates — invalidate React Query caches on server events
  const { status: signalRStatus, on } = useSignalRContext();
  const queryClient = useQueryClient();

  useEffect(() => {
    const changed = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Read once, after the last event: a delivery sends one event per order line, and all users share the API's rate limit.
    // The timer outlives the page, because the next page can show the same views.
    const refresh = (...views: string[]) => {
      views.forEach((view) => changed.add(view));
      clearTimeout(timer);
      timer = setTimeout(() => {
        changed.forEach((view) => queryClient.invalidateQueries({ queryKey: [view] }));
        changed.clear();
      }, 500);
    };
    const unsubs = [
      on('InventoryUpdated', () => refresh('reports', 'inventory', 'warehouses')),
      on('StockMovementCreated', () => refresh('stockMovements', 'reports', 'inventory')),
      on('PurchaseOrderUpdated', () => refresh('purchaseOrders', 'reports', 'inventory')),
      on('LowStockAlert', () => {
        refresh('reports');
        toastRef.current('New low stock alert detected', 'warning');
      }),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, [on, queryClient]);

  // Track low stock count changes for toast notifications
  const prevLowStockCountRef = useRef<number | null>(null);
  useEffect(() => {
    if (!lowStockUpdatedAt) return; // Not loaded yet. The first list is not news.
    if (prevLowStockCountRef.current !== null && lowStock.length > prevLowStockCountRef.current) {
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

  const { notifications, markRead, markAllRead, dismissNotification } = useNotifications({
    lowStock,
    orders,
    movements,
  });

  const notificationSlot = (
    <NotificationCenter
      notifications={notifications}
      onMarkRead={markRead}
      onMarkAllRead={markAllRead}
      onDismiss={dismissNotification}
    />
  );

  const pipelineCounts = orders.reduce<Record<string, number>>((acc, o) => {
    acc[o.status] = (acc[o.status] || 0) + 1;
    return acc;
  }, {});

  const chartData = report?.categoryBreakdown?.map((c) => ({
    name: c.categoryName,
    value: c.totalValue,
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
      content: loading ? (
        <Card title="Recent Stock Movements" noPadding><SkeletonTable rows={5} cols={6} standalone /></Card>
      ) : (
        <Card title="Recent Stock Movements" noPadding>
          <table className={styles.dataTable}>
            <thead><tr><th className={styles.wideOnly}>Time</th><th>Item</th><th className={styles.wideOnly}>SKU</th><th>Type</th><th>Qty</th><th className={styles.wideOnly}>Reason</th></tr></thead>
            <tbody>
              {movements.length === 0 && <tr><td colSpan={6} className={styles.empty}>{movementsGap ?? 'No recent movements'}</td></tr>}
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className={`${styles.mono} ${styles.wideOnly}`}>{movementTime(m.timestamp)}</td>
                  <td className={`${styles.primaryText} ${styles.wrapMobile}`}>{m.itemName}</td>
                  <td className={`${styles.mono} ${styles.wideOnly}`}>{m.itemSku}</td>
                  <td><StatusBadge variant={m.type === 'IN' ? 'in' : m.type === 'OUT' ? 'out' : 'adjustment'}>{m.type}</StatusBadge></td>
                  <td className={styles.mono}>{movementQuantity(m)}</td>
                  <td className={styles.wideOnly}>{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ),
    },
    {
      key: 'warehouses',
      content: (
        <Card title="Warehouse Utilization" noPadding>
          <div className={styles.warehouseList}>
            {warehouses.map((w) => {
              const pct = Math.round(w.utilizationPercentage || 0);
              const level = pct > 85 ? 'high' : pct > 60 ? 'mid' : 'low';
              return (
                <div key={w.id} className={styles.warehouseItem} onClick={() => navigate('/warehouses')}>
                  <div className={styles.warehouseHeader}>
                    <span className={styles.warehouseName}>{w.name}</span>
                    <span className={styles.mono}>{w.itemCount || 0} items</span>
                  </div>
                  <div className={styles.utilBar} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${w.name} utilization`}>
                    <div className={`${styles.utilFill} ${styles[level]}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className={styles.warehouseMeta}>
                    <span>{w.isActive ? 'Active' : 'Inactive'}</span>
                    <span>{pct}% utilized</span>
                  </div>
                </div>
              );
            })}
            {warehouses.length === 0 && <div className={styles.emptyState}>{warehousesGap ?? 'No warehouses configured'}</div>}
          </div>
        </Card>
      ),
    },
    {
      key: 'activity',
      content: (
        <Card title="Activity Feed" noPadding><ActivityFeed movements={movements} orders={orders} maxItems={5} emptyText={movementsGap ?? ordersGap} /></Card>
      ),
    },
    {
      key: 'chart',
      content: (
        <Card title={reportTitle('Inventory Value by Category', valuation)}>
          {chartData.length > 0 ? (
            <RechartsContainer width="100%" height={240}>
              <BarChart data={chartData} layout="vertical">
                <XAxis type="number" tick={{ fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={false} tickLine={false} tickFormatter={formatCurrencyAxis} />
                <YAxis type="category" dataKey="name" width={85} tick={{ fill: 'var(--text-muted)', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: 'var(--text-primary)' }} formatter={(value) => [fmtCurrency(Number(value)), 'Value']} />
                <Bar dataKey="value" fill="var(--chart-color-1)" radius={[0, 3, 3, 0]} />
              </BarChart>
            </RechartsContainer>
          ) : <div className={styles.emptyState}>{valuation.gap ?? 'No category data available'}</div>}
        </Card>
      ),
    },
    {
      key: 'pipeline',
      content: (
        <Card title="Purchase Order Pipeline" noPadding>
          <div className={styles.pipeline}>
            {(['Pending', 'Approved', 'Shipped', 'Delivered'] as PurchaseOrderStatus[]).map((status) => (
              <div key={status} className={`${styles.pipelineStage} ${styles[`stage${status}`]}`} onClick={() => navigate(`/purchase-orders?status=${status}`)}>
                <div className={styles.pipelineCount}>{ordersGap ? '–' : pipelineCounts[status] || 0}</div>
                <div className={styles.pipelineLabel}>{status}</div>
              </div>
            ))}
          </div>
          <table className={styles.dataTable}>
            <thead><tr><th>PO Number</th><th>Supplier</th><th>Status</th><th>Total</th></tr></thead>
            <tbody>
              {orders.slice(0, 3).map((o) => (
                <tr key={o.id}>
                  <td className={`${styles.mono} ${styles.primaryText}`}>{orderNumber(o.id)}</td>
                  <td className={styles.wrapMobile}>{o.supplierName}</td>
                  <td><StatusBadge variant={o.status.toLowerCase() as 'pending' | 'approved' | 'shipped' | 'delivered'}>{o.status}</StatusBadge></td>
                  <td className={styles.mono}>{fmtCurrency(o.totalAmount)}</td>
                </tr>
              ))}
              {orders.length === 0 && <tr><td colSpan={4} className={styles.empty}>{ordersGap ?? 'No purchase orders'}</td></tr>}
            </tbody>
          </table>
        </Card>
      ),
    },
    {
      key: 'heatmap',
      content: (
        <Card title="Inventory Heatmap">
          {inventoryItems.length > 0 && categories.length > 0 && warehouses.length > 0
            ? <InventoryHeatmap items={inventoryItems} categories={categories} warehouses={warehouses} />
            : <div className={styles.emptyState}>{inventoryGap ?? 'No items yet'}</div>}
        </Card>
      ),
    },
  ];

  return (
    <>
      <Header title="Operations Dashboard" connection={signalRStatus} subtitle={lastUpdatedStr} notificationSlot={notificationSlot} />
      <main className={styles.content}>
        <ReportNotice reports={[{ name: 'inventory valuation', query: valuationQuery, state: valuation }, { name: 'low-stock alerts', query: lowStockQuery, state: alerts }]} />
        {lowStock.length > 0 && (
          <div className={styles.alertBar} role="alert">
            <AlertTriangle size={18} className={styles.alertIcon} />
            <div className={styles.alertText}>
              <strong>{lowStock.length} {lowStock.length === 1 ? 'item' : 'items'}</strong> at or below the reorder level.
            </div>
            <Button variant="danger" size="sm" onClick={() => navigate('/reports')}>Review Alerts</Button>
          </div>
        )}

        {!loading && lowStock.length > 0 && (
          <Card title={reportTitle('Low Stock Actions', alerts)} count={lowStock.length} noPadding>
            <table className={styles.dataTable}>
              <thead>
                <tr>
                  <th className={styles.hideMobile}>SKU</th>
                  <th>Item</th>
                  <th className={styles.hideMobile}>Warehouse</th>
                  <th>Current Qty</th>
                  <th className={styles.hideMobile}>Reorder Level</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {lowStock.slice(0, 5).map((item) => (
                  <tr key={item.itemId}>
                    <td className={`${styles.mono} ${styles.hideMobile}`}>{item.sku}</td>
                    <td className={`${styles.primaryText} ${styles.wrapMobile}`}>{item.name}</td>
                    <td className={styles.hideMobile}>{item.warehouseName}</td>
                    <td className={styles.mono}>
                      <StatusBadge variant="out">{item.currentQuantity}</StatusBadge>
                    </td>
                    <td className={`${styles.mono} ${styles.hideMobile}`}>{item.reorderLevel}</td>
                    <td>
                      <div className={styles.alertActions}>
                        <span className={styles.hideMobile}>
                          <Button variant="ghost" size="sm" onClick={() => navigate(`/inventory?search=${encodeURIComponent(item.sku)}`)}>
                            <Eye size={13} /> View
                          </Button>
                        </span>
                        <Button variant="primary" size="sm" onClick={() => navigate(`/purchase-orders?item=${item.itemId}&quantity=${Math.max(1, item.reorderLevel - item.currentQuantity)}`)}>
                          <ShoppingCart size={13} /> Create PO
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
