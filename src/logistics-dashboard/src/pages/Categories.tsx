import { useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Plus, Trash2, Edit3, Download, Search } from 'lucide-react';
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
import { useCategoriesList, useCreateCategory, useUpdateCategory, categoryKeys } from '../hooks/queries/useCategoryQueries';
import { deleteCategory } from '../api/categories';
import { exportToCsv } from '../utils/exportCsv';
import { describeWriteError } from '../utils/writeError';
import { useToast } from '../hooks/useToastSimple';
import { useBulkSelect } from '../hooks/useBulkSelect';
import { useBulkDelete } from '../hooks/useBulkDelete';
import { useTableSort } from '../hooks/useTableSort';
import { usePagination } from '../hooks/usePagination';
import type { Category } from '../types';
import styles from './CrudPage.module.css';

type SortKey = 'name' | 'itemCount';

const UNCONFIRMED = 'Could not confirm whether the category was saved. It may have been, so check the category list.';

const accessor = (item: Category, key: SortKey) => {
  switch (key) {
    case 'name': return item.name;
    case 'itemCount': return item.itemCount ?? 0;
  }
};

export default function Categories() {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [search, setSearch] = useState('');
  const { toasts, addToast, dismiss } = useToast();

  const queryClient = useQueryClient();
  const list = useCategoriesList();
  const { data: items = [], isLoading: loading } = list;
  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();

  const filtered = useMemo(() => {
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter((i) =>
      i.name.toLowerCase().includes(q) ||
      (i.description && i.description.toLowerCase().includes(q))
    );
  }, [items, search]);

  const { sortedItems, toggleSort, getSortIndicator } = useTableSort<Category, SortKey>(filtered, accessor);
  const { paginatedItems, page, pageSize, totalPages, setPage, setPageSize, startIndex, endIndex, totalItems } = usePagination(sortedItems);

  // Bulk select
  const bulk = useBulkSelect();
  const bulkDelete = useBulkDelete(bulk, {
    noun: 'category(ies)',
    listKey: categoryKeys.list(),
    remove: deleteCategory,
    refresh: (queryClient) => queryClient.invalidateQueries({ queryKey: categoryKeys.all }),
    addToast,
    shownIds: paginatedItems.map((i) => i.id),
  });

  const openCreate = () => { setEditing(null); setSaveError(''); setForm({ name: '', description: '' }); setModalOpen(true); };
  const openEdit = (item: Category) => { setEditing(item); setSaveError(''); setForm({ name: item.name, description: item.description }); setModalOpen(true); };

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
        await updateMutation.mutateAsync({ id: editing.id, category: form });
        addToast('Category updated successfully', 'success');
      } else {
        await createMutation.mutateAsync(form);
        addToast('Category created successfully', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      const advice = isAxiosError(err) && err.response?.status === 401
        ? 'Your sign-in had expired. Try again.' // It is renewed by now, or will be with the next request.
        : 'Check the category details, then try again.';
      const message = describeWriteError(err, `Not saved. ${advice}`, UNCONFIRMED);
      showSaveError(message);
      if (message === UNCONFIRMED) void queryClient.invalidateQueries({ queryKey: categoryKeys.all }); // It may have been saved.
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const headers = ['Name', 'Description', 'Item Count'];
    const rows = items.map((item) => [item.name, item.description || '', item.itemCount ?? 0]);
    exportToCsv('categories.csv', headers, rows);
  };

  return (
    <>
      <Header title="Categories" />
      <main className={styles.content}>
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} />
            <input
              className={styles.searchInput}
              placeholder="Search categories..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" size="sm" onClick={handleExport}>
              <Download size={14} /> Export
            </Button>
            <Button variant="primary" size="md" onClick={openCreate} disabled={saving}><Plus size={14} /> Add Category</Button>
          </div>
        </div>

        <BulkActionBar {...bulkDelete.bar} />
        {bulkDelete.problem && (
          <div className={styles.notice}>
            <p role="alert">{bulkDelete.problem}</p>
            <Button onClick={bulkDelete.dismissProblem}>Dismiss</Button>
          </div>
        )}

        {saving && !modalOpen && <div className={styles.refreshing} role="status">Saving the category...</div>}
        <ListNotice name="categories" query={list} queryKey={categoryKeys.list()} />

        <Card title="All Categories" count={totalItems} noPadding>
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
                <th className={styles.hideMobile}>Description</th>
                <th className={styles.sortable} onClick={() => toggleSort('itemCount')}>Items{getSortIndicator('itemCount')}</th>
                <th></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonTable rows={5} cols={5} />
            ) : (
            <tbody>
              {paginatedItems.length === 0 && (
                <tr><td colSpan={5} className={styles.empty}>No categories found</td></tr>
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
                  <td className={styles.primary}>{item.name}</td>
                  <td className={styles.hideMobile}>{item.description || '-'}</td>
                  <td className={styles.mono}>{item.itemCount ?? '-'}</td>
                  <td>
                    <div className={styles.actions}>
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

        <Modal title={editing ? 'Edit Category' : 'Add Category'} open={modalOpen} onClose={() => setModalOpen(false)}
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
            <FormField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Category name" />
            <FormField label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional description" />
          </fieldset>
        </Modal>
        <ConfirmDialog
          title="Delete Category"
          variant="danger"
          {...bulkDelete.rowDialog}
        />
        <ConfirmDialog
          title="Delete Selected Categories"
          variant="danger"
          {...bulkDelete.dialog}
        />
        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
