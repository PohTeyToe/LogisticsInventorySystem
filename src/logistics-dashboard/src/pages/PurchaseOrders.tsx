import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Plus, Search } from 'lucide-react';
import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import StatusBadge from '../components/shared/StatusBadge';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import Pagination from '../components/shared/Pagination';
import DetailDrawer from '../components/shared/DetailDrawer';
import ListNotice from '../components/shared/ListNotice';
import ExportDropdown from '../components/shared/ExportDropdown';
import CreatePurchaseOrderModal from '../components/purchase-orders/CreatePurchaseOrderModal';
import PurchaseOrderDetail from '../components/purchase-orders/PurchaseOrderDetail';
import { usePurchaseOrdersList, useUpdatePurchaseOrderStatus, orderStatusWrite, purchaseOrderKeys } from '../hooks/queries/usePurchaseOrderQueries';
import { describeWriteError } from '../utils/writeError';
import { exportToCsv } from '../utils/exportCsv';
import { exportTableToPdf } from '../utils/exportPdf';
import { useToast } from '../hooks/useToastSimple';
import { useTableSort } from '../hooks/useTableSort';
import { usePagination } from '../hooks/usePagination';
import { formatCurrency } from '../hooks/useSettings';
import { orderNumber } from '../utils/orderNumber';
import type { PurchaseOrder, PurchaseOrderStatus } from '../types';
import styles from './CrudPage.module.css';
import dashStyles from '../styles/shared.module.css';

const statusFlow: Record<string, PurchaseOrderStatus | null> = {
  Pending: 'Approved',
  Approved: 'Shipped',
  Shipped: 'Delivered',
  Delivered: null,
  Cancelled: null,
};

/** What the button does that moves an order on. */
const stepName: Partial<Record<PurchaseOrderStatus, string>> = { Pending: 'Approve', Approved: 'Ship', Shipped: 'Deliver' };

const allStatuses: (PurchaseOrderStatus | 'All')[] = ['All', 'Pending', 'Approved', 'Shipped', 'Delivered', 'Cancelled'];

const NO_ORDERS: PurchaseOrder[] = [];

type SortKey = 'orderDate' | 'status' | 'totalAmount';

const accessor = (item: PurchaseOrder, key: SortKey) => {
  switch (key) {
    case 'orderDate': return item.orderDate;
    case 'status': return item.status;
    case 'totalAmount': return item.totalAmount;
  }
};

export default function PurchaseOrders() {
  const [search, setSearch] = useState('');
  // A link here can start an order for one item, or name the status to show.
  const [link, setLink] = useSearchParams();
  const filter = allStatuses.find((s) => s === link.get('status')) ?? 'All';
  const setFilter = (status: typeof filter) => setLink(status === 'All' ? {} : { status }, { replace: true });
  const linkedItemId = Number(link.get('item')) || undefined;
  const [createModalOpen, setCreateModalOpen] = useState(linkedItemId !== undefined);
  const [detailOrderId, setDetailOrderId] = useState<number | null>(null);
  const { toasts, addToast, dismiss } = useToast();
  const queryClient = useQueryClient();

  const queryStatus = filter === 'All' ? undefined : filter;
  const list = usePurchaseOrdersList(queryStatus);
  const orders = list.data ?? NO_ORDERS;
  const current = list.isSuccess && list.fetchStatus === 'idle';
  const emptyText = !list.data ? 'Purchase orders not loaded'
    : current ? 'No purchase orders found' : 'No purchase orders in the last loaded list';
  const statusMutation = useUpdatePurchaseOrderStatus();
  // A repeated delivery could add its stock twice. So no status changes while one is saving, here or since an
  // earlier visit, or while the list may still show the status from before it.
  const mayAdvance = useIsMutating(orderStatusWrite) === 0 && current;

  const filtered = useMemo(() => {
    if (!search.trim()) return orders;
    const q = search.toLowerCase();
    return orders.filter((o) =>
      o.supplierName.toLowerCase().includes(q) ||
      orderNumber(o.id).toLowerCase().includes(q) ||
      o.status.toLowerCase().includes(q)
    );
  }, [orders, search]);

  const { sortedItems, toggleSort, getSortIndicator } = useTableSort<PurchaseOrder, SortKey>(filtered, accessor);
  const { paginatedItems, page, pageSize, totalPages, setPage, setPageSize, startIndex, endIndex, totalItems } = usePagination(sortedItems);

  const refreshOrders = () => { void queryClient.cancelQueries({ queryKey: purchaseOrderKeys.all }); void queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all }); };

  const advanceStatus = async (id: number, currentStatus: PurchaseOrderStatus) => {
    const next = statusFlow[currentStatus];
    if (!next || queryClient.isMutating(orderStatusWrite)) return; // Also covers a press before the buttons turn off.
    try {
      await statusMutation.mutateAsync({ id, status: next });
      addToast(`Order advanced to ${next}`, 'success');
    } catch (err) {
      console.error(err);
      addToast(describeWriteError(
        err,
        'Failed to advance order status',
        'Could not confirm the change. Check the order status before trying again.',
      ), 'danger');
      refreshOrders();
    }
  };

  const exportHeaders = ['PO #', 'Supplier', 'Status', 'Total Amount', 'Order Date'];
  const toExportRows = () =>
    orders.map((o) => [
      orderNumber(o.id), o.supplierName, o.status,
      String(o.totalAmount), new Date(o.orderDate).toLocaleDateString(),
    ]);

  const handleExportCsv = () => {
    exportToCsv('purchase-orders.csv', exportHeaders, orders.map((o) => [
      orderNumber(o.id), o.supplierName, o.status,
      o.totalAmount, new Date(o.orderDate).toLocaleDateString(),
    ]));
  };

  const handleExportPdf = () => {
    exportTableToPdf('Purchase Orders', exportHeaders, toExportRows(), 'purchase-orders');
  };

  const pipelineCounts = orders.reduce<Record<string, number>>((acc, o) => {
    acc[o.status] = (acc[o.status] || 0) + 1;
    return acc;
  }, {});

  const fmtCurrency = (n: number) => formatCurrency(n, 2);

  return (
    <>
      <Header title="Purchase Orders" />
      <main className={styles.content}>
        {filter === 'All' && (
          <div className={dashStyles.pipeline} style={{ marginBottom: 16 }}>
            {(['Pending', 'Approved', 'Shipped', 'Delivered'] as PurchaseOrderStatus[]).map((status) => (
              <div key={status} className={`${dashStyles.pipelineStage} ${dashStyles[`stage${status}`]}`} onClick={() => setFilter(status)} style={{ cursor: 'pointer' }}>
                <div className={dashStyles.pipelineCount}>{list.data ? pipelineCounts[status] || 0 : '–'}</div>
                <div className={dashStyles.pipelineLabel}>{status}</div>
              </div>
            ))}
          </div>
        )}

        <div className={styles.toolbar}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flex: 1 }}>
            <div className={styles.filterRow} style={{ margin: 0 }}>
              {allStatuses.map((s) => (
                <button key={s} className={`${styles.filterBtn} ${filter === s ? styles.filterActive : ''}`} onClick={() => setFilter(s)}>
                  {s}
                </button>
              ))}
            </div>
            <div className={styles.searchWrap}>
              <Search size={14} className={styles.searchIcon} />
              <input
                className={styles.searchInput}
                placeholder="Search orders..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <ExportDropdown onExportCsv={handleExportCsv} onExportPdf={handleExportPdf} disabled={!list.data} />
            <Button variant="primary" size="md" onClick={() => setCreateModalOpen(true)}>
              <Plus size={14} /> Create PO
            </Button>
          </div>
        </div>

        <ListNotice name="purchase orders" query={list} queryKey={purchaseOrderKeys.list(queryStatus)} />

        <Card
          title="Purchase Orders"
          count={list.data && totalItems}
          actions={<span role="status" className={styles.refreshing}>{list.isRefetching && 'Refreshing. May be out of date.'}</span>}
          noPadding
        >
          <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.hideMobile}>PO #</th>
                <th>Supplier</th>
                <th className={`${styles.sortable} ${styles.hideMobile}`} onClick={() => toggleSort('orderDate')}>Date{getSortIndicator('orderDate')}</th>
                <th className={styles.sortable} onClick={() => toggleSort('status')}>Status{getSortIndicator('status')}</th>
                <th className={`${styles.sortable} ${styles.hideMobile}`} onClick={() => toggleSort('totalAmount')}>Total{getSortIndicator('totalAmount')}</th>
                <th></th>
              </tr>
            </thead>
            {list.isLoading ? (
              <SkeletonTable rows={5} cols={6} />
            ) : (
            <tbody>
              {paginatedItems.length === 0 && (
                <tr><td colSpan={6} className={styles.empty}>{emptyText}</td></tr>
              )}
              {paginatedItems.map((o) => (
                <tr key={o.id} onClick={() => setDetailOrderId(o.id)} style={{ cursor: 'pointer' }}>
                  <td className={`${styles.mono} ${styles.primary} ${styles.hideMobile}`}>{orderNumber(o.id)}</td>
                  <td className={styles.wrapMobile}>
                    <div className={`${styles.mono} ${styles.primary} ${styles.onlyMobile}`}>{orderNumber(o.id)}</div>
                    {o.supplierName}
                    <div className={`${styles.mono} ${styles.onlyMobile}`}>{fmtCurrency(o.totalAmount)}</div>
                  </td>
                  <td className={`${styles.mono} ${styles.hideMobile}`}>{new Date(o.orderDate).toLocaleDateString()}</td>
                  <td>
                    <StatusBadge variant={o.status.toLowerCase() as 'pending' | 'approved' | 'shipped' | 'delivered' | 'cancelled'}>
                      {o.status}
                    </StatusBadge>
                  </td>
                  <td className={`${styles.mono} ${styles.hideMobile}`}>{fmtCurrency(o.totalAmount)}</td>
                  {/* Here, not on the button: a press on the disabled button must not open the order either. */}
                  <td onClick={(e) => e.stopPropagation()}>
                    {statusFlow[o.status] && (
                      <Button size="sm" disabled={!mayAdvance} onClick={() => advanceStatus(o.id, o.status)}>
                        {stepName[o.status]} <ArrowRight size={12} />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            )}
          </table>
          </div>
          <Pagination
            page={page} totalPages={totalPages} pageSize={pageSize}
            totalItems={totalItems} startIndex={startIndex} endIndex={endIndex}
            onPageChange={setPage} onPageSizeChange={setPageSize}
          />
        </Card>
        <CreatePurchaseOrderModal
          open={createModalOpen}
          onClose={() => {
            setCreateModalOpen(false);
            if (linkedItemId) setLink({}, { replace: true });
          }}
          itemId={linkedItemId}
          quantity={Number(link.get('quantity')) || undefined}
          onSettled={refreshOrders}
          addToast={addToast}
        />

        <DetailDrawer
          open={detailOrderId !== null}
          onClose={() => setDetailOrderId(null)}
          title={detailOrderId ? orderNumber(detailOrderId) : 'Order Details'}
        >
          {detailOrderId && <PurchaseOrderDetail orderId={detailOrderId} />}
        </DetailDrawer>

        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
