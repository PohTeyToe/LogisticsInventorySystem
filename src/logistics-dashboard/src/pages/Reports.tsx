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
import { formatCurrencyCounter } from '../hooks/useSettings';
import ValueBars from '../components/dashboard/ValueBars';
import Gauge from '../components/floor/Gauge';
import Piece from '../components/floor/Piece';
import styles from '../styles/shared.module.css';
import crud from './CrudPage.module.css';
import gauge from './Reports.module.css';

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
            {catData.length > 0 ? <ValueBars rows={catData} /> : <div className={styles.emptyState}>{valuation.gap ?? 'No data'}</div>}
          </Card>

          <Card title={reportTitle('Value by Warehouse', valuation)} actions={whData.length > 0 ? <ExportDropdown onExportCsv={handleExportWarehousesCsv} onExportPdf={handleExportWarehousesPdf} /> : undefined}>
            {whData.length > 0 ? <ValueBars rows={whData} /> : <div className={styles.emptyState}>{valuation.gap ?? 'No data'}</div>}
          </Card>
        </div>

        {alerts.gap && isAffected(alerts) && (
          <div className={styles.section}>
            <Card title="Low Stock Alerts"><div className={styles.emptyState}>{alerts.gap}</div></Card>
          </div>
        )}

        {lowStock.length > 0 && (
          <div className={styles.section}>
            <Card title={reportTitle('Low Stock Alerts', alerts)} count={lowStock.length} noPadding>
              <table className={crud.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th className={crud.hideMobile}>Warehouse</th>
                    <th className={crud.hideMobile}>Stock level</th>
                    <th>Current Qty</th>
                    <th>Reorder Level</th>
                    <th className={crud.hideMobile}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {lowStock.map((item) => (
                    <tr key={item.itemId}>
                      <td>
                        <div className={gauge.named}>
                          <Piece sku={item.sku} width={48} />
                          <span><b className={crud.primary}>{item.name}</b>{item.sku}</span>
                        </div>
                      </td>
                      <td className={crud.hideMobile}>{item.warehouseName}</td>
                      <td className={`${gauge.level} ${crud.hideMobile}`}><Gauge sku={item.sku} quantity={item.currentQuantity} reorderLevel={item.reorderLevel} /></td>
                      <td><StatusBadge variant="danger">{item.currentQuantity.toLocaleString()}</StatusBadge></td>
                      <td>{item.reorderLevel.toLocaleString()}</td>
                      <td className={crud.hideMobile}>{item.currentQuantity === 0 ? 'Out of Stock' : 'Low Stock'}</td>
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
