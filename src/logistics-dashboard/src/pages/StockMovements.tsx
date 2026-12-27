import { useState, useMemo } from 'react';
import { Plus } from 'lucide-react';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import Roll from '../components/dashboard/Roll';
import SearchBox from '../components/shared/SearchBox';
import SortBy from '../components/shared/SortBy';
import Pagination from '../components/shared/Pagination';
import ListNotice from '../components/shared/ListNotice';
import ExportDropdown from '../components/shared/ExportDropdown';
import CreateMovementModal from '../components/stock-movements/CreateMovementModal';
import { checkedList } from '../hooks/queries/stockWrites';
import { useStockMovementsList, stockMovementKeys } from '../hooks/queries/useStockMovementQueries';
import { exportToCsv } from '../utils/exportCsv';
import { exportTableToPdf } from '../utils/exportPdf';
import { useToast } from '../hooks/useToastSimple';
import { useTableSort } from '../hooks/useTableSort';
import { usePagination } from '../hooks/usePagination';
import type { StockMovement, StockMovementType } from '../types';
import styles from './CrudPage.module.css';

const allTypes: (StockMovementType | 'All')[] = ['All', 'IN', 'OUT', 'ADJUSTMENT'];

const NO_MOVEMENTS: StockMovement[] = [];

type SortKey = 'timestamp' | 'type' | 'quantity';

const SORTS: { key: SortKey; label: string; up: string; down: string }[] = [
  { key: 'timestamp', label: 'Time', up: 'oldest first', down: 'newest first' },
  { key: 'quantity', label: 'Quantity', up: 'lowest first', down: 'highest first' },
  { key: 'type', label: 'Type', up: 'A to Z', down: 'Z to A' },
];

const accessor = (item: StockMovement, key: SortKey) => {
  switch (key) {
    case 'timestamp': return item.timestamp;
    case 'type': return item.type;
    case 'quantity': return item.quantity;
  }
};

export default function StockMovements() {
  const [filter, setFilter] = useState<StockMovementType | 'All'>('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const { toasts, addToast, dismiss } = useToast();

  const queryParams = filter === 'All' ? undefined : { type: filter };
  const list = useStockMovementsList(queryParams, checkedList);
  const movements = list.data ?? NO_MOVEMENTS;
  const current = list.isSuccess && list.fetchStatus === 'idle';
  const emptyText = !list.data ? 'Stock movements not loaded'
    : current ? 'No stock movements found' : 'No stock movements in the last loaded list';

  const filtered = useMemo(() => {
    if (!search.trim()) return movements;
    const q = search.toLowerCase();
    return movements.filter((m) =>
      m.itemName.toLowerCase().includes(q) ||
      m.itemSku.toLowerCase().includes(q) ||
      m.type.toLowerCase().includes(q) ||
      (m.reason && m.reason.toLowerCase().includes(q))
    );
  }, [movements, search]);

  const { sortedItems, sortState, setSort } = useTableSort<StockMovement, SortKey>(filtered, accessor);
  const { paginatedItems, page, pageSize, totalPages, setPage, setPageSize, startIndex, endIndex, totalItems } = usePagination(sortedItems);

  const exportHeaders = ['Timestamp', 'Item', 'SKU', 'Type', 'Quantity', 'Reason'];
  const toExportRows = () =>
    movements.map((m) => [
      new Date(m.timestamp).toLocaleString(), m.itemName, m.itemSku,
      m.type, String(m.quantity), m.reason || '',
    ]);

  const handleExportCsv = () => {
    exportToCsv('stock-movements.csv', exportHeaders, movements.map((m) => [
      new Date(m.timestamp).toLocaleString(), m.itemName, m.itemSku,
      m.type, m.quantity, m.reason || '',
    ]));
  };

  const handleExportPdf = () => {
    exportTableToPdf('Stock Movements', exportHeaders, toExportRows(), 'stock-movements');
  };

  return (
    <>
      <Header title="Stock Movements" />
      <main className={styles.content}>
        <div className={styles.toolbar}>
          <div className={styles.filterRow} role="group" aria-label="Type">
            {allTypes.map((t) => (
              <button key={t} type="button" aria-pressed={filter === t} className={styles.filterBtn} onClick={() => { setFilter(t); setPage(1); }}>{t}</button>
            ))}
          </div>
          <SearchBox placeholder="Search movements..." value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <SortBy state={sortState} onChange={setSort} options={SORTS} />
          <div className={styles.toolbarEnd}>
            <ExportDropdown onExportCsv={handleExportCsv} onExportPdf={handleExportPdf} disabled={!list.data} />
            <Button variant="primary" size="md" onClick={() => setModalOpen(true)}>
              <Plus size={16} aria-hidden="true" /> Record Movement
            </Button>
          </div>
        </div>

        <ListNotice name="stock movements" query={list} queryKey={stockMovementKeys.list(queryParams)} />

        <Card
          title="Movement History"
          count={list.data && totalItems}
          actions={<span role="status" className={styles.refreshing}>{list.isRefetching && 'Refreshing. May be out of date.'}</span>}
          noPadding
        >
          {list.isLoading ? <SkeletonTable rows={8} cols={3} standalone /> : <Roll movements={paginatedItems} asGiven exact empty={emptyText} />}
        </Card>
        <Pagination
          page={page} totalPages={totalPages} pageSize={pageSize}
          totalItems={totalItems} startIndex={startIndex} endIndex={endIndex}
          onPageChange={setPage} onPageSizeChange={setPageSize}
        />
        <CreateMovementModal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          onCreated={() => addToast('Stock movement recorded', 'success')}
        />
        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
