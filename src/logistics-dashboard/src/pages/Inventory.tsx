import { useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Plus, Search } from 'lucide-react';
import Header from '../components/layout/Header';
import Card from '../components/shared/Card';
import Button from '../components/shared/Button';
import Modal from '../components/shared/Modal';
import FormField from '../components/shared/FormField';
import NumberField from '../components/shared/NumberField';
import SkeletonTable from '../components/shared/SkeletonTable';
import ToastContainer from '../components/shared/ToastContainer';
import DetailDrawer from '../components/shared/DetailDrawer';
import InventoryDetail from '../components/shared/InventoryDetail';
import ConfirmDialog from '../components/shared/ConfirmDialog';
import ListNotice from '../components/shared/ListNotice';
import ExportDropdown from '../components/shared/ExportDropdown';
import BulkActionBar from '../components/shared/BulkActionBar';
import ItemRow from '../components/inventory/ItemRow';
import { isLow, levels } from '../components/floor/stack';
import { unitsOnOrder } from '../components/floor/orders';
import { useAllInventoryItems, useInventoryList, useCreateInventoryItem, useUpdateInventoryItem, inventoryKeys } from '../hooks/queries/useInventoryQueries';
import { useDashboardLowStock, useDashboardOrders } from '../hooks/queries/useDashboardQueries';
import { useCategoriesList } from '../hooks/queries/useCategoryQueries';
import { useWarehousesList } from '../hooks/queries/useWarehouseQueries';
import { useItemMovementHistory, stockMovementKeys } from '../hooks/queries/useStockMovementQueries';
import { invalidateStock } from '../hooks/queries/stockWrites';
import { getInventory, getInventoryItem, deleteInventoryItem } from '../api/inventory';
import { amountProblem, wholeProblem } from '../utils/numbers';
import { exportToCsv } from '../utils/exportCsv';
import { CSV_COLUMNS, toCsvRow } from '../utils/inventoryCsv';
import { exportTableToPdf } from '../utils/exportPdf';
import { useToast } from '../hooks/useToastSimple';
import { useBulkSelect } from '../hooks/useBulkSelect';
import { useBulkDelete } from '../hooks/useBulkDelete';
import { getPageSize } from '../hooks/useSettings';
import type { InventoryItem, CreateInventoryItemRequest, UpdateInventoryItemRequest } from '../types';
import styles from './CrudPage.module.css';
import field from '../components/shared/FormField.module.css';
import look from './Inventory.module.css';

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

type Order = 'name' | 'level' | 'quantity' | 'price' | 'value';
const COMPARE: Record<Order, (a: InventoryItem, b: InventoryItem) => number> = {
  name: (a, b) => a.name.localeCompare(b.name, 'en'),
  level: (a, b) => levels(a.quantity, a.reorderLevel) - levels(b.quantity, b.reorderLevel),
  quantity: (a, b) => a.quantity - b.quantity,
  price: (a, b) => a.unitPrice - b.unitPrice,
  value: (a, b) => a.quantity * a.unitPrice - b.quantity * b.unitPrice,
};
/** More rows than this would take many requests just to sort them. */
const MOST_SORTED = 1000;
const NO_FILTERS = { low: false, warehouse: '', category: '' };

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
  const [filters, setFilters] = useState(NO_FILTERS);
  const [order, setOrder] = useState<{ by: Order; down: boolean }>({ by: 'level', down: false });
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
  // The API pages and searches the list by name. To filter it or to put the lowest stock first, the page needs every row.
  // Either they all fit on this page, or it reads the rest. A list that is too long for that stays in the order of the API.
  const paged = useInventoryList(page, pageSize, search || undefined);
  const byName = order.by === 'name' && !order.down;
  const filtered = filters.low || filters.warehouse !== '' || filters.category !== '';
  const matches = paged.data?.totalCount ?? 0;
  const tooMany = matches > MOST_SORTED;
  const onePage = page === 1 && paged.data !== undefined && paged.data.items.length >= matches;
  const { data: allRead } = useAllInventoryItems(0, false); // While a new search is on its way, the rows that are here can answer.
  const needsAll = (filtered || (!byName && !tooMany)) && !onePage && (paged.data ?? allRead) !== undefined;
  const all = useAllInventoryItems(0, needsAll);
  const list = needsAll ? all : paged;
  const { isLoading: loading, refetch } = list;
  const inventoryData = useMemo(() => {
    const rows = needsAll ? all.data?.rows : paged.data?.items;
    if (!rows) return undefined;
    if (!needsAll && !onePage) return paged.data;
    const term = search.trim().toLowerCase();
    const found = rows
      .filter((i) => (!needsAll || !term || `${i.name}\n${i.sku}`.toLowerCase().includes(term)) && (!filters.low || isLow(i))
        && (!filters.warehouse || i.warehouseName === filters.warehouse) && (!filters.category || i.categoryName === filters.category))
      .sort((a, b) => COMPARE[order.by](a, b) * (order.down ? -1 : 1)); // Equal ones stay in the order of the API, by name.
    return { items: found.slice((page - 1) * pageSize, page * pageSize), totalCount: found.length };
  }, [needsAll, onePage, paged.data, all.data, search, filters, order, page, pageSize]);
  const { data: lowStock } = useDashboardLowStock();
  const { data: orders } = useDashboardOrders();
  const onOrder = useMemo(() => unitsOnOrder(orders ?? []), [orders]);
  const { data: categories = [] } = useCategoriesList();
  const { data: warehouses = [] } = useWarehousesList();
  const history = useItemMovementHistory(drawerItemId ?? 0);

  const items = inventoryData?.items ?? [];
  // As it is now, because an order can arrive while its drawer is open.
  const drawnItem = items.find((i) => i.id === drawerItemId);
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
    if (wholeProblem(form.quantity) || amountProblem(form.unitPrice) || wholeProblem(form.reorderLevel)) {
      showSaveError('Not saved. Check the numbers that are marked.');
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
  const filter = (change: Partial<typeof NO_FILTERS>) => { setFilters((f) => ({ ...f, ...change })); setPage(1); };
  const narrowed = search !== '' || filters.low || filters.warehouse !== '' || filters.category !== '';
  const clear = () => { setSearch(''); filter(NO_FILTERS); };
  const heading = (by: Order, label: string, className?: string) => (
    <th className={className} aria-sort={order.by !== by ? undefined : order.down ? 'descending' : 'ascending'}>
      <button type="button" className={look.sort} onClick={() => { setOrder((o) => ({ by, down: o.by === by && !o.down })); setPage(1); }}>
        {label}<i aria-hidden="true">{order.by === by ? (order.down ? '↓' : '↑') : ''}</i>
      </button>
    </th>
  );

  return (
    <>
      <Header title="Inventory Items" />
      <main className={styles.content}>
        <div className={look.tools}>
          <div className={look.search}>
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search by name or SKU..."
              aria-label="Search by name or SKU"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <select aria-label="Warehouse" value={filters.warehouse} onChange={(e) => filter({ warehouse: e.target.value })}>
            <option value="">All warehouses</option>
            {warehouses.map((w) => <option key={w.id}>{w.name}</option>)}
          </select>
          <select aria-label="Category" value={filters.category} onChange={(e) => filter({ category: e.target.value })}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id}>{c.name}</option>)}
          </select>
          <button type="button" className={look.low} aria-pressed={filters.low} onClick={() => filter({ low: !filters.low })}>
            In the yellow{lowStock && <b>{lowStock.length}</b>}
          </button>
          {narrowed && <button type="button" className={look.clear} onClick={clear}>Clear</button>}
          <div className={look.right}>
            <ExportDropdown onExportCsv={handleExportCsv} onExportPdf={handleExportPdf} />
            <Button variant="primary" size="md" onClick={openCreate} disabled={saving}>
              <Plus size={16} /> Add Item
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

        <ListNotice name="inventory items" query={list} queryKey={needsAll ? [...inventoryKeys.all, 'all-items'] : inventoryKeys.list(page, pageSize, search || undefined)} />

        <Card title={filters.low ? 'In the yellow' : narrowed ? 'Found' : 'All Items'} count={inventoryData && totalCount} noPadding>
          <div className={styles.tableWrap}>
          <table className={look.table}>
            <thead>
              <tr>
                <th className={look.check}>
                  <input
                    type="checkbox"
                    aria-label="All rows on this page"
                    checked={bulk.isAllSelected(items.map((i) => i.id))}
                    onChange={() => bulk.toggleSelectAll(items.map((i) => i.id))}
                  />
                </th>
                <th className={look.wide}><span className={look.hidden}>Picture</span></th>
                {heading('name', 'Name')}
                <th className={`${look.wide} ${look.place}`}>Warehouse and category</th>
                {heading('level', 'Stock level')}
                {heading('quantity', 'Quantity', look.number)}
                {heading('price', 'Unit price', `${look.number} ${look.wide}`)}
                {heading('value', 'Value', `${look.number} ${look.wide} ${look.value}`)}
                <th className={look.status}>Status</th>
                <th className={look.wide}></th>
              </tr>
            </thead>
            {loading ? (
              <SkeletonTable rows={10} cols={10} />
            ) : (
            <tbody>
              {items.length === 0 && (
                <tr className={look.none}>
                  <td colSpan={10}>
                    <p>{!inventoryData ? 'Inventory items not loaded' : filters.low && !search && !filters.warehouse && !filters.category ? 'Nothing is in the yellow. Every product is above its reorder level.' : 'No inventory items found'}</p>
                    {inventoryData && (narrowed ? <Button onClick={clear}>Show all items</Button> : <Button onClick={openCreate}>Add the first item</Button>)}
                  </td>
                </tr>
              )}
              {items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  incoming={onOrder.get(item.sku) ?? 0}
                  selected={bulk.isSelected(item.id)}
                  saving={saving}
                  deleting={bulkDelete.running}
                  onToggle={() => bulk.toggleSelect(item.id)}
                  onOpen={() => openDetail(item)}
                  onEdit={() => openEdit(item)}
                  onDelete={() => bulkDelete.askRow({ id: item.id, name: item.name })}
                  onSaved={(message) => addToast(message, 'success')}
                />
              ))}
            </tbody>
            )}
          </table>
          </div>
          {tooMany && !byName && !filtered && <p className={look.note}>There are too many items to put the lowest first, so they are in the order of their names. Filter or search to narrow the list.</p>}
          {totalPages > 1 && (
            <div className={styles.pagination}>
              <span>Page {page} of {totalPages} ({totalCount} items)</span>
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
            <NumberField label="Quantity" value={form.quantity} onChange={(quantity) => setForm({ ...form, quantity })} />
            <NumberField label="Unit Price" money value={form.unitPrice} onChange={(unitPrice) => setForm({ ...form, unitPrice })} />
            <FormField label="Location" value={form.location || ''} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Shelf/Bin location" />
            <NumberField label="Reorder Level" value={form.reorderLevel} onChange={(reorderLevel) => setForm({ ...form, reorderLevel })} />
            <div className={field.field}>
              <label className={field.label} htmlFor="item-category">Category</label>
              <select id="item-category" className={field.select} value={form.categoryId ?? ''} onChange={(e) => setForm({ ...form, categoryId: e.target.value ? Number(e.target.value) : editing!.categoryId })}>
                {/* The API returns the category and warehouse names without their ids. */}
                {editing && editing.categoryId === undefined && <option value="">{editing.categoryName || 'None'} (unchanged)</option>}
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className={field.field}>
              <label className={field.label} htmlFor="item-warehouse">Warehouse</label>
              <select id="item-warehouse" className={field.select} value={form.warehouseId ?? ''} onChange={(e) => setForm({ ...form, warehouseId: e.target.value ? Number(e.target.value) : editing!.warehouseId })}>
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
              key={drawerItem.id}
              item={drawnItem ?? drawerItem}
              items={allRead?.rows ?? items}
              orders={orders}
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
