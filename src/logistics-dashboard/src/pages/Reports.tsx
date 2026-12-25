import { useCallback } from 'react';
import { Package, DollarSign, AlertTriangle, Layers } from 'lucide-react';
import Header from '../components/layout/Header';
import KpiCard from '../components/shared/KpiCard';
import Card from '../components/shared/Card';
import StatusBadge from '../components/shared/StatusBadge';
import ReportNotice from '../components/shared/ReportNotice';
import SkeletonKpiRow from '../components/shared/SkeletonKpiRow';
import ExportDropdown from '../components/shared/ExportDropdown';
import { useValuationReport, useLowStockReport } from '../hooks/queries/useReportQueries';
import { exportToCsv } from '../utils/exportCsv';
import { exportTableToPdf } from '../utils/exportPdf';
import { isAffected, reportFigure, reportTitle, useReportState } from '../utils/reportState';
import { useAnimatedCounter } from '../hooks/useAnimatedCounter';
import { formatCurrency, formatCurrencyAxis, formatCurrencyCounter } from '../hooks/useSettings';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import ChartLegend from '../components/analytics/ChartLegend';
import styles from '../styles/shared.module.css';
import crud from './CrudPage.module.css';

// Chart palette — values match CSS variables --chart-color-1 through --chart-color-8 in theme.css
const CHART_COLORS = ['#00D4AA', '#58A6FF', '#F59E0B', '#3FB950', '#F85149', '#A371F7', '#D2A8FF', '#8B949E'];

const getVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const fmtCurrency = (n: number) => formatCurrency(n, 0);

export default function Reports() {
  const valuationQuery = useValuationReport();
  const lowStockQuery = useLowStockReport();
  const report = valuationQuery.data;
  const { data: lowStock = [] } = lowStockQuery;
  const valuation = useReportState(valuationQuery);
  const alerts = useReportState(lowStockQuery);
  const loading = valuation.gap === 'Loading' || alerts.gap === 'Loading';

  const totalItems = report?.totalItems || 0;
  const categoryCount = report?.categoryBreakdown?.length || 0;
  const totalValue = report?.totalValue || 0;
  const lowStockCount = lowStock.length;
  const catData = report?.categoryBreakdown?.map((c) => ({ name: c.categoryName, value: c.totalValue, items: c.itemCount })) || [];
  const whData = report?.warehouseBreakdown?.map((w) => ({ name: w.warehouseName, value: w.totalValue, items: w.itemCount })) || [];

  const fmtInt = useCallback((n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','), []);
  const fmtDollar = useCallback((n: number) => formatCurrencyCounter(n), []);

  const animatedTotalItems = useAnimatedCounter({ target: totalItems, formatter: fmtInt, enabled: !loading });
  const animatedCategories = useAnimatedCounter({ target: categoryCount, formatter: fmtInt, enabled: !loading });
  const animatedTotalValue = useAnimatedCounter({ target: totalValue, formatter: fmtDollar, enabled: !loading });
  const animatedLowStock = useAnimatedCounter({ target: lowStockCount, formatter: fmtInt, enabled: !loading });

  // A file outlives the warning on the page, and a PDF shows the time of the export, not of the figures.
  const exportName = (name: string) => valuation.outdated ? `${name}-may-be-out-of-date` : name;

  const handleExportCategoriesCsv = () => {
    const headers = ['Category', 'Item Count', 'Total Value'];
    const rows = catData.map((c) => [c.name, c.items, c.value]);
    exportToCsv(`${exportName('category-breakdown')}.csv`, headers, rows);
  };

  const handleExportCategoriesPdf = () => {
    const headers = ['Category', 'Item Count', 'Total Value'];
    const rows = catData.map((c) => [c.name, String(c.items), String(c.value)]);
    exportTableToPdf(reportTitle('Value by Category', valuation), headers, rows, exportName('category-breakdown'));
  };

  const handleExportWarehousesCsv = () => {
    const headers = ['Warehouse', 'Item Count', 'Total Value'];
    const rows = whData.map((w) => [w.name, w.items, w.value]);
    exportToCsv(`${exportName('warehouse-breakdown')}.csv`, headers, rows);
  };

  const handleExportWarehousesPdf = () => {
    const headers = ['Warehouse', 'Item Count', 'Total Value'];
    const rows = whData.map((w) => [w.name, String(w.items), String(w.value)]);
    exportTableToPdf(reportTitle('Value by Warehouse', valuation), headers, rows, exportName('warehouse-breakdown'));
  };

  return (
    <>
      <Header title="Reports" />
      <main className={styles.content}>
        <ReportNotice reports={[{ name: 'inventory valuation', query: valuationQuery, state: valuation }, { name: 'low-stock alerts', query: lowStockQuery, state: alerts }]} />
        {loading ? (
          <SkeletonKpiRow />
        ) : (
          <div className={styles.kpiRow}>
            <KpiCard {...reportFigure('Total Items', valuation, animatedTotalItems)} icon={<Package size={18} />} variant="teal" delay={50} />
            <KpiCard {...reportFigure('Categories', valuation, animatedCategories)} icon={<Layers size={18} />} variant="blue" delay={100} />
            <KpiCard {...reportFigure('Total Value', valuation, animatedTotalValue)} icon={<DollarSign size={18} />} variant="green" delay={150} />
            <KpiCard {...reportFigure('Low Stock Items', alerts, animatedLowStock)} icon={<AlertTriangle size={18} />} variant="amber" delay={200} />
          </div>
        )}

        <div className={styles.contentGridFull}>
          <Card title={reportTitle('Value by Category', valuation)} actions={catData.length > 0 ? <ExportDropdown onExportCsv={handleExportCategoriesCsv} onExportPdf={handleExportCategoriesPdf} /> : undefined}>
            {catData.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={catData} layout="vertical">
                  <XAxis type="number" tick={{ fill: getVar('--text-muted'), fontSize: 10, fontFamily: 'JetBrains Mono' }} axisLine={false} tickLine={false} tickFormatter={formatCurrencyAxis} />
                  <YAxis type="category" dataKey="name" tick={{ fill: getVar('--text-muted'), fontSize: 11 }} axisLine={false} tickLine={false} width={80} />
                  <Tooltip contentStyle={{ background: getVar('--bg-surface'), border: `1px solid ${getVar('--border-muted')}`, borderRadius: 8, fontSize: 12 }} labelStyle={{ color: getVar('--text-primary') }} formatter={(value) => [fmtCurrency(Number(value)), 'Value']} />
                  <Bar dataKey="value" fill={CHART_COLORS[0]} radius={[0, 3, 3, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className={styles.emptyState}>{valuation.gap ?? 'No data'}</div>
            )}
          </Card>

          <Card title={reportTitle('Value by Warehouse', valuation)} actions={whData.length > 0 ? <ExportDropdown onExportCsv={handleExportWarehousesCsv} onExportPdf={handleExportWarehousesPdf} /> : undefined}>
            {whData.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie data={whData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={2}>
                      {whData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={{ background: getVar('--bg-surface'), border: `1px solid ${getVar('--border-muted')}`, borderRadius: 8, fontSize: 12 }} itemStyle={{ color: getVar('--text-primary') }} formatter={(value, name) => [fmtCurrency(Number(value)), name]} />
                  </PieChart>
                </ResponsiveContainer>
                <ChartLegend entries={whData.map((w, i) => ({ color: CHART_COLORS[i % CHART_COLORS.length], label: `${w.name}: ${fmtCurrency(w.value)}` }))} />
              </>
            ) : (
              <div className={styles.emptyState}>{valuation.gap ?? 'No data'}</div>
            )}
          </Card>
        </div>

        {alerts.gap && isAffected(alerts) && (
          <div style={{ marginTop: 16 }}>
            <Card title="Low Stock Alerts"><div className={styles.emptyState}>{alerts.gap}</div></Card>
          </div>
        )}

        {lowStock.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <Card title={reportTitle('Low Stock Alerts', alerts)} count={lowStock.length} noPadding>
              <table className={crud.table}>
                <thead>
                  <tr>
                    <th className={crud.hideMobile}>SKU</th>
                    <th>Name</th>
                    <th className={crud.hideMobile}>Warehouse</th>
                    <th>Current Qty</th>
                    <th>Reorder Level</th>
                    <th className={crud.hideMobile}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {lowStock.map((item) => (
                    <tr key={item.itemId}>
                      <td className={`${crud.mono} ${crud.hideMobile}`}>{item.sku}</td>
                      <td className={`${crud.primary} ${crud.wrapMobile}`}>{item.name}</td>
                      <td className={crud.hideMobile}>{item.warehouseName}</td>
                      <td className={`${crud.mono} ${crud.lowQty}`}>{item.currentQuantity}</td>
                      <td className={crud.mono}>{item.reorderLevel}</td>
                      <td className={crud.hideMobile}>
                        <StatusBadge variant={item.currentQuantity === 0 ? 'danger' : 'warning'}>
                          {item.currentQuantity === 0 ? 'Out of Stock' : 'Low Stock'}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        )}
      </main>
    </>
  );
}
