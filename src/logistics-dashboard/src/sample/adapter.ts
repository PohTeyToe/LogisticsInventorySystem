import { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import type { Category, InventoryItem, PurchaseOrder, StockMovement, Supplier, SupplierPerformance, Warehouse } from '../types';
import guest from './guest.json';

/**
 * Answers in place of the API: in a build with VITE_SAMPLE=true, and for a visitor who starts in the browser instead of
 * waiting for the server. It starts from what a new guest got from the real one on the day in guest.json, and applies
 * writes by the same rules. As there, a copy lasts four hours and survives a reload.
 */

type Stored<T> = Omit<T, 'itemSku'> & { itemSKU: string };
type Order = Omit<PurchaseOrder, 'items'> & { items: Stored<PurchaseOrder['items'][number]>[] };
interface Copy {
  startedAt: number;
  nextId: number;
  items: InventoryItem[];
  categories: Category[];
  warehouses: Warehouse[];
  suppliers: Supplier[];
  orders: Order[];
  movements: Stored<StockMovement>[];
}

const KEY = 'logistics-sample-copy';
const EVENTS_KEY = 'logistics-sample-events';
const LASTS_MS = 4 * 60 * 60 * 1000;
const NEXT: Record<string, string[]> = {
  Pending: ['Approved', 'Cancelled'], Approved: ['Shipped', 'Cancelled'], Shipped: ['Delivered', 'Cancelled'], Delivered: [], Cancelled: [],
};

const stamp = (ms = Date.now()) => new Date(ms).toISOString().slice(0, -1);

/** A new copy dates its history back from the moment it starts, so the saved one is moved up to now. */
function newCopy(): Copy {
  const later = Date.now() - Date.parse(guest.capturedAt);
  const { items, categories, warehouses, suppliers, orders, movements } = JSON.parse(
    JSON.stringify(guest),
    (key, value) => (['createdAt', 'updatedAt', 'orderDate', 'timestamp'].includes(key) ? stamp(Date.parse(`${value.slice(0, 23)}Z`) + later) : value),
  );
  return { startedAt: Date.now(), nextId: 1000, items, categories, warehouses, suppliers, orders, movements };
}

function load(): Copy {
  try {
    const copy = JSON.parse(localStorage.getItem(KEY) ?? '') as Copy;
    if (Date.now() - copy.startedAt < LASTS_MS) return copy;
  } catch { /* None yet. */ }
  return newCopy();
}

export const forgetCopy = () => localStorage.removeItem(KEY);

/** Live updates, for this tab and for others that show the same copy. */
export function onSampleEvent(handler: (event: string) => void) {
  const here = (e: Event) => handler((e as CustomEvent<string>).detail);
  const elsewhere = (e: StorageEvent) => {
    if (e.key === EVENTS_KEY && e.newValue) (JSON.parse(e.newValue).events as string[]).forEach(handler);
  };
  window.addEventListener(EVENTS_KEY, here);
  window.addEventListener('storage', elsewhere);
  return () => {
    window.removeEventListener(EVENTS_KEY, here);
    window.removeEventListener('storage', elsewhere);
  };
}

class Refused extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const byDate = <T>(rows: T[], date: (row: T) => string) => [...rows].sort((a, b) => date(b).localeCompare(date(a)));
const isLow = (item: InventoryItem) => item.quantity <= item.reorderLevel;

function report(copy: Copy, name: string) {
  if (name === 'low-stock') {
    return copy.items.filter(isLow).sort((a, b) => a.quantity - b.quantity).map((i) => ({
      itemId: i.id, sku: i.sku, name: i.name, currentQuantity: i.quantity, reorderLevel: i.reorderLevel, categoryName: i.categoryName, warehouseName: i.warehouseName,
    }));
  }
  const value = (rows: InventoryItem[]) => Math.round(rows.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0) * 100) / 100;
  if (name === 'total-value') return { totalValue: value(copy.items) };
  const split = (key: 'categoryName' | 'warehouseName', names: string[]) => names
    .map((n) => ({ n, rows: copy.items.filter((i) => i[key] === n) }))
    .filter(({ rows }) => rows.length)
    .map(({ n, rows }) => ({ [key]: n, itemCount: rows.length, totalValue: value(rows) }));
  return {
    totalItems: copy.items.length,
    totalQuantity: copy.items.reduce((sum, i) => sum + i.quantity, 0),
    totalValue: value(copy.items),
    categoryBreakdown: split('categoryName', copy.categories.map((c) => c.name)),
    warehouseBreakdown: split('warehouseName', copy.warehouses.map((w) => w.name)),
  };
}

function warehouseView(copy: Copy, warehouse: Warehouse) {
  const rows = copy.items.filter((i) => i.warehouseName === warehouse.name);
  const units = rows.reduce((sum, i) => sum + i.quantity, 0);
  return { ...warehouse, itemCount: rows.length, utilizationPercentage: warehouse.capacity > 0 ? Math.round((units / warehouse.capacity) * 1000) / 10 : 0 };
}

interface Transfer { sourceWarehouseId: number; destinationWarehouseId: number; inventoryItemId: number; quantity: number }

/** A SKU has one place, so a transfer moves all of it. */
function transfer(copy: Copy, asked: Transfer, move: (item: InventoryItem, type: StockMovement['type'], quantity: number, reason: string) => unknown) {
  const source = copy.warehouses.find((w) => w.id === asked.sourceWarehouseId);
  if (!source) throw new Refused(400, 'Source warehouse not found.');
  const destination = copy.warehouses.find((w) => w.id === asked.destinationWarehouseId);
  if (!destination) throw new Refused(400, 'Destination warehouse not found.');
  const item = copy.items.find((i) => i.id === asked.inventoryItemId);
  if (!item) throw new Refused(400, 'Inventory item not found.');
  if (source.id === destination.id) throw new Refused(400, 'Source and destination warehouses must be different.');
  if (item.warehouseName !== source.name) throw new Refused(400, `Item '${item.name}' is not located in the source warehouse.`);
  if (item.quantity < asked.quantity) throw new Refused(400, `Insufficient stock. Available: ${item.quantity}, Requested: ${asked.quantity}`);
  if (item.quantity !== asked.quantity) throw new Refused(400, `An item can only be stored in one warehouse. Transfer the full quantity (${item.quantity}).`);
  const reason = `Inter-warehouse transfer from ${source.name} to ${destination.name}`;
  Object.assign(item, { warehouseName: destination.name, warehouseZone: null, location: null });
  return {
    outMovement: move(item, 'OUT', asked.quantity, `Transfer OUT to ${destination.name} - ${reason}`),
    inMovement: move(item, 'IN', asked.quantity, `Transfer IN from ${source.name} - ${reason}`),
  };
}

const OPEN = ['Pending', 'Approved', 'Shipped'];

function answer(copy: Copy, method: string, url: string, params: Record<string, unknown>, body: Record<string, unknown>, emit: (event: string) => void): unknown {
  const [, , area, id, part] = url.split('/');
  const read = method === 'get';
  const find = <T extends { id: number }>(rows: T[], key: unknown = id) => {
    const row = rows.find((r) => r.id === Number(key));
    if (!row) throw new Refused(404, '');
    return row;
  };
  const move = (item: InventoryItem, type: StockMovement['type'], quantity: number, reason: string) => {
    item.updatedAt = stamp();
    const movement = { id: copy.nextId++, itemName: item.name, itemSKU: item.sku, type, quantity, reason, timestamp: item.updatedAt, movementReasonCode: null };
    copy.movements.push(movement);
    emit('StockMovementCreated');
    emit('InventoryUpdated');
    if (isLow(item) && type !== 'IN') emit('LowStockAlert');
    return movement;
  };
  const remove = <T extends { id: number }>(rows: T[]) => { rows.splice(rows.indexOf(find(rows)), 1); };

  switch (area) {
    case 'health': return {};
    case 'auth':
      if (id === 'guest') return { token: 'sample', tenantId: 1 };
      throw new Refused(401, 'Signing in needs the live server. This is saved sample data.');

    case 'inventory': {
      if (method === 'post') {
        const { categoryId, warehouseId, ...fields } = body as unknown as Partial<InventoryItem>;
        if (copy.items.some((i) => i.sku === fields.sku)) throw new Refused(400, `An item with SKU '${fields.sku}' already exists.`);
        const item: InventoryItem = {
          location: null, lotNumber: null, serialNumber: null, expiryDate: null, unitOfMeasure: 'EA', warehouseZone: null, currencyCode: 'USD', ...fields,
          description: fields.description ?? '', id: copy.nextId++, categoryName: find(copy.categories, categoryId).name, warehouseName: find(copy.warehouses, warehouseId).name,
          createdAt: stamp(), updatedAt: stamp(),
        } as InventoryItem;
        copy.items.push(item);
        emit('InventoryUpdated');
        return item;
      }
      if (!id) {
        const term = String(params.search ?? '').toLowerCase();
        const page = Number(params.page ?? 1);
        const pageSize = Number(params.pageSize ?? 20);
        const rows = copy.items
          .filter((i) => !term || `${i.name}\n${i.sku}`.toLowerCase().includes(term))
          .sort((a, b) => a.name.localeCompare(b.name, 'en'));
        return { items: rows.slice((page - 1) * pageSize, page * pageSize), totalCount: rows.length, page, pageSize, totalPages: Math.ceil(rows.length / pageSize) };
      }
      if (id === 'low-stock') return copy.items.filter(isLow);
      const item = find(copy.items);
      if (read) return item;
      if (method === 'delete') {
        if (copy.movements.some((m) => m.itemSKU === item.sku) || copy.orders.some((o) => o.items.some((l) => l.itemSKU === item.sku))) {
          throw new Refused(400, 'Cannot delete an item that has stock movements or purchase orders.');
        }
        remove(copy.items);
        emit('InventoryUpdated');
        return null;
      }
      const { expectedQuantity, quantity, categoryId, warehouseId, ...fields } = body as { expectedQuantity?: number; quantity?: number; categoryId?: number; warehouseId?: number };
      if (expectedQuantity !== undefined && expectedQuantity !== item.quantity) throw new Refused(409, '');
      if (quantity !== undefined && quantity < 0) throw new Refused(400, 'Quantity cannot be negative.');
      Object.assign(item, fields, { updatedAt: stamp() });
      if (categoryId) item.categoryName = find(copy.categories, categoryId).name;
      if (warehouseId) item.warehouseName = find(copy.warehouses, warehouseId).name;
      if (quantity !== undefined && quantity !== item.quantity) {
        item.quantity = quantity;
        move(item, 'ADJUSTMENT', quantity, 'Quantity edited on the item');
      } else emit('InventoryUpdated');
      return item;
    }

    case 'stockmovement': {
      const rows = byDate(copy.movements, (m) => m.timestamp);
      if (id === 'item') {
        const { sku } = find(copy.items, part);
        return rows.filter((m) => m.itemSKU === sku);
      }
      if (read) {
        const sku = params.itemId ? find(copy.items, params.itemId).sku : undefined;
        return rows.filter((m) => (!sku || m.itemSKU === sku) && (!params.type || m.type === params.type)).slice(0, Number(params.limit ?? 50));
      }
      if (id === 'transfer') return transfer(copy, body as unknown as Transfer, move);
      const { inventoryItemId, type, quantity, reason } = body as { inventoryItemId: number; type: StockMovement['type']; quantity: number; reason?: string };
      const item = copy.items.find((i) => i.id === inventoryItemId);
      if (!item) throw new Refused(400, 'Inventory item not found.');
      if (type === 'OUT' && item.quantity < quantity) throw new Refused(400, `Insufficient stock. Available: ${item.quantity}, Requested: ${quantity}`);
      item.quantity = type === 'IN' ? item.quantity + quantity : type === 'OUT' ? item.quantity - quantity : quantity;
      return move(item, type, quantity, reason ?? '');
    }

    case 'purchaseorder': {
      if (method === 'post') {
        const { supplierId, items } = body as { supplierId: number; items: { inventoryItemId: number; quantity: number; unitPrice: number }[] };
        const lines = items.map((line) => {
          const item = find(copy.items, line.inventoryItemId);
          return { id: copy.nextId++, purchaseOrderId: 0, itemName: item.name, itemSKU: item.sku, quantity: line.quantity, unitPrice: line.unitPrice, lineTotal: line.quantity * line.unitPrice };
        });
        const order: Order = {
          id: Math.max(0, ...copy.orders.map((o) => o.id)) + 1, supplierName: find(copy.suppliers, supplierId).name, orderDate: stamp(), status: 'Pending',
          totalAmount: lines.reduce((sum, l) => sum + l.lineTotal, 0), items: lines,
        };
        copy.orders.push(order);
        emit('PurchaseOrderUpdated');
        return order;
      }
      if (!id) return byDate(copy.orders, (o) => o.orderDate).filter((o) => !params.status || o.status === params.status);
      const order = find(copy.orders);
      if (method === 'delete') {
        if (order.status === 'Delivered') throw new Refused(400, 'Cannot delete a delivered order.');
        remove(copy.orders);
        return null;
      }
      if (part === 'status') {
        const status = body.status as PurchaseOrder['status'];
        if (!NEXT[order.status].includes(status)) throw new Refused(400, `Cannot transition from '${order.status}' to '${status}'.`);
        order.status = status;
        emit('PurchaseOrderUpdated');
        if (status === 'Delivered') {
          for (const line of order.items) {
            const item = copy.items.find((i) => i.sku === line.itemSKU);
            if (!item) continue;
            item.quantity += line.quantity;
            move(item, 'IN', line.quantity, `PO-${String(order.id).padStart(4, '0')} received`);
          }
        }
      }
      return order;
    }

    case 'report': return report(copy, id);
    case 'warehouse': {
      if (read && !id) return copy.warehouses.map((w) => warehouseView(copy, w));
      if (read) {
        const w = warehouseView(copy, find(copy.warehouses));
        const units = copy.items.filter((i) => i.warehouseName === w.name).reduce((sum, i) => sum + i.quantity, 0);
        return { warehouseId: w.id, warehouseName: w.name, capacity: w.capacity, currentCount: units, utilizationPercentage: w.utilizationPercentage, uniqueSkus: w.itemCount };
      }
      if (method === 'post') {
        const added = { id: copy.nextId++, address: '', isActive: true, itemCount: 0, utilizationPercentage: 0, ...body } as unknown as Warehouse;
        copy.warehouses.push(added);
        return added;
      }
      const warehouse = find(copy.warehouses);
      const used = copy.items.filter((i) => i.warehouseName === warehouse.name);
      if (method === 'delete') {
        if (used.length) throw new Refused(400, 'Cannot delete a warehouse that has items.');
        return remove(copy.warehouses);
      }
      Object.assign(warehouse, body);
      used.forEach((i) => { i.warehouseName = warehouse.name; });
      return warehouseView(copy, warehouse);
    }
    case 'category': {
      const view = (c: Category) => ({ ...c, itemCount: copy.items.filter((i) => i.categoryName === c.name).length });
      if (read) return copy.categories.map(view);
      if (method === 'post') {
        const added = { id: copy.nextId++, description: '', itemCount: 0, ...body } as unknown as Category;
        copy.categories.push(added);
        return added;
      }
      const category = find(copy.categories);
      const used = copy.items.filter((i) => i.categoryName === category.name);
      if (method === 'delete') {
        if (used.length) throw new Refused(400, 'Cannot delete a category that has items.');
        return remove(copy.categories);
      }
      Object.assign(category, body);
      used.forEach((i) => { i.categoryName = category.name; });
      return view(category);
    }
    case 'supplier': {
      const view = (s: Supplier) => ({ ...s, activeOrderCount: copy.orders.filter((o) => o.supplierName === s.name && OPEN.includes(o.status)).length });
      if (read && !id) return copy.suppliers.map(view);
      if (part === 'performance') {
        const mine = copy.orders.filter((o) => o.supplierName === find(copy.suppliers).name);
        const done = mine.filter((o) => o.status === 'Delivered');
        const saved = (guest.performance as Record<string, SupplierPerformance>)[id];
        return {
          onTimeDeliveryRate: saved?.onTimeDeliveryRate ?? null, averageLeadTimeDays: saved?.averageLeadTimeDays ?? null,
          totalOrders: mine.length, completedOrders: done.length, totalSpend: done.reduce((sum, o) => sum + o.totalAmount, 0),
        };
      }
      if (method === 'post') {
        const added = { id: copy.nextId++, contactEmail: '', phone: '', address: '', activeOrderCount: 0, ...body } as unknown as Supplier;
        copy.suppliers.push(added);
        return added;
      }
      const supplier = find(copy.suppliers);
      if (method === 'delete') {
        if (copy.orders.some((o) => o.supplierName === supplier.name)) throw new Refused(400, 'Cannot delete a supplier that has purchase orders.');
        return remove(copy.suppliers);
      }
      const before = supplier.name;
      Object.assign(supplier, body);
      copy.orders.filter((o) => o.supplierName === before).forEach((o) => { o.supplierName = supplier.name; });
      return view(supplier);
    }
    default: throw new Refused(400, 'This needs the live server. This is saved sample data.');
  }
}

export const sampleAdapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const reply = (status: number, data: unknown): AxiosResponse => ({ data, status, statusText: '', headers: {}, config, request: {} });
  const method = (config.method ?? 'get').toLowerCase();
  await new Promise((done) => setTimeout(done, method === 'get' ? 30 : 120));

  const copy = load();
  const events: string[] = [];
  try {
    const body = typeof config.data === 'string' && config.data ? JSON.parse(config.data) : {};
    const data = answer(copy, method, config.url ?? '', config.params ?? {}, body, (event) => events.push(event)) ?? null;
    if (method !== 'get' || !localStorage.getItem(KEY)) localStorage.setItem(KEY, JSON.stringify(copy));
    if (events.length) {
      localStorage.setItem(EVENTS_KEY, JSON.stringify({ at: Date.now(), events }));
      events.forEach((event) => window.dispatchEvent(new CustomEvent(EVENTS_KEY, { detail: event })));
    }
    return reply(200, JSON.parse(JSON.stringify(data)));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    throw new AxiosError(error.message, undefined, config, {}, reply(error.status, error.message));
  }
};
