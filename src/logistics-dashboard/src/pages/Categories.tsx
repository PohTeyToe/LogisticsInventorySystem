import { useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Plus, Trash2, Edit3, Download } from 'lucide-react';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import Modal from '../components/shared/Modal';
import FormField from '../components/shared/FormField';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import Piece from '../components/floor/Piece';
import SearchBox from '../components/shared/SearchBox';
import SortHead from '../components/shared/SortHead';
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
import { useAllInventoryItems } from '../hooks/queries/useInventoryQueries';
import type { Category, InventoryItem } from '../types';
import styles from './CrudPage.module.css';
import shelf from './Categories.module.css';

type SortKey = 'name' | 'itemCount';

const UNCONFIRMED = 'Could not confirm whether the category was saved. It may have been, so check the category list.';

const accessor = (item: Category, key: SortKey) => {
  switch (key) {
    case 'name': return item.name;
    case 'itemCount': return item.itemCount ?? 0;
  }
};

const MOST_ON_SHELF = 9;

/** One piece of every product in a category, side by side. */
function Shelf({ products }: { products: InventoryItem[] }) {
  if (products.length === 0) return null;
  return (
    <div className={shelf.shelf} title={products.map((p) => p.name).join(', ')}>
      {products.slice(0, MOST_ON_SHELF).map((p) => <Piece key={p.id} sku={p.sku} width={46} />)}
      {products.length > MOST_ON_SHELF && <b>+{products.length - MOST_ON_SHELF}</b>}
    </div>
  );
}

export default function Categories() {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [search, setSearch] = useState('');
  const { toasts, addToast, dismiss } = useToast();

  const queryClient = useQueryClient();
  const { data: stock } = useAllInventoryItems();
  const products = useMemo(() => {
    const byCategory = new Map<string, InventoryItem[]>();
    for (const i of stock?.rows ?? []) byCategory.set(i.categoryName, [...(byCategory.get(i.categoryName) ?? []), i]);
    return byCategory;
  }, [stock]);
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

  const { sortedItems, sortState, toggleSort } = useTableSort<Category, SortKey>(filtered, accessor);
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
          <SearchBox placeholder="Search categories..." value={search} onChange={(value) => { setSearch(value); setPage(1); }} />
          <div className={styles.toolbarEnd}>
            <Button size="md" onClick={handleExport}><Download size={16} aria-hidden="true" /> Export</Button>
            <Button variant="primary" size="md" onClick={openCreate} disabled={saving}><Plus size={16} aria-hidden="true" /> Add Category</Button>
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
                <SortHead by="name" state={sortState} onToggle={toggleSort}>Name</SortHead>
                <th className={styles.hideMobile}>On its shelf</th>
                <SortHead by="itemCount" state={sortState} onToggle={toggleSort}>Items</SortHead>
                <th></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonTable rows={5} cols={5} />
            ) : (
            <tbody>
              {paginatedItems.length === 0 && (
                <tr><td colSpan={5} className={styles.empty}>{list.data ? 'No categories found' : 'Categories not loaded'}</td></tr>
              )}
              {paginatedItems.map((item) => (
                <tr key={item.id} className={bulk.isSelected(item.id) ? styles.rowSelected : ''}>
                  <td className={styles.checkboxCell}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      aria-label={`Select ${item.name}`}
                      checked={bulk.isSelected(item.id)}
                      onChange={() => bulk.toggleSelect(item.id)}
                    />
                  </td>
                  <td>
                    <span className={styles.primary}>{item.name}</span>
                    <p>{item.description || 'No description'}</p>
                    <div className={styles.onlyMobile}><Shelf products={products.get(item.name) ?? []} /></div>
                  </td>
                  <td className={`${shelf.cell} ${styles.hideMobile}`}><Shelf products={products.get(item.name) ?? []} /></td>
                  <td className={shelf.count}>{item.itemCount ?? '-'}</td>
                  <td>
                    <div className={styles.actions}>
                      <button className={styles.actionBtn} aria-label={`Edit ${item.name}`} disabled={saving} onClick={() => openEdit(item)}><Edit3 size={16} /></button>
                      <button className={styles.actionBtn} aria-label={`Delete ${item.name}`} disabled={bulkDelete.running} onClick={() => bulkDelete.askRow({ id: item.id, name: item.name })}><Trash2 size={16} /></button>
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
