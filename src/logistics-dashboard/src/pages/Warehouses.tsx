import { useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Plus, Trash2, Edit3, Download } from 'lucide-react';
import Header from '../components/layout/Header';
import Button from '../components/shared/Button';
import Modal from '../components/shared/Modal';
import FormField from '../components/shared/FormField';
import NumberField from '../components/shared/NumberField';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import EmptySpot from '../components/shared/EmptySpot';
import SearchBox from '../components/shared/SearchBox';
import SortBy from '../components/shared/SortBy';
import BuildingFloor from '../components/warehouses/BuildingFloor';
import Pagination from '../components/shared/Pagination';
import BulkActionBar from '../components/shared/BulkActionBar';
import ConfirmDialog from '../components/shared/ConfirmDialog';
import ListNotice from '../components/shared/ListNotice';
import { useWarehousesList, useCreateWarehouse, useUpdateWarehouse, warehouseKeys } from '../hooks/queries/useWarehouseQueries';
import { useAllInventoryItems } from '../hooks/queries/useInventoryQueries';
import { fullness, unitsByWarehouse } from '../utils/fullness';
import { deleteWarehouse } from '../api/warehouses';
import { exportToCsv } from '../utils/exportCsv';
import { wholeProblem } from '../utils/numbers';
import { describeWriteError } from '../utils/writeError';
import { useToast } from '../hooks/useToastSimple';
import { useBulkSelect } from '../hooks/useBulkSelect';
import { useBulkDelete } from '../hooks/useBulkDelete';
import { useTableSort } from '../hooks/useTableSort';
import { usePagination } from '../hooks/usePagination';
import type { Warehouse } from '../types';
import styles from './CrudPage.module.css';
import bay from './Warehouses.module.css';

type SortKey = 'name' | 'address' | 'capacity';

const UNCONFIRMED = 'Could not confirm whether the warehouse was saved. It may have been, so check the warehouse list.';

const SORTS: { key: SortKey; label: string; up: string; down: string }[] = [
  { key: 'name', label: 'Name', up: 'A to Z', down: 'Z to A' },
  { key: 'address', label: 'Address', up: 'A to Z', down: 'Z to A' },
  { key: 'capacity', label: 'Capacity', up: 'smallest first', down: 'largest first' },
];

const accessor = (item: Warehouse, key: SortKey) => {
  switch (key) {
    case 'name': return item.name;
    case 'address': return item.address || '';
    case 'capacity': return item.capacity;
  }
};

export default function Warehouses() {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [form, setForm] = useState({ name: '', address: '', capacity: 100 });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [search, setSearch] = useState('');
  const { toasts, addToast, dismiss } = useToast();

  const queryClient = useQueryClient();
  const list = useWarehousesList();
  const { data: items = [], isLoading: loading } = list;
  const createMutation = useCreateWarehouse();
  const updateMutation = useUpdateWarehouse();

  const filtered = useMemo(() => {
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter((i) =>
      i.name.toLowerCase().includes(q) ||
      (i.address && i.address.toLowerCase().includes(q))
    );
  }, [items, search]);

  const { sortedItems, sortState, setSort } = useTableSort<Warehouse, SortKey>(filtered, accessor);
  const { paginatedItems, page, pageSize, totalPages, setPage, setPageSize, startIndex, endIndex, totalItems } = usePagination(sortedItems);

  // The floor below reads the same stock.
  const { data: stock } = useAllInventoryItems();
  const held = useMemo(() => unitsByWarehouse(stock?.rows ?? []), [stock]);

  // Whose floor is open. A link here can name it.
  const [link] = useSearchParams();
  const [picked, setPicked] = useState<number>();
  const shown = items.find((w) => w.id === (picked ?? Number(link.get('show')))) ?? sortedItems[0];

  // Bulk select
  const bulk = useBulkSelect();
  const bulkDelete = useBulkDelete(bulk, {
    noun: 'warehouse(s)',
    listKey: warehouseKeys.list(),
    remove: deleteWarehouse,
    refresh: (queryClient) => queryClient.invalidateQueries({ queryKey: warehouseKeys.all }),
    addToast,
    shownIds: paginatedItems.map((i) => i.id),
  });

  const openCreate = () => { setEditing(null); setSaveError(''); setForm({ name: '', address: '', capacity: 100 }); setModalOpen(true); };
  const openEdit = (item: Warehouse) => { setEditing(item); setSaveError(''); setForm({ name: item.name, address: item.address, capacity: item.capacity }); setModalOpen(true); };

  // The toast sits behind the open dialog, so show the error above its buttons as well.
  const showSaveError = (message: string) => {
    setSaveError(message);
    addToast(message, 'danger');
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      showSaveError('Please fill in all required fields');
      return;
    }
    if (wholeProblem(form.capacity, 1)) {
      showSaveError('Not saved. Check the capacity.');
      return;
    }
    setSaveError('');
    setSaving(true);
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, warehouse: form });
        addToast('Warehouse updated successfully', 'success');
      } else {
        await createMutation.mutateAsync(form);
        addToast('Warehouse created successfully', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      const advice = isAxiosError(err) && err.response?.status === 401
        ? 'Your sign-in had expired. Try again.' // It is renewed by now, or will be with the next request.
        : 'Check the warehouse details, then try again.';
      const message = describeWriteError(err, `Not saved. ${advice}`, UNCONFIRMED);
      showSaveError(message);
      if (message === UNCONFIRMED) void queryClient.invalidateQueries({ queryKey: warehouseKeys.all }); // It may have been saved.
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const headers = ['Name', 'Address', 'Capacity', 'Item Count', 'Utilization %', 'Active'];
    const rows = items.map((item) => [
      item.name, item.address || '', item.capacity, item.itemCount,
      item.utilizationPercentage, item.isActive ? 'Yes' : 'No',
    ]);
    exportToCsv('warehouses.csv', headers, rows);
  };

  return (
    <>
      <Header title="Warehouses" />
      <main className={styles.content}>
        <div className={styles.toolbar}>
          <SearchBox placeholder="Search warehouses..." value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <SortBy state={sortState} onChange={setSort} options={SORTS} first="Sort: as added" />
          {paginatedItems.length > 0 && (
            <label className={bay.all}>
              <input type="checkbox" className={styles.checkbox} checked={bulk.isAllSelected(paginatedItems.map((i) => i.id))} onChange={() => bulk.toggleSelectAll(paginatedItems.map((i) => i.id))} />
              All on this page
            </label>
          )}
          <div className={styles.toolbarEnd}>
            <Button size="md" onClick={handleExport}><Download size={16} aria-hidden="true" /> Export</Button>
            <Button variant="primary" size="md" onClick={openCreate} disabled={saving}><Plus size={16} aria-hidden="true" /> Add Warehouse</Button>
          </div>
        </div>

        <BulkActionBar {...bulkDelete.bar} />
        {bulkDelete.problem && (
          <div className={styles.notice}>
            <p role="alert">{bulkDelete.problem}</p>
            <Button onClick={bulkDelete.dismissProblem}>Dismiss</Button>
          </div>
        )}

        {saving && !modalOpen && <div className={styles.refreshing} role="status">Saving the warehouse...</div>}
        <ListNotice name="warehouses" query={list} queryKey={warehouseKeys.list()} />

        {loading ? <SkeletonTable rows={2} cols={4} standalone /> : paginatedItems.length === 0 ? (
          <div className={styles.emptyPage}>
            <EmptySpot />
            <p>{list.data ? 'No warehouses found' : 'Warehouses not loaded'}</p>
            {list.data && (search ? <Button onClick={() => setSearch('')}>Show all warehouses</Button> : <Button onClick={openCreate}>Add the first warehouse</Button>)}
          </div>
        ) : (
          <table className={bay.doors} role="table" aria-label="Warehouses">
            <tbody role="rowgroup">
              {paginatedItems.map((item) => {
                const full = fullness(item, stock && (held.get(item.name) ?? 0));
                return (
                  <tr key={item.id} role="row" data-bay={item.id} className={item.id === shown?.id ? bay.open : ''} onClick={() => setPicked(item.id)}>
                    <td role="cell" className={bay.sign} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className={styles.checkbox} aria-label={`Select ${item.name}`} checked={bulk.isSelected(item.id)} onChange={() => bulk.toggleSelect(item.id)} />
                      <label>
                        <input type="radio" name="building" checked={item.id === shown?.id} onChange={() => setPicked(item.id)} />
                        <span>{item.name}</span>
                      </label>
                      <button type="button" className={styles.actionBtn} aria-label={`Edit ${item.name}`} disabled={saving} onClick={() => openEdit(item)}><Edit3 size={16} /></button>
                      <button type="button" className={styles.actionBtn} aria-label={`Delete ${item.name}`} disabled={bulkDelete.running} onClick={() => bulkDelete.askRow({ id: item.id, name: item.name })}><Trash2 size={16} /></button>
                    </td>
                    <td role="cell" className={bay.gate}>
                      <span aria-hidden="true"><i className={bay.fill} style={{ width: `${Math.min(full.percent, 100)}%` }} /></span>
                      <b>{full.label}</b>
                    </td>
                    <td role="cell" className={bay.note}>{item.itemCount ?? 0} {item.itemCount === 1 ? 'item' : 'items'}{full.over ? `, ${full.numbers}` : `, room for ${item.capacity.toLocaleString()} units`}. {item.isActive ? 'Active' : 'Inactive'}.</td>
                    <td role="cell" className={bay.note}>{item.address || 'No address'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {totalPages > 1 && (
          <Pagination
            page={page} totalPages={totalPages} pageSize={pageSize}
            totalItems={totalItems} startIndex={startIndex} endIndex={endIndex}
            onPageChange={setPage} onPageSizeChange={setPageSize}
          />
        )}

        {shown && <BuildingFloor key={shown.id} warehouse={shown} warehouses={items} />}

        <Modal title={editing ? 'Edit Warehouse' : 'Add Warehouse'} open={modalOpen} onClose={() => setModalOpen(false)}
          footer={
            <>
              {saveError && <div role="alert" className={styles.formError}>{saveError}</div>}
              <Button onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button variant="primary" size="md" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Update' : 'Create'}
              </Button>
            </>
          }>
          <fieldset className={styles.formFields} disabled={saving}>
            <FormField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Warehouse name" />
            <FormField label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address" />
            <NumberField label="Capacity" least={1} value={form.capacity} onChange={(capacity) => setForm({ ...form, capacity })} />
          </fieldset>
        </Modal>
        <ConfirmDialog
          title="Delete Warehouse"
          variant="danger"
          {...bulkDelete.rowDialog}
        />
        <ConfirmDialog
          title="Delete Selected Warehouses"
          variant="danger"
          {...bulkDelete.dialog}
        />
        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
