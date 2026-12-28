import { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import type { Category, InventoryItem, PurchaseOrder, StockMovement, Supplier, SupplierPerformance, Warehouse } from '../types';
import guest from './guest.json';

/**
 * Answers in place of the API: in a build with VITE_SAMPLE=true, and for a visitor who starts in the browser instead of
 * waiting for the server. It starts from what a new guest got from the real one on the day in guest.json, and applies
 * writes by the same rules. As there, a copy lasts four hours and survives a reload.
 */

/** Rows point at each other by id, as in the database, because names can change and need not be unique. */
type Item = Omit<InventoryItem, 'categoryId' | 'categoryName' | 'warehouseId' | 'warehouseName'> & { categoryId: number | null; warehouseId: number | null };
type Line = { id: number; itemId: number; quantity: number; unitPrice: number };
type Order = Pick<PurchaseOrder, 'id' | 'orderDate' | 'status' | 'totalAmount'> & { supplierId: number; deliveredDate?: string; items: Line[] };
type Movement = Pick<StockMovement, 'id' | 'type' | 'quantity' | 'timestamp' | 'movementReasonCode'> & { itemId: number; reason: string | null };
interface Copy {
  version: number;
  startedAt: number;
  nextId: number;
  nextOrderId?: number;
  items: Item[];
  categories: Pick<Category, 'id' | 'name' | 'description'>[];
  warehouses: Omit<Warehouse, 'itemCount' | 'utilizationPercentage'>[];
  suppliers: Omit<Supplier, 'activeOrderCount'>[];
  orders: Order[];
  movements: Movement[];
  /** Numbered writes that were done, with their answers' ids, and which movements were taken back. */
  requests: { key: string; what: string; id: number }[];
  undone: number[];
}

const KEY = 'logistics-sample-copy';
/** Raised when a saved copy of the last version could not be read any more. */
const VERSION = 3;
const EVENTS_KEY = 'logistics-sample-events';
const LASTS_MS = 4 * 60 * 60 * 1000;
const NEXT: Record<string, string[]> = {
  Pending: ['Approved', 'Cancelled'], Approved: ['Shipped', 'Cancelled'], Shipped: ['Delivered', 'Cancelled'], Delivered: [], Cancelled: [],
};

const stamp = (ms = Date.now()) => new Date(ms).toISOString().slice(0, -1);

/** A new copy dates its history back from the moment it starts, so the saved one is moved up to now. */
function newCopy(): Copy {
  const later = Date.now() - Date.parse(guest.capturedAt);
  const from: typeof guest = JSON.parse(
    JSON.stringify(guest),
    (key, value) => (['createdAt', 'updatedAt', 'orderDate', 'timestamp'].includes(key) ? stamp(Date.parse(`${value.slice(0, 23)}Z`) + later) : value),
  );
  const named = (rows: { id: number; name: string }[], name: string) => rows.find((row) => row.name === name)!.id;
  const withSku = (sku: string) => from.items.find((item) => item.sku === sku)!.id;
  return {
    version: VERSION,
    startedAt: Date.now(),
    nextId: 1000,
    items: from.items.map(({ categoryName, warehouseName, ...item }) => ({ ...item, categoryId: named(from.categories, categoryName), warehouseId: named(from.warehouses, warehouseName) })),
    categories: from.categories.map(({ id, name, description }) => ({ id, name, description })),
    warehouses: from.warehouses.map(({ id, name, address, capacity, isActive }) => ({ id, name, address, capacity, isActive })),
    suppliers: from.suppliers.map(({ id, name, contactEmail, phone, address }) => ({ id, name, contactEmail, phone, address })),
    orders: from.orders.map(({ id, orderDate, status, totalAmount, supplierName, items }) => ({
      id, orderDate, totalAmount, status: status as PurchaseOrder['status'], supplierId: named(from.suppliers, supplierName),
      items: items.map((line) => ({ id: line.id, itemId: withSku(line.itemSKU), quantity: line.quantity, unitPrice: line.unitPrice })),
    })),
    movements: from.movements.map(({ id, type, quantity, reason, timestamp, itemSKU }) => ({
      id, quantity, reason, timestamp, type: type as StockMovement['type'], movementReasonCode: null, itemId: withSku(itemSKU),
    })),
    requests: [],
    undone: [],
  };
}

function load(): Copy {
  try {
    const copy = JSON.parse(localStorage.getItem(KEY) ?? '') as Copy;
    if (copy.version === VERSION && Date.now() - copy.startedAt < LASTS_MS) return copy;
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

/** What the API answers when it refuses: the reason as plain text, or a list of the fields that are wrong. Nothing is saved then. */
class Refused extends Error {
  status: number;
  data: unknown;
  constructor(status: number, data: unknown) {
    super(typeof data === 'string' ? data : 'Refused');
    this.status = status;
    this.data = data;
  }
}
const refuse = (reason: string): never => { throw new Refused(400, reason); };

type Body = Record<string, unknown>;
type Rule = (value: unknown) => string | false;
const MOST = 2_147_483_647;
const missing = (value: unknown) => value === undefined || value === null;

// The attributes on the request classes in src/LogisticsAPI/DTOs. Only `required` minds a value that is left out.
const required: Rule = (v) => (missing(v) || (typeof v === 'string' && !v.trim())) && 'is required.';
const whole = (least: number): Rule => (v) => !missing(v) && !(Number.isInteger(v) && (v as number) >= least && (v as number) <= MOST) && `must be a whole number between ${least} and ${MOST}.`;
const id: Rule = (v) => !missing(v) && !Number.isInteger(v) && 'must be an id.';
const amount = (least: number): Rule => (v) => !missing(v) && !(typeof v === 'number' && Number.isFinite(v) && v >= least) && `must be ${least} or more.`;
const text = (most: number): Rule => (v) => !missing(v) && !(typeof v === 'string' && v.length <= most) && `must be text of at most ${most} characters.`;
const email: Rule = (v) => !missing(v) && !/^[^@\r\n]+@[^@\r\n]+$/.test(String(v)) && 'is not a valid e-mail address.';
const phone: Rule = (v) => !missing(v) && !/^[\s\d+().-]*\d[\s\d().-]*(\s*(ext\.?|x)\s*\d+)?$/i.test(String(v)) && 'is not a valid phone number.';

/** Every field is looked at before anything changes. */
function check(body: Body, fields: Record<string, Rule[]>) {
  const errors = Object.fromEntries(Object.entries(fields)
    .map(([key, rules]) => {
      const name = key === 'sku' ? 'SKU' : key[0].toUpperCase() + key.slice(1);
      return [name, rules.map((rule) => rule(body[key])).filter(Boolean).map((problem) => `The field ${name} ${problem}`)];
    })
    .filter(([, problems]) => problems.length));
  if (Object.keys(errors).length) throw new Refused(400, { title: 'One or more validation errors occurred.', status: 400, errors });
}

const ITEM: Record<string, Rule[]> = {
  name: [text(200)], description: [text(1000)], quantity: [whole(0)], location: [text(100)], unitPrice: [amount(0)], categoryId: [id], warehouseId: [id], reorderLevel: [whole(0)],
  lotNumber: [text(100)], serialNumber: [text(100)], unitOfMeasure: [text(20)], warehouseZone: [text(50)], currencyCode: [text(10)],
};
const NEW_ITEM: Record<string, Rule[]> = { ...ITEM, sku: [required, text(50)], name: [required, text(200)] };
/** What an edit can change. The SKU stays. */
const EDITABLE = [...Object.keys(ITEM), 'expiryDate'];
const MOVEMENT: Record<string, Rule[]> = {
  inventoryItemId: [required, id], type: [required, (v) => !missing(v) && !['IN', 'OUT', 'ADJUSTMENT'].includes(String(v)) && 'must be IN, OUT, or ADJUSTMENT.'], quantity: [required, whole(1)], reason: [text(500)], movementReasonCode: [text(50)],
};
const TRANSFER: Record<string, Rule[]> = { sourceWarehouseId: [required, id], destinationWarehouseId: [required, id], inventoryItemId: [required, id], quantity: [required, whole(1)], reason: [text(500)] };
const NEW_ORDER: Record<string, Rule[]> = { supplierId: [required, id], items: [(v) => !(Array.isArray(v) && v.length) && 'must have at least one line.'] };
const LINE: Record<string, Rule[]> = { inventoryItemId: [required, id], quantity: [required, whole(1)], unitPrice: [required, amount(0.01)] };
const CATEGORY: Record<string, Rule[]> = { name: [required, text(100)], description: [text(500)] };
const WAREHOUSE: Record<string, Rule[]> = { name: [required, text(100)], address: [text(500)], capacity: [whole(0)] };
const SUPPLIER: Record<string, Rule[]> = { name: [required, text(100)], contactEmail: [email], phone: [phone], address: [text(500)] };

const byDate = <T>(rows: T[], date: (row: T) => string) => [...rows].sort((a, b) => date(b).localeCompare(date(a)));
const isLow = (item: Item) => item.quantity <= item.reorderLevel;
const isOpen = (order: Order) => ['Pending', 'Approved', 'Shipped'].includes(order.status);
const sum = <T>(rows: T[], of: (row: T) => number) => rows.reduce((total, row) => total + of(row), 0);
const cents = (value: number) => Math.round(value * 100) / 100;
const tenth = (value: number) => Math.round(value * 10) / 10;
const byId = <T extends { id: number }>(rows: T[], key: unknown) => rows.find((row) => row.id === Number(key));

// Rows as the API sends them, with names in place of ids.
const itemView = (copy: Copy, { categoryId, warehouseId, ...item }: Item) => ({
  ...item, categoryName: byId(copy.categories, categoryId)?.name ?? null, warehouseName: byId(copy.warehouses, warehouseId)?.name ?? null,
});
const goods = (copy: Copy, itemId: number) => { const item = byId(copy.items, itemId); return { itemName: item?.name ?? 'Unknown', itemSKU: item?.sku ?? 'Unknown' }; };
const movementView = (copy: Copy, { itemId, ...movement }: Movement) => ({ ...movement, ...goods(copy, itemId) });
const orderView = (copy: Copy, { id: orderId, orderDate, status, totalAmount, supplierId, items }: Order) => ({
  id: orderId, orderDate, status, totalAmount, supplierName: byId(copy.suppliers, supplierId)?.name ?? 'Unknown',
  items: items.map(({ itemId, ...line }) => ({ ...line, ...goods(copy, itemId), lineTotal: cents(line.quantity * line.unitPrice) })),
});
const stockIn = (copy: Copy, warehouseId: number) => copy.items.filter((i) => i.warehouseId === warehouseId);
const fullness = (copy: Copy, { id: warehouseId, capacity }: { id: number; capacity: number }) =>
  (capacity > 0 ? tenth((sum(stockIn(copy, warehouseId), (i) => i.quantity) / capacity) * 100) : 0);
const warehouseView = (copy: Copy, warehouse: Copy['warehouses'][number]) => ({ ...warehouse, itemCount: stockIn(copy, warehouse.id).length, utilizationPercentage: fullness(copy, warehouse) });
const categoryView = (copy: Copy, category: Copy['categories'][number]) => ({ ...category, itemCount: copy.items.filter((i) => i.categoryId === category.id).length });
const supplierView = (copy: Copy, supplier: Copy['suppliers'][number]) => ({ ...supplier, activeOrderCount: copy.orders.filter((o) => o.supplierId === supplier.id && isOpen(o)).length });

function report(copy: Copy, name: string) {
  if (name === 'low-stock') {
    return copy.items.filter(isLow).sort((a, b) => a.quantity - b.quantity).map((i) => itemView(copy, i)).map((i) => ({
      itemId: i.id, sku: i.sku, name: i.name, currentQuantity: i.quantity, reorderLevel: i.reorderLevel, categoryName: i.categoryName, warehouseName: i.warehouseName,
    }));
  }
  const value = (rows: Item[]) => cents(sum(rows, (i) => i.quantity * i.unitPrice));
  if (name === 'total-value') return { totalValue: value(copy.items) };
  const split = (label: string, key: 'categoryId' | 'warehouseId', places: { id: number; name: string }[], none: string) => [...places, { id: null, name: none }]
    .map((place) => ({ place, rows: copy.items.filter((i) => i[key] === place.id) }))
    .filter(({ rows }) => rows.length)
    .map(({ place, rows }) => ({ [label]: place.name, itemCount: rows.length, totalValue: value(rows) }));
  return {
    totalItems: copy.items.length,
    totalQuantity: sum(copy.items, (i) => i.quantity),
    totalValue: value(copy.items),
    categoryBreakdown: split('categoryName', 'categoryId', copy.categories, 'Uncategorized'),
    warehouseBreakdown: split('warehouseName', 'warehouseId', copy.warehouses, 'Unassigned'),
  };
}

function performance(copy: Copy, supplierId: number): SupplierPerformance {
  const mine = copy.orders.filter((o) => o.supplierId === supplierId);
  const done = mine.filter((o) => o.status === 'Delivered');
  const saved = (guest.performance as Record<string, SupplierPerformance>)[supplierId];
  const before = done.filter((o) => !o.deliveredDate).length; // Delivered before the copy started, so only their average is known.
  const days = sum(done, (o) => (o.deliveredDate ? (Date.parse(o.deliveredDate) - Date.parse(o.orderDate)) / 86_400_000 : 0)) + before * (saved?.averageLeadTimeDays ?? 0);
  return {
    onTimeDeliveryRate: saved?.onTimeDeliveryRate ?? null, // New orders have no expected date.
    averageLeadTimeDays: done.length ? tenth(days / done.length) : null,
    totalOrders: mine.length, completedOrders: done.length, totalSpend: cents(sum(done, (o) => o.totalAmount)),
  };
}

type Emit = (event: string) => void;

function record(copy: Copy, item: Item, type: StockMovement['type'], quantity: number, reason: string | null, code: string | null = null) {
  item.updatedAt = stamp();
  const movement: Movement = { id: copy.nextId++, itemId: item.id, type, quantity, reason, timestamp: item.updatedAt, movementReasonCode: code };
  copy.movements.push(movement);
  return movement;
}

/** As OnlyOnce in the API: a number that is known gets what came of it the first time. */
function once<T extends { id: number }>(copy: Copy, body: Body, what: string, known: (id: number) => T, work: () => T): T {
  const done = copy.requests.find((r) => r.key === body.requestId);
  if (done) return done.what === what ? known(done.id) : refuse('This request number was already used for something else.');
  const answer = work();
  if (body.requestId) copy.requests.push({ key: String(body.requestId), what, id: answer.id });
  return answer;
}

/** Only stock that was taken out can be put back, and only once. */
function reverse(copy: Copy, movement: Movement, body: Body, emit: Emit) {
  if (movement.type !== 'OUT' || copy.movements.some((m) => m.itemId === movement.itemId && m.timestamp === movement.timestamp && m.type === 'IN')) refuse('Only stock that was taken out can be put back.');
  return once(copy, body, `undo of movement ${movement.id}`, (id) => movementView(copy, byId(copy.movements, id)!), () => {
    if (copy.undone.includes(movement.id)) throw new Refused(409, 'This was already undone.');
    copy.undone.push(movement.id);
    return moveStock(copy, { inventoryItemId: movement.itemId, type: 'IN', quantity: movement.quantity, reason: `Undone: movement ${movement.id}` }, emit);
  });
}

/** The rules of StockMovementService, in the same order. */
function moveStock(copy: Copy, body: Body, emit: Emit) {
  check(body, MOVEMENT);
  const { inventoryItemId, type, quantity, reason, movementReasonCode, expectedStock } = body as { expectedStock?: number; inventoryItemId: number; type: StockMovement['type']; quantity: number; reason?: string; movementReasonCode?: string };
  const item = byId(copy.items, inventoryItemId) ?? refuse('Inventory item not found.');
  if (!missing(expectedStock) && item.quantity !== expectedStock) refuse(`The stock has changed to ${item.quantity} meanwhile, so nothing was saved.`);
  if (type === 'OUT' && item.quantity < quantity) refuse(`Insufficient stock. Available: ${item.quantity}, Requested: ${quantity}`);
  if (type === 'IN' && item.quantity + quantity > MOST) refuse('Receipt exceeds the maximum stock quantity.');
  item.quantity = type === 'IN' ? item.quantity + quantity : type === 'OUT' ? item.quantity - quantity : quantity;
  const movement = record(copy, item, type, quantity, reason ?? null, movementReasonCode ?? null);
  emit('StockMovementCreated');
  emit('InventoryUpdated');
  if (isLow(item)) emit('LowStockAlert');
  return movementView(copy, movement);
}

/** A SKU has one place, so a transfer moves all of it. */
function transfer(copy: Copy, body: Body, emit: Emit) {
  check(body, TRANSFER);
  const asked = body as { sourceWarehouseId: number; destinationWarehouseId: number; inventoryItemId: number; quantity: number; reason?: string };
  if (asked.sourceWarehouseId === asked.destinationWarehouseId) refuse('Source and destination warehouses must be different.');
  const source = byId(copy.warehouses, asked.sourceWarehouseId) ?? refuse('Source warehouse not found.');
  const destination = byId(copy.warehouses, asked.destinationWarehouseId) ?? refuse('Destination warehouse not found.');
  const item = byId(copy.items, asked.inventoryItemId) ?? refuse('Inventory item not found.');
  if (item.warehouseId !== source.id) refuse(`Item '${item.name}' is not located in the source warehouse.`);
  if (item.quantity < asked.quantity) refuse(`Insufficient stock. Available: ${item.quantity}, Requested: ${asked.quantity}`);
  if (item.quantity !== asked.quantity) refuse(`An item can only be stored in one warehouse. Transfer the full quantity (${item.quantity}).`);
  const reason = asked.reason ?? `Inter-warehouse transfer from ${source.name} to ${destination.name}`;
  const because = (prefix: string) => (prefix.length + reason.length <= 500 ? prefix + reason : reason);
  Object.assign(item, { warehouseId: destination.id, warehouseZone: null, location: null });
  const out = record(copy, item, 'OUT', asked.quantity, because(`Transfer OUT to ${destination.name} - `));
  const into = record(copy, item, 'IN', asked.quantity, because(`Transfer IN from ${source.name} - `));
  ['StockMovementCreated', 'StockMovementCreated', 'InventoryUpdated'].forEach(emit);
  if (isLow(item)) emit('LowStockAlert');
  return { outMovement: movementView(copy, out), inMovement: movementView(copy, into) };
}

function createOrder(copy: Copy, body: Body, emit: Emit) {
  check(body, NEW_ORDER);
  const { supplierId, items } = body as { supplierId: number; items: { inventoryItemId: number; quantity: number; unitPrice: number }[] };
  items.forEach((line) => check(line, LINE));
  if (!byId(copy.suppliers, supplierId)) refuse('Supplier not found.');
  items.forEach((line) => { if (!byId(copy.items, line.inventoryItemId)) refuse(`Inventory item with ID ${line.inventoryItemId} not found.`); });
  const order: Order = {
    id: copy.nextOrderId ?? Math.max(0, ...copy.orders.map((o) => o.id)) + 1, supplierId, orderDate: stamp(), status: 'Pending', totalAmount: cents(sum(items, (l) => l.quantity * l.unitPrice)),
    items: items.map((line) => ({ id: copy.nextId++, itemId: line.inventoryItemId, quantity: line.quantity, unitPrice: line.unitPrice })),
  };
  copy.nextOrderId = order.id + 1;
  copy.orders.push(order);
  emit('PurchaseOrderUpdated');
  return orderView(copy, order);
}

function advanceOrder(copy: Copy, order: Order, status: PurchaseOrder['status'], emit: Emit) {
  if (!Object.hasOwn(NEXT, String(status))) check({ status: null }, { status: [required] });
  if (!NEXT[order.status].includes(status)) refuse(`Cannot transition from '${order.status}' to '${status}'.`);
  if (status === 'Delivered') {
    // Every line must fit before the first one is put on the shelf. Two lines can be for the same product.
    const after = new Map<number, number>();
    for (const line of order.items) {
      const total = (after.get(line.itemId) ?? byId(copy.items, line.itemId)?.quantity ?? 0) + line.quantity;
      if (total > MOST) refuse('Delivery exceeds the maximum stock quantity.');
      after.set(line.itemId, total);
    }
    order.deliveredDate = stamp();
  }
  order.status = status;
  emit('PurchaseOrderUpdated');
  if (status === 'Delivered') {
    for (const line of order.items) {
      const item = byId(copy.items, line.itemId)!; // An item that was ordered cannot be deleted.
      item.quantity += line.quantity;
      record(copy, item, 'IN', line.quantity, `PO-${String(order.id).padStart(4, '0')} received`);
      emit('InventoryUpdated');
    }
  }
  return orderView(copy, order);
}

function answer(copy: Copy, method: string, url: string, params: Body, body: Body, emit: Emit): unknown {
  const [, , area, key, part] = url.split('/');
  const read = method === 'get';
  const find = <T extends { id: number }>(rows: T[], wanted: unknown = key) => byId(rows, wanted) ?? (() => { throw new Refused(404, ''); })();
  const remove = <T extends { id: number }>(rows: T[], row: T) => { rows.splice(rows.indexOf(row), 1); return null; };
  const known = ({ categoryId, warehouseId }: Body) => {
    if (!missing(categoryId) && !byId(copy.categories, categoryId)) refuse('Category not found.');
    if (!missing(warehouseId) && !byId(copy.warehouses, warehouseId)) refuse('Warehouse not found.');
  };

  switch (area) {
    case 'health': return {};
    case 'auth':
      if (key === 'guest') return { token: 'sample', tenantId: 1 };
      throw new Refused(401, 'Signing in needs the live server. This is saved sample data.');

    case 'inventory': {
      if (method === 'post') {
        check(body, NEW_ITEM);
        const sku = String(body.sku).trimEnd();
        if (copy.items.some((i) => i.sku.toLowerCase() === sku.toLowerCase())) refuse(`An item with SKU '${sku}' already exists.`);
        known(body);
        const given = Object.fromEntries(EDITABLE.filter((name) => !missing(body[name])).map((name) => [name, body[name]]));
        const item = {
          description: null, quantity: 0, unitPrice: 0, reorderLevel: 10, categoryId: null, warehouseId: null, location: null, lotNumber: null, serialNumber: null, expiryDate: null,
          unitOfMeasure: 'EA', warehouseZone: null, currencyCode: 'USD', ...given, sku, id: copy.nextId++, createdAt: stamp(), updatedAt: stamp(),
        } as unknown as Item;
        copy.items.push(item);
        emit('InventoryUpdated');
        if (isLow(item)) emit('LowStockAlert');
        return itemView(copy, item);
      }
      if (!key) {
        const term = String(params.search ?? '').toLowerCase();
        const page = Number(params.page ?? 1);
        const pageSize = Number(params.pageSize ?? 20);
        if (page < 1 || pageSize < 1 || pageSize > 100) throw new Refused(400, { error: page < 1 ? 'Page must be greater than or equal to 1.' : 'PageSize must be between 1 and 100.' });
        const rows = copy.items
          .filter((i) => !term || `${i.name}\n${i.sku}`.toLowerCase().includes(term))
          .sort((a, b) => a.name.localeCompare(b.name, 'en'));
        return { items: rows.slice((page - 1) * pageSize, page * pageSize).map((i) => itemView(copy, i)), totalCount: rows.length, page, pageSize, totalPages: Math.ceil(rows.length / pageSize) };
      }
      if (key === 'low-stock') return copy.items.filter((i) => i.quantity <= Number(params.threshold ?? 10)).map((i) => itemView(copy, i));
      const item = find(copy.items);
      if (read) return itemView(copy, item);
      if (method === 'delete') {
        if (copy.movements.some((m) => m.itemId === item.id) || copy.orders.some((o) => o.items.some((l) => l.itemId === item.id))) {
          refuse('Cannot delete an item that has stock movements or purchase orders.');
        }
        emit('InventoryUpdated');
        return remove(copy.items, item);
      }
      check(body, { ...ITEM, expectedQuantity: [id] });
      if (!missing(body.expectedQuantity) && body.expectedQuantity !== item.quantity) throw new Refused(409, 'The record changed while you were editing. Reload and try again.');
      known(body);
      const counted = item.quantity;
      for (const name of EDITABLE) if (!missing(body[name])) Object.assign(item, { [name]: body[name] });
      item.updatedAt = stamp();
      if (item.quantity !== counted) record(copy, item, 'ADJUSTMENT', item.quantity, 'Quantity edited on the item');
      emit('InventoryUpdated');
      if (isLow(item)) emit('LowStockAlert');
      return itemView(copy, item);
    }

    case 'stockmovement': {
      if (method === 'post' && part === 'reverse') return reverse(copy, find(copy.movements), body, emit);
      if (method === 'post') {
        return key === 'transfer' ? transfer(copy, body, emit)
          : once(copy, body, `${body.type} ${body.quantity} of item ${body.inventoryItemId}`, (id) => movementView(copy, byId(copy.movements, id)!), () => moveStock(copy, body, emit));
      }
      const itemId = key === 'item' ? part : params.itemId;
      const rows = byDate(copy.movements, (m) => m.timestamp).filter((m) => (missing(itemId) || m.itemId === Number(itemId)) && (!params.type || m.type === params.type));
      return (key === 'item' ? rows : rows.slice(0, Number(params.limit ?? 50))).map((m) => movementView(copy, m));
    }

    case 'purchaseorder': {
      if (method === 'post') return once(copy, body, `order from supplier ${body.supplierId}, lines ${JSON.stringify(body.items)}`, (id) => orderView(copy, byId(copy.orders, id) ?? refuse('This order was already placed and has since been deleted.')), () => createOrder(copy, body, emit));
      if (!key) return byDate(copy.orders, (o) => o.orderDate).filter((o) => !params.status || o.status === params.status).map((o) => orderView(copy, o));
      const order = find(copy.orders);
      if (method === 'delete') return order.status === 'Delivered' ? refuse('Cannot delete a delivered order.') : remove(copy.orders, order);
      return part === 'status' && !read
        ? once(copy, body, `order ${order.id} ${body.status}`, () => orderView(copy, order), () => advanceOrder(copy, order, body.status as PurchaseOrder['status'], emit))
        : orderView(copy, order);
    }

    case 'report': return report(copy, key);
    case 'warehouse': {
      if (read && !key) return copy.warehouses.map((w) => warehouseView(copy, w));
      if (read && part === 'utilization') {
        const { id: warehouseId, name, capacity } = find(copy.warehouses);
        const currentStock = sum(stockIn(copy, warehouseId), (i) => i.quantity);
        return { warehouseId, warehouseName: name, capacity, currentStock, utilizationPercentage: fullness(copy, { id: warehouseId, capacity }), availableCapacity: Math.max(0, capacity - currentStock) };
      }
      if (read) return warehouseView(copy, find(copy.warehouses));
      const fields = () => { check(body, WAREHOUSE); return { name: String(body.name), address: (body.address ?? null) as string, capacity: Number(body.capacity ?? 0) }; };
      if (method === 'post') {
        const added = { ...fields(), id: copy.nextId++, isActive: true };
        copy.warehouses.push(added);
        return warehouseView(copy, added);
      }
      const warehouse = find(copy.warehouses);
      if (method === 'delete') return stockIn(copy, warehouse.id).length ? refuse('Cannot delete warehouse with associated inventory items.') : remove(copy.warehouses, warehouse);
      return warehouseView(copy, Object.assign(warehouse, fields()));
    }
    case 'category': {
      if (read) return key ? categoryView(copy, find(copy.categories)) : copy.categories.map((c) => categoryView(copy, c));
      const category = method === 'post' ? undefined : find(copy.categories);
      if (category && method === 'delete') return categoryView(copy, category).itemCount ? refuse('Cannot delete category with associated inventory items.') : remove(copy.categories, category);
      check(body, CATEGORY);
      const fields = { name: String(body.name), description: (body.description ?? null) as string };
      if (copy.categories.some((c) => c.name === fields.name && c !== category)) refuse(`A category named '${fields.name}' already exists.`);
      if (category) return categoryView(copy, Object.assign(category, fields));
      const added = { ...fields, id: copy.nextId++ };
      copy.categories.push(added);
      return categoryView(copy, added);
    }
    case 'supplier': {
      if (read && !key) return copy.suppliers.map((s) => supplierView(copy, s));
      if (read) return part === 'performance' ? performance(copy, find(copy.suppliers).id) : supplierView(copy, find(copy.suppliers));
      const supplier = method === 'post' ? undefined : find(copy.suppliers);
      if (supplier && method === 'delete') {
        if (supplierView(copy, supplier).activeOrderCount) refuse('Cannot delete supplier with active purchase orders.');
        if (copy.orders.some((o) => o.supplierId === supplier.id)) refuse('Cannot delete a supplier that has past purchase orders.');
        return remove(copy.suppliers, supplier);
      }
      check(body, SUPPLIER);
      const fields = Object.fromEntries(Object.keys(SUPPLIER).map((name) => [name, body[name] ?? null])) as Omit<Supplier, 'id' | 'activeOrderCount'>;
      if (supplier) return supplierView(copy, Object.assign(supplier, fields));
      const added = { ...fields, id: copy.nextId++ };
      copy.suppliers.push(added);
      return supplierView(copy, added);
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
    throw new AxiosError(error.message, undefined, config, {}, reply(error.status, error.data));
  }
};
