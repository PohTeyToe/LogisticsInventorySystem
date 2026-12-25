import { useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Plus, Trash2, Edit3, Download, Search, BarChart3 } from 'lucide-react';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import Modal from '../components/shared/Modal';
import FormField from '../components/shared/FormField';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import Pagination from '../components/shared/Pagination';
import BulkActionBar from '../components/shared/BulkActionBar';
import ConfirmDialog from '../components/shared/ConfirmDialog';
import ListNotice from '../components/shared/ListNotice';
import { useSuppliersList, useCreateSupplier, useUpdateSupplier, refreshSuppliers, supplierKeys } from '../hooks/queries/useSupplierQueries';
import { deleteSupplier, getSupplierPerformance } from '../api/suppliers';
import { exportToCsv } from '../utils/exportCsv';
import { describeWriteError } from '../utils/writeError';
import { useToast } from '../hooks/useToastSimple';
import { useBulkSelect } from '../hooks/useBulkSelect';
import { useBulkDelete } from '../hooks/useBulkDelete';
import { useTableSort } from '../hooks/useTableSort';
import { usePagination } from '../hooks/usePagination';
import type { Supplier, SupplierPerformance } from '../types';
import { formatCurrency } from '../hooks/useSettings';
import styles from './CrudPage.module.css';

type SortKey = 'name' | 'contactEmail' | 'phone';

const UNCONFIRMED = 'Could not confirm whether the supplier was saved. It may have been, so check the supplier list.';

const accessor = (item: Supplier, key: SortKey) => {
  switch (key) {
    case 'name': return item.name;
    case 'contactEmail': return item.contactEmail || '';
    case 'phone': return item.phone || '';
  }
};

export default function Suppliers() {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState({ name: '', contactEmail: '', phone: '', address: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [search, setSearch] = useState('');
  const { toasts, addToast, dismiss } = useToast();

  const [perfSupplier, setPerfSupplier] = useState<Supplier | null>(null);
  const [perfData, setPerfData] = useState<SupplierPerformance | null>(null);
  const [perfLoading, setPerfLoading] = useState(false);

  const queryClient = useQueryClient();
  const list = useSuppliersList();
  const { data: items = [], isLoading: loading } = list;
  const createMutation = useCreateSupplier();
  const updateMutation = useUpdateSupplier();

  const openPerformance = async (supplier: Supplier) => {
    setPerfSupplier(supplier);
    setPerfData(null);
    setPerfLoading(true);
    try {
      const data = await getSupplierPerformance(supplier.id);
      setPerfData(data);
    } catch (err) {
      console.error(err);
      addToast('Failed to load supplier performance', 'danger');
      setPerfSupplier(null);
    } finally {
      setPerfLoading(false);
    }
  };

  const filtered = useMemo(() => {
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter((i) =>
      i.name.toLowerCase().includes(q) ||
      (i.contactEmail && i.contactEmail.toLowerCase().includes(q)) ||
      (i.phone && i.phone.toLowerCase().includes(q)) ||
      (i.address && i.address.toLowerCase().includes(q))
    );
  }, [items, search]);

  const { sortedItems, toggleSort, getSortIndicator } = useTableSort<Supplier, SortKey>(filtered, accessor);
  const { paginatedItems, page, pageSize, totalPages, setPage, setPageSize, startIndex, endIndex, totalItems } = usePagination(sortedItems);

  // Bulk select
  const bulk = useBulkSelect();
  const bulkDelete = useBulkDelete(bulk, {
    noun: 'supplier(s)',
    listKey: supplierKeys.list(),
    remove: deleteSupplier,
    refresh: (queryClient) => queryClient.invalidateQueries({ queryKey: supplierKeys.all }),
    addToast,
    shownIds: paginatedItems.map((i) => i.id),
  });

  const openCreate = () => { setEditing(null); setSaveError(''); setForm({ name: '', contactEmail: '', phone: '', address: '' }); setModalOpen(true); };
  const openEdit = (item: Supplier) => { setEditing(item); setSaveError(''); setForm({ name: item.name, contactEmail: item.contactEmail, phone: item.phone, address: item.address }); setModalOpen(true); };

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
    setSaveError('');
    setSaving(true);
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, supplier: form });
        addToast('Supplier updated successfully', 'success');
      } else {
        await createMutation.mutateAsync(form);
        addToast('Supplier created successfully', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      // Not logged: the error holds the request, with its sign-in token.
      const advice = isAxiosError(err) && err.response?.status === 401
        ? 'Your sign-in had expired. Try again.' // It is renewed by now, or will be with the next request.
        : 'Check the supplier details, then try again.';
      const message = describeWriteError(err, `Not saved. ${advice}`, UNCONFIRMED);
      showSaveError(message);
      if (message === UNCONFIRMED) refreshSuppliers(queryClient); // It may have been saved.
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const headers = ['Name', 'Email', 'Phone', 'Address', 'Active Orders'];
    const rows = items.map((item) => [
      item.name, item.contactEmail || '', item.phone || '',
      item.address || '', item.activeOrderCount,
    ]);
    exportToCsv('suppliers.csv', headers, rows);
  };

  return (
    <>
      <Header title="Suppliers" />
      <main className={styles.content}>
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} />
            <input
              className={styles.searchInput}
              placeholder="Search suppliers..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm" onClick={handleExport}>
              <Download size={14} /> Export
            </Button>
            <Button variant="primary" size="md" onClick={openCreate} disabled={saving}><Plus size={14} /> Add Supplier</Button>
          </div>
        </div>

        <BulkActionBar {...bulkDelete.bar} />
        {bulkDelete.problem && (
          <div className={styles.notice}>
            <p role="alert">{bulkDelete.problem}</p>
            <Button onClick={bulkDelete.dismissProblem}>Dismiss</Button>
          </div>
        )}

        {saving && !modalOpen && <div className={styles.refreshing} role="status">Saving the supplier...</div>}
        <ListNotice name="suppliers" query={list} queryKey={supplierKeys.list()} />

        <Card title="All Suppliers" count={totalItems} noPadding>
          <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.checkboxCell}>
                  <input
                    type="checkbox"
                    className={styles.checkbox}
                    aria-label="All rows on this page"
                    checked={bulk.isAllSelected(paginatedItems.map((i) => i.id))}
                    onChange={() => bulk.toggleSelectAll(paginatedItems.map((i) => i.id))}
                  />
                </th>
                <th className={styles.sortable} onClick={() => toggleSort('name')}>Name{getSortIndicator('name')}</th>
                <th className={`${styles.sortable} ${styles.hideMobile}`} onClick={() => toggleSort('contactEmail')}>Email{getSortIndicator('contactEmail')}</th>
                <th className={`${styles.sortable} ${styles.hideMobile}`} onClick={() => toggleSort('phone')}>Phone{getSortIndicator('phone')}</th>
                <th className={styles.hideMobile}>Address</th>
                <th></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonTable rows={5} cols={6} />
            ) : (
            <tbody>
              {paginatedItems.length === 0 && (
                <tr><td colSpan={6} className={styles.empty}>No suppliers found</td></tr>
              )}
              {paginatedItems.map((item) => (
                <tr key={item.id} className={bulk.isSelected(item.id) ? styles.rowSelected : ''}>
                  <td className={styles.checkboxCell}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={bulk.isSelected(item.id)}
                      onChange={() => bulk.toggleSelect(item.id)}
                    />
                  </td>
                  <td className={`${styles.primary} ${styles.wrapMobile}`}>
                    {item.name}
                    <div className={`${styles.subMobile} ${styles.onlyMobile}`}>{item.contactEmail}</div>
                  </td>
                  <td className={styles.hideMobile}>{item.contactEmail || '-'}</td>
                  <td className={`${styles.mono} ${styles.hideMobile}`}>{item.phone || '-'}</td>
                  <td className={styles.hideMobile}>{item.address || '-'}</td>
                  <td>
                    <div className={styles.actions}>
                      <button className={styles.actionBtn} title="Performance" onClick={() => openPerformance(item)}><BarChart3 size={14} /></button>
                      <button className={styles.actionBtn} aria-label={`Edit ${item.name}`} disabled={saving} onClick={() => openEdit(item)}><Edit3 size={14} /></button>
                      <button className={styles.actionBtn} aria-label={`Delete ${item.name}`} disabled={bulkDelete.running} onClick={() => bulkDelete.askRow({ id: item.id, name: item.name })}><Trash2 size={14} /></button>
                    </div>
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

        <Modal title={editing ? 'Edit Supplier' : 'Add Supplier'} open={modalOpen} onClose={() => setModalOpen(false)}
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
            <FormField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Supplier name" />
            <FormField label="Email" type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} placeholder="contact@example.com" />
            <FormField label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(555) 123-4567" />
            <FormField label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address" />
          </fieldset>
        </Modal>
        <ConfirmDialog
          title="Delete Supplier"
          variant="danger"
          {...bulkDelete.rowDialog}
        />
        <ConfirmDialog
          title="Delete Selected Suppliers"
          variant="danger"
          {...bulkDelete.dialog}
        />
        <Modal
          title={`Performance — ${perfSupplier?.name ?? ''}`}
          open={!!perfSupplier}
          onClose={() => setPerfSupplier(null)}
        >
          {perfLoading ? (
            <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: 13 }}>Loading metrics...</div>
          ) : perfData ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div style={{ background: 'var(--bg-elevated)', borderRadius: 'var(--radius-md)', padding: 16, textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-data)', fontSize: 24, fontWeight: 700, color: 'var(--text-primary)' }}>{perfData.totalOrders}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>Total Orders</div>
              </div>
              <div style={{ background: 'var(--bg-elevated)', borderRadius: 'var(--radius-md)', padding: 16, textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-data)', fontSize: 24, fontWeight: 700, color: 'var(--status-success)' }}>{perfData.completedOrders}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>Completed</div>
              </div>
              <div style={{ background: 'var(--bg-elevated)', borderRadius: 'var(--radius-md)', padding: 16, textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-data)', fontSize: 24, fontWeight: 700, color: perfData.onTimeDeliveryRate === null ? 'var(--text-muted)' : perfData.onTimeDeliveryRate >= 80 ? 'var(--status-success)' : perfData.onTimeDeliveryRate >= 50 ? 'var(--amber)' : 'var(--status-danger)' }}>
                  {perfData.onTimeDeliveryRate === null ? '—' : `${perfData.onTimeDeliveryRate}%`}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>On-Time Rate</div>
              </div>
              <div style={{ background: 'var(--bg-elevated)', borderRadius: 'var(--radius-md)', padding: 16, textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-data)', fontSize: 24, fontWeight: 700, color: 'var(--text-primary)' }}>{perfData.averageLeadTimeDays === null ? '—' : `${perfData.averageLeadTimeDays} days`}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>Avg Lead Time</div>
              </div>
              <div style={{ gridColumn: '1 / -1', background: 'var(--bg-elevated)', borderRadius: 'var(--radius-md)', padding: 16, textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-data)', fontSize: 24, fontWeight: 700, color: 'var(--accent-teal)' }}>
                  {formatCurrency(perfData.totalSpend, 2)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>Total Spend</div>
              </div>
            </div>
          ) : null}
        </Modal>
        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
