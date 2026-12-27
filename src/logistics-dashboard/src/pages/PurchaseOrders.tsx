import { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import Header from '../components/layout/Header';
import Button from '../components/shared/Button';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import EmptySpot from '../components/shared/EmptySpot';
import SearchBox from '../components/shared/SearchBox';
import SortBy from '../components/shared/SortBy';
import Pagination from '../components/shared/Pagination';
import DetailDrawer from '../components/shared/DetailDrawer';
import ListNotice from '../components/shared/ListNotice';
import ExportDropdown from '../components/shared/ExportDropdown';
import CreatePurchaseOrderModal from '../components/purchase-orders/CreatePurchaseOrderModal';
import { NEXT_STATUS } from '../components/floor/orders';
import Rail from '../components/purchase-orders/Rail';
import PurchaseOrderDetail from '../components/purchase-orders/PurchaseOrderDetail';
import { listInDoubt, refreshOrders, usePurchaseOrdersList, useUpdatePurchaseOrderStatus, orderStatusWrite, purchaseOrderKeys } from '../hooks/queries/usePurchaseOrderQueries';
import { describeWriteError } from '../utils/writeError';
import { exportToCsv } from '../utils/exportCsv';
import { exportTableToPdf } from '../utils/exportPdf';
import { useToast } from '../hooks/useToastSimple';
import { useTableSort } from '../hooks/useTableSort';
import { usePagination } from '../hooks/usePagination';
import { orderNumber } from '../utils/orderNumber';
import type { PurchaseOrder, PurchaseOrderStatus } from '../types';
import styles from './CrudPage.module.css';

const allStatuses: (PurchaseOrderStatus | 'All')[] = ['All', 'Pending', 'Approved', 'Shipped', 'Delivered', 'Cancelled'];

const NO_ORDERS: PurchaseOrder[] = [];

type SortKey = 'orderDate' | 'status' | 'totalAmount';

const SORTS: { key: SortKey; label: string; up: string; down: string }[] = [
  { key: 'orderDate', label: 'Date', up: 'oldest first', down: 'newest first' },
  { key: 'totalAmount', label: 'Total', up: 'lowest first', down: 'highest first' },
  { key: 'status', label: 'Status', up: 'A to Z', down: 'Z to A' },
];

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
  // Which order is open is in the address, so it can be linked to and the back button closes it.
  const detailOrderId = Number(link.get('order')) || null;
  const closeDetail = () => setLink((now) => { now.delete('order'); return now; });
  const { toasts, addToast, dismiss } = useToast();
  const [moved, setMoved] = useState<number>();
  const queryClient = useQueryClient();

  const queryStatus = filter === 'All' ? undefined : filter;
  const list = usePurchaseOrdersList(queryStatus);
  const orders = list.data ?? NO_ORDERS;
  const current = list.isSuccess && list.fetchStatus === 'idle';
  const emptyText = !list.data ? 'Purchase orders not loaded'
    : current ? 'No purchase orders found' : 'No purchase orders in the last loaded list';
  const statusMutation = useUpdatePurchaseOrderStatus();
  // A repeated delivery could add its stock twice. So no status changes while one is saving, here or since an
  // earlier visit, or while the list may still show the status from before it. A check in the background is no reason.
  const mayAdvance = useIsMutating(orderStatusWrite) === 0 && list.isSuccess && (current || !listInDoubt(queryClient, list.dataUpdatedAt));

  const filtered = useMemo(() => {
    if (!search.trim()) return orders;
    const q = search.toLowerCase();
    return orders.filter((o) =>
      o.supplierName.toLowerCase().includes(q) ||
      orderNumber(o.id).toLowerCase().includes(q) ||
      o.status.toLowerCase().includes(q)
    );
  }, [orders, search]);

  const { sortedItems, sortState, setSort } = useTableSort<PurchaseOrder, SortKey>(filtered, accessor);
  const { paginatedItems, page, pageSize, totalPages, setPage, setPageSize, startIndex, endIndex, totalItems } = usePagination(sortedItems);


  const advanceStatus = async (id: number, currentStatus: PurchaseOrderStatus) => {
    const next = NEXT_STATUS[currentStatus];
    setMoved(undefined);
    if (!next || queryClient.isMutating(orderStatusWrite)) return; // Also covers a press before the buttons turn off.
    try {
      await statusMutation.mutateAsync({ id, status: next });
      setMoved(id);
      addToast(`Order advanced to ${next}`, 'success');
    } catch (err) {
      console.error(err);
      addToast(describeWriteError(
        err,
        'Failed to advance order status',
        'Could not confirm the change. Check the order status before trying again.',
      ), 'danger');
      refreshOrders(queryClient);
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

  const counts = orders.reduce<Partial<Record<PurchaseOrderStatus, number>>>((acc, o) => ({ ...acc, [o.status]: (acc[o.status] ?? 0) + 1 }), {});

  return (
    <>
      <Header title="Purchase Orders" />
      <main className={styles.content}>
        <div className={styles.toolbar}>
          <div className={styles.filterRow} role="group" aria-label="Status">
            {allStatuses.map((s) => (
              <button key={s} type="button" aria-pressed={filter === s} className={styles.filterBtn} onClick={() => setFilter(s)}>{s}</button>
            ))}
          </div>
          <SearchBox placeholder="Search orders..." value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <SortBy state={sortState} onChange={setSort} options={SORTS} />
          <div className={styles.toolbarEnd}>
            <ExportDropdown onExportCsv={handleExportCsv} onExportPdf={handleExportPdf} disabled={!list.data} />
            <Button variant="primary" size="md" onClick={() => setCreateModalOpen(true)}>
              <Plus size={16} aria-hidden="true" /> Create PO
            </Button>
          </div>
        </div>

        <ListNotice name="purchase orders" query={list} queryKey={purchaseOrderKeys.list(queryStatus)} />

        <p role="status" className={styles.refreshing}>{list.isRefetching && 'Refreshing. May be out of date.'}</p>
        {list.isLoading ? <SkeletonTable rows={5} cols={4} standalone /> : totalItems === 0 ? (
          <div className={styles.emptyPage}>
            <EmptySpot />
            <p>{emptyText}</p>
            {list.data && (filter !== 'All' || search ? <Button onClick={() => { setSearch(''); setFilter('All'); }}>Show all orders</Button> : <Button onClick={() => setCreateModalOpen(true)}>Write the first order</Button>)}
          </div>
        ) : (
          <>
            <Rail
              orders={paginatedItems}
              only={filter === 'All' ? undefined : filter}
              counts={search ? undefined : counts}
              mayAdvance={mayAdvance}
              moved={detailOrderId ? undefined : moved}
              onAdvance={(order) => void advanceStatus(order.id, order.status)}
              onOpen={(order) => setLink((now) => { now.set('order', String(order.id)); return now; })}
            />
            <Pagination
              page={page} totalPages={totalPages} pageSize={pageSize}
              totalItems={totalItems} startIndex={startIndex} endIndex={endIndex}
              onPageChange={setPage} onPageSizeChange={setPageSize}
            />
          </>
        )}
        <CreatePurchaseOrderModal
          open={createModalOpen}
          onClose={() => {
            setCreateModalOpen(false);
            if (linkedItemId) setLink({}, { replace: true });
          }}
          itemId={linkedItemId}
          quantity={Number(link.get('quantity')) || undefined}
          addToast={addToast}
        />

        <DetailDrawer
          open={detailOrderId !== null}
          onClose={closeDetail}
          title={detailOrderId ? orderNumber(detailOrderId) : 'Order Details'}
        >
          {detailOrderId && <PurchaseOrderDetail orderId={detailOrderId} mayAdvance={mayAdvance} onAdvance={(order) => void advanceStatus(order.id, order.status)} />}
        </DetailDrawer>

        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
