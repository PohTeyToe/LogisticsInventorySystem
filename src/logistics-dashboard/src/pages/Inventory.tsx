import { useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Plus, Trash2, Edit3, Search, Eye } from 'lucide-react';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import Modal from '../components/shared/Modal';
import FormField from '../components/shared/FormField';
import StatusBadge from '../components/shared/StatusBadge';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import DetailDrawer from '../components/shared/DetailDrawer';
import InventoryDetail from '../components/shared/InventoryDetail';
import ConfirmDialog from '../components/shared/ConfirmDialog';
import ListNotice from '../components/shared/ListNotice';
import ExportDropdown from '../components/shared/ExportDropdown';
import BulkActionBar from '../components/shared/BulkActionBar';
import { useInventoryList, useCreateInventoryItem, useUpdateInventoryItem, inventoryKeys } from '../hooks/queries/useInventoryQueries';
import { useCategoriesList } from '../hooks/queries/useCategoryQueries';
import { useWarehousesList } from '../hooks/queries/useWarehouseQueries';
import { useItemMovementHistory, stockMovementKeys } from '../hooks/queries/useStockMovementQueries';
import { invalidateStock } from '../hooks/queries/stockWrites';
import { getInventory, getInventoryItem, deleteInventoryItem } from '../api/inventory';
import { exportToCsv } from '../utils/exportCsv';
import { CSV_COLUMNS, toCsvRow } from '../utils/inventoryCsv';
import { exportTableToPdf } from '../utils/exportPdf';
import { useToast } from '../hooks/useToastSimple';
import { useBulkSelect } from '../hooks/useBulkSelect';
import { useBulkDelete } from '../hooks/useBulkDelete';
import { getPageSize, formatCurrency } from '../hooks/useSettings';
import type { InventoryItem, CreateInventoryItemRequest, UpdateInventoryItemRequest } from '../types';
import styles from './CrudPage.module.css';

const toForm = (item: InventoryItem): CreateInventoryItemRequest => ({
  sku: item.sku, name: item.name, description: item.description, quantity: item.quantity,
  location: item.location ?? undefined, unitPrice: item.unitPrice, categoryId: item.categoryId,
  warehouseId: item.warehouseId, reorderLevel: item.reorderLevel,
});

/**
 * Only what the user changed. The API leaves omitted fields alone, so a name edit
 * must not send the quantity: stock may have moved since this row was loaded.
 */
function changedFields(item: InventoryItem, form: CreateInventoryItemRequest) {
  const original = toForm(item);
  return Object.fromEntries(
    Object.entries(form).filter(([key, value]) => value !== original[key as keyof CreateInventoryItemRequest]),
  ) as UpdateInventoryItemRequest;
}

export default function Inventory() {
  const [page, setPage] = useState(1);
  // A link here can name what to search for, also when this page is already open.
  const location = useLocation();
  const linkedSearch = new URLSearchParams(location.search).get('search') ?? '';
  const [search, setSearch] = useState(linkedSearch);
  const [openedBy, setOpenedBy] = useState(location.key);
  if (openedBy !== location.key) {
    setOpenedBy(location.key);
    setSearch(linkedSearch);
    setPage(1);
  }
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState<CreateInventoryItemRequest>({
    sku: '', name: '', quantity: 0, unitPrice: 0, categoryId: 0, warehouseId: 0, reorderLevel: 10,
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const cancelledRef = useRef(false);
  const { toasts, addToast, dismiss } = useToast();

  // Detail drawer state
  const [drawerItemId, setDrawerItemId] = useState<number | null>(null);
  const [drawerItem, setDrawerItem] = useState<InventoryItem | null>(null);

  const pageSize = getPageSize(20);

  // TanStack Query hooks
  const list = useInventoryList(page, pageSize, search || undefined);
  const { data: inventoryData, isLoading: loading, refetch } = list;
  const { data: categories = [] } = useCategoriesList();
  const { data: warehouses = [] } = useWarehousesList();
  const history = useItemMovementHistory(drawerItemId ?? 0);

  const items = inventoryData?.items ?? [];
  const totalCount = inventoryData?.totalCount ?? 0;

  // Bulk select
  const bulk = useBulkSelect();
  const bulkDelete = useBulkDelete(bulk, {
    noun: 'item(s)',
    listKey: inventoryKeys.lists(),
    shownIds: items.map((i) => i.id),
    remove: deleteInventoryItem,
    refresh: invalidateStock,
    addToast,
  });

  const createMutation = useCreateInventoryItem();
  const updateMutation = useUpdateInventoryItem();

  const openCreate = () => {
    setEditing(null);
    setSaveError('');
    setForm({ sku: '', name: '', quantity: 0, unitPrice: 0, categoryId: categories[0]?.id || 0, warehouseId: warehouses[0]?.id || 0, reorderLevel: 10 });
    setModalOpen(true);
  };

  const openEdit = (item: InventoryItem) => {
    setEditing(item);
    setSaveError('');
    setForm(toForm(item));
    setModalOpen(true);
  };

  const openDetail = (item: InventoryItem) => {
    setDrawerItem(item);
    setDrawerItemId(item.id);
  };

  const closeModal = () => {
    cancelledRef.current = true;
    setModalOpen(false);
  };

  // The toast sits behind the open dialog, so show the error above its buttons as well.
  const showSaveError = (message: string) => {
    setSaveError(message);
    addToast(message, 'danger');
  };

  /** A new count replaces the stored one, so make sure the user saw the current stock first. */
  const sawCurrentStock = async (item: InventoryItem) => {
    const current = await getInventoryItem(item.id).catch(() => null);
    if (cancelledRef.current) return false;
    if (!current) {
      showSaveError('Not saved: the current stock could not be checked. Try again.');
      return false;
    }
    if (current.quantity !== item.quantity) {
      setEditing({ ...item, quantity: current.quantity });
      // A count that was not typed follows the stock. Otherwise the old one would look like a change and be saved next time.
      setForm((f) => (f.quantity === item.quantity ? { ...f, quantity: current.quantity } : f));
      void refetch();
      showSaveError(`Not saved: stock changed from ${item.quantity} to ${current.quantity}. Check the quantity, then save again.`);
      return false;
    }
    return true;
  };

  const handleSave = async () => {
    if (!form.sku.trim() || !form.name.trim() || form.categoryId <= 0 || form.warehouseId <= 0) {
      showSaveError('Please fill in all required fields');
      return;
    }
    setSaveError('');
    setSaving(true);
    cancelledRef.current = false;
    try {
      if (editing) {
        const changes = changedFields(editing, form);
        if (Object.keys(changes).length === 0) {
          addToast('No changes to save', 'info');
          setModalOpen(false);
          return;
        }
        if (changes.quantity !== undefined) {
          if (!await sawCurrentStock(editing)) return;
          changes.expectedQuantity = editing.quantity; // It can still move before the save arrives.
        }
        await updateMutation.mutateAsync({ id: editing.id, item: changes });
        addToast('Item updated successfully', 'success');
      } else {
        await createMutation.mutateAsync(form);
        addToast('Item created successfully', 'success');
      }
      setModalOpen(false);
    } catch (err) {
      console.error(err);
      const status = isAxiosError(err) ? err.response?.status ?? 0 : 0;
      if (status === 409) {
        showSaveError('Not saved: this item changed at the same time. Check the values, then save again.');
        if (editing && !cancelledRef.current) await sawCurrentStock(editing); // Also says what the stock is now.
      }
      else if (status >= 400 && status < 500) showSaveError('Failed to save item');
      else showSaveError('Could not confirm the save. Check the item before trying again.');
    } finally {
      setSaving(false);
    }
  };

  const getAllItems = async (): Promise<InventoryItem[]> => {
    let allItems: InventoryItem[] = [];
    let pg = 1;
    let hasMore = true;
    while (hasMore) {
      const res = await getInventory(pg, 100);
      allItems = allItems.concat(res.items);
      hasMore = pg < res.totalPages;
      pg++;
    }
    return allItems;
  };

  const exportHeaders = ['SKU', 'Name', 'Category', 'Warehouse', 'Quantity', 'Unit Price', 'Total Value'];
  const toExportRows = (data: InventoryItem[]) =>
    data.map((item) => [
      item.sku, item.name, item.categoryName, item.warehouseName,
      String(item.quantity), String(item.unitPrice), String(item.quantity * item.unitPrice),
    ]);

  const handleExportCsv = async () => {
    try {
      const allItems = await getAllItems();
      exportToCsv('inventory.csv', [...CSV_COLUMNS], allItems.map(toCsvRow));
    } catch (err) {
      console.error(err);
      addToast('Failed to export inventory', 'danger');
    }
  };

  const handleExportPdf = async () => {
    try {
      const allItems = await getAllItems();
      exportTableToPdf('Inventory Items', exportHeaders, toExportRows(allItems), 'inventory');
    } catch (err) {
      console.error(err);
      addToast('Failed to export inventory', 'danger');
    }
  };

  const totalPages = Math.ceil(totalCount / pageSize);
  const fmtCurrency = (n: number) => formatCurrency(n, 2);

  return (
    <>
      <Header title="Inventory Items" />
      <main className={styles.content}>
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} />
            <input
              className={styles.searchInput}
              placeholder="Search by name or SKU..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <ExportDropdown onExportCsv={handleExportCsv} onExportPdf={handleExportPdf} />
            <Button variant="primary" size="md" onClick={openCreate} disabled={saving}>
              <Plus size={14} /> Add Item
            </Button>
          </div>
        </div>

        <BulkActionBar {...bulkDelete.bar} />
        {bulkDelete.problem && (
          <div className={styles.notice}>
            <p role="alert">{bulkDelete.problem}</p>
            <Button onClick={bulkDelete.dismissProblem}>Dismiss</Button>
          </div>
        )}

        <ListNotice name="inventory items" query={list} queryKey={inventoryKeys.list(page, pageSize, search || undefined)} />

        <Card title="All Items" count={inventoryData && totalCount} noPadding>
          <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th className={styles.checkboxCell}>
                  <input
                    type="checkbox"
                    className={styles.checkbox}
                    aria-label="All rows on this page"
                    checked={bulk.isAllSelected(items.map((i) => i.id))}
                    onChange={() => bulk.toggleSelectAll(items.map((i) => i.id))}
                  />
                </th>
                <th className={styles.hideMobile}>SKU</th>
                <th>Name</th>
                <th className={styles.hideMobile}>Category</th>
                <th className={styles.hideMobile}>Warehouse</th>
                <th>Qty</th>
                <th className={styles.hideMobile}>Unit Price</th>
                <th className={styles.hideMobile}>Value</th>
                <th className={styles.hideMobile}>Status</th>
                <th className={styles.actionsCell}></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonTable rows={10} cols={10} />
            ) : (
            <tbody>
              {items.length === 0 && (
                <tr><td colSpan={10} className={styles.empty}>{inventoryData ? 'No inventory items found' : 'Inventory items not loaded'}</td></tr>
              )}
              {items.map((item) => (
                <tr key={item.id} onClick={() => openDetail(item)} style={{ cursor: 'pointer' }} className={bulk.isSelected(item.id) ? styles.rowSelected : ''}>
                  <td className={styles.checkboxCell} onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={bulk.isSelected(item.id)}
                      onChange={() => bulk.toggleSelect(item.id)}
                    />
                  </td>
                  <td className={`${styles.mono} ${styles.hideMobile}`}>{item.sku}</td>
                  <td className={`${styles.primary} ${styles.wrapMobile}`}>
                    {item.name}
                    <div className={`${styles.mono} ${styles.onlyMobile}`}>{item.sku}</div>
                  </td>
                  <td className={styles.hideMobile}>{item.categoryName}</td>
                  <td className={styles.hideMobile}>{item.warehouseName}</td>
                  <td className={`${styles.mono} ${item.quantity <= item.reorderLevel ? styles.lowQty : ''}`}>{item.quantity.toLocaleString()}</td>
                  <td className={`${styles.mono} ${styles.hideMobile}`}>{fmtCurrency(item.unitPrice)}</td>
                  <td className={`${styles.mono} ${styles.hideMobile}`}>{fmtCurrency(item.quantity * item.unitPrice)}</td>
                  <td className={styles.hideMobile}>
                    {item.quantity <= item.reorderLevel ? (
                      <StatusBadge variant="danger">Low Stock</StatusBadge>
                    ) : (
                      <StatusBadge variant="success">In Stock</StatusBadge>
                    )}
                  </td>
                  <td className={styles.actionsCell}>
                    <div className={styles.actions}>
                      <button className={styles.actionBtn} onClick={(e) => { e.stopPropagation(); openDetail(item); }} title="View">
                        <Eye size={14} />
                      </button>
                      <button className={styles.actionBtn} disabled={saving} onClick={(e) => { e.stopPropagation(); openEdit(item); }} title="Edit">
                        <Edit3 size={14} />
                      </button>
                      <button className={styles.actionBtn} disabled={bulkDelete.running} onClick={(e) => { e.stopPropagation(); bulkDelete.askRow({ id: item.id, name: item.name }); }} title="Delete">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            )}
          </table>
          </div>
          {totalPages > 1 && (
            <div className={styles.pagination}>
              <span className={styles.mono}>Page {page} of {totalPages} ({totalCount} items)</span>
              <div className={styles.pageButtons}>
                <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
                <Button size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          )}
        </Card>

        <Modal
          title={editing ? 'Edit Inventory Item' : 'Add Inventory Item'}
          open={modalOpen}
          onClose={closeModal}
          footer={
            <>
              {saveError && <div role="alert" className={styles.formError}>{saveError}</div>}
              <Button onClick={closeModal}>Cancel</Button>
              <Button variant="primary" size="md" onClick={handleSave} disabled={saving}>
                {editing ? 'Update' : 'Create'}
              </Button>
            </>
          }
        >
          <fieldset className={styles.formFields} disabled={saving}>
            <FormField label="SKU" value={form.sku} disabled={!!editing} title={editing ? 'SKU cannot be changed' : undefined} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="e.g. STL-BLT-010" />
            <FormField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Item name" />
            <FormField label="Quantity" type="number" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} />
            <FormField label="Unit Price" type="number" step="0.01" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })} />
            <FormField label="Location" value={form.location || ''} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Shelf/Bin location" />
            <FormField label="Reorder Level" type="number" value={form.reorderLevel} onChange={(e) => setForm({ ...form, reorderLevel: Number(e.target.value) })} />
            <div className={styles.selectField}>
              <label className={styles.selectLabel} htmlFor="item-category">Category</label>
              <select id="item-category" className={styles.select} value={form.categoryId ?? ''} onChange={(e) => setForm({ ...form, categoryId: e.target.value ? Number(e.target.value) : editing!.categoryId })}>
                {/* The API returns the category and warehouse names without their ids. */}
                {editing && editing.categoryId === undefined && <option value="">{editing.categoryName || 'None'} (unchanged)</option>}
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className={styles.selectField}>
              <label className={styles.selectLabel} htmlFor="item-warehouse">Warehouse</label>
              <select id="item-warehouse" className={styles.select} value={form.warehouseId ?? ''} onChange={(e) => setForm({ ...form, warehouseId: e.target.value ? Number(e.target.value) : editing!.warehouseId })}>
                {editing && editing.warehouseId === undefined && <option value="">{editing.warehouseName || 'None'} (unchanged)</option>}
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
          </fieldset>
        </Modal>

        <DetailDrawer
          open={!!drawerItem}
          onClose={() => { setDrawerItem(null); setDrawerItemId(null); }}
          title={drawerItem?.name || 'Item Details'}
        >
          {drawerItem && (
            <InventoryDetail
              item={drawerItem}
              movements={history.data}
              notice={drawerItemId && <ListNotice name="the movement history" query={history} queryKey={stockMovementKeys.itemHistory(drawerItemId)} />}
            />
          )}
        </DetailDrawer>

        <ConfirmDialog
          title="Delete Inventory Item"
          variant="danger"
          {...bulkDelete.rowDialog}
        />

        <ConfirmDialog
          title="Delete Selected Items"
          variant="danger"
          {...bulkDelete.dialog}
        />

        <ToastContainer toasts={toasts} dismiss={dismiss} />
      </main>
    </>
  );
}
