import client from './client';
import { sendOnce } from './sendOnce';
import type { StockMovement, StockMovementType } from '../types';

export async function getStockMovements(params?: { itemId?: number; type?: StockMovementType; limit?: number }) {
  const { data } = await client.get<StockMovement[]>('/api/stockmovement', { params });
  return data;
}

/** With `expectedStock`, the API refuses it when the stock is another one than the user saw. */
export const createStockMovement = (movement: { inventoryItemId: number; type: StockMovementType; quantity: number; reason?: string; expectedStock?: number }, number?: string) => sendOnce(async (requestId) => {
  const { data } = await client.post<StockMovement>('/api/stockmovement', { ...movement, requestId });
  return data;
}, number);

/** Puts back what this movement has taken out. The API does that once, whoever asks for it. */
export const reverseStockMovement = (id: number, number?: string) => sendOnce(async (requestId) => {
  const { data } = await client.post<StockMovement>(`/api/stockmovement/${id}/reverse`, { requestId });
  return data;
}, number);

export async function getItemMovementHistory(itemId: number) {
  const { data } = await client.get<StockMovement[]>(`/api/stockmovement/item/${itemId}/history`);
  return data;
}

/** Moves the whole stock of an item. `quantity` is the stock that the user saw: the API refuses a transfer of any other number. */
export async function transferStock(transfer: { sourceWarehouseId: number; destinationWarehouseId: number; inventoryItemId: number; quantity: number }) {
  const { data } = await client.post<{ outMovement: StockMovement; inMovement: StockMovement }>('/api/stockmovement/transfer', transfer);
  return data;
}
