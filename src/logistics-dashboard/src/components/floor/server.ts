import type { QueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { getInventoryItem } from '../../api/inventory';
import { getPurchaseOrder, getPurchaseOrders } from '../../api/purchaseOrders';
import { createStockMovement, getItemMovementHistory } from '../../api/stockMovements';
import type { PurchaseOrder, PurchaseOrderStatus, StockMovement } from '../../types';
import { describeWriteError, isUnconfirmed } from '../../utils/writeError';
import { NEXT_STATUS, UNCONFIRMED } from './orders';

/**
 * Everything that the floor writes goes through here. When a write fails or gets no answer, the server is asked how it is
 * now, and only then is there a sentence about it. Nothing here goes by what the page believed.
 */
type Move = (step: { id: number; status: PurchaseOrderStatus }) => Promise<unknown>;

/** The newest that this page has heard of. What the server has beyond it is new. Nothing when no list was read yet. */
export function newest(queryClient: QueryClient, list: readonly unknown[]): number | undefined {
  const lists = queryClient.getQueriesData<{ id: number }[]>({ queryKey: list }).flatMap(([, rows]) => (rows ? [rows] : []));
  return lists.length ? Math.max(0, ...lists.flat().map((row) => row.id)) : undefined;
}
/** The one new row that says exactly this, or `null` when there is none. Nothing when there is no telling. */
function mine<T extends { id: number }>(rows: T[], after: number | undefined, same: (row: T) => boolean): T | null | undefined {
  if (after === undefined) return undefined;
  const found = rows.filter((row) => row.id > after && same(row));
  return found.length > 1 ? undefined : found[0] ?? null;
}

/** `stock` is what the server has, when it had to be asked. */
export type Moved = { movement: StockMovement; stock?: number } | { problem: string; stock?: number; /** It may be tried again. */ refused?: boolean };

/** One movement of stock. */
export async function moveStock(asked: Parameters<typeof createStockMovement>[0] & { reason: string }, after: number | undefined, words: { refused: string; not: string }): Promise<Moved> {
  try {
    return { movement: await createStockMovement(asked) };
  } catch (e) {
    if (!isUnconfirmed(e)) return { problem: describeWriteError(e, words.refused, ''), refused: true };
  }
  try {
    const [history, { quantity: stock }] = await Promise.all([getItemMovementHistory(asked.inventoryItemId), getInventoryItem(asked.inventoryItemId)]);
    const movement = mine(history, after, (m) => m.type === asked.type && m.quantity === asked.quantity && m.reason === asked.reason);
    if (movement) return { movement, stock };
    if (movement === null) return { problem: `The server did not answer, and ${words.not}. ${stock.toLocaleString()} in stock.`, stock };
  } catch { /* It does not answer this either. */ }
  return { problem: 'No answer from the server. Check the stock movements before you do it again.' };
}

/** Places an order for one product, or throws the sentence about why not. */
export async function placeOrder(send: () => Promise<PurchaseOrder>, after: number | undefined, sku: string, units: number): Promise<PurchaseOrder> {
  let error: unknown;
  try { return await send(); } catch (e) { error = e; }
  if (!isUnconfirmed(error)) throw new Error(describeWriteError(error, 'Not ordered.', ''));
  const orders = await getPurchaseOrders().catch(() => []);
  const order = orders.length ? mine(orders, after, ({ items }) => items.length === 1 && items[0].itemSku === sku && items[0].quantity === units) : undefined;
  if (order) return order;
  throw new Error(order === null ? 'The server did not answer, and nothing was ordered.' : UNCONFIRMED);
}

/** How the order is at this moment. Nothing when there is no answer. */
const ask = (id: number): Promise<PurchaseOrderStatus | 'Deleted' | undefined> => getPurchaseOrder(id).then(({ status }) => status, (e) => (isAxiosError(e) && e.response?.status === 404 ? 'Deleted' : undefined));

/** What went wrong, or nothing when the order is cancelled. */
export async function cancelOrder(id: number, move: Move): Promise<string> {
  try {
    await move({ id, status: 'Cancelled' });
    return '';
  } catch (e) {
    const now = await ask(id);
    if (now === 'Cancelled' || now === 'Deleted') return '';
    if (!now) return UNCONFIRMED;
    if (now === 'Delivered') return 'The order is already delivered, so it was not cancelled.';
    return isUnconfirmed(e) ? 'The server did not answer, and the order is not cancelled.' : describeWriteError(e, 'The order was not cancelled.', '');
  }
}

/** Takes an order through all the steps that are left, from where the server says it is, and says how far it came. */
export async function bringOrder(id: number, move: Move, onLast: () => void): Promise<{ status?: PurchaseOrderStatus | 'Deleted'; problem?: string; /** This page has seen its last step itself. */ seen?: boolean }> {
  let seen = false;
  let status = await ask(id);
  for (;;) {
    if (!status) return { problem: UNCONFIRMED };
    if (status === 'Deleted' || status === 'Cancelled') return { status, problem: `The order was ${status.toLowerCase()} somewhere else, so nothing comes.` };
    const next: PurchaseOrderStatus | undefined = NEXT_STATUS[status];
    if (!next) return { status, seen };
    if (next === 'Delivered') onLast();
    try {
      await move({ id, status: next });
      status = next;
      seen = true;
    } catch (e) {
      const now = await ask(id); // It may have gone through all the same, or somebody else has done it.
      if (now === status) return { status, problem: `The order is ${status === 'Pending' ? 'still pending' : `${status.toLowerCase()} so far`}. ${describeWriteError(e, 'The server refused the next step.', 'The next step did not go through.')}` };
      status = now;
      seen = false;
    }
  }
}
