import client from './client';
import { sendOnce } from './sendOnce';
import type { PurchaseOrder, PurchaseOrderStatus } from '../types';

export async function getPurchaseOrders(status?: PurchaseOrderStatus) {
  const params = status ? { status } : {};
  const { data } = await client.get<PurchaseOrder[]>('/api/purchaseorder', { params });
  return data;
}

export async function getPurchaseOrder(id: number) {
  const { data } = await client.get<PurchaseOrder>(`/api/purchaseorder/${id}`);
  return data;
}

export const createPurchaseOrder = (order: { supplierId: number; items: { inventoryItemId: number; quantity: number; unitPrice: number }[] }) => sendOnce(async (requestId) => {
  const { data } = await client.post<PurchaseOrder>('/api/purchaseorder', { ...order, requestId });
  return data;
});

export const updatePurchaseOrderStatus = (id: number, status: PurchaseOrderStatus) => sendOnce(async (requestId) => {
  const { data } = await client.put<PurchaseOrder>(`/api/purchaseorder/${id}/status`, { status, requestId });
  return data;
});

export async function deletePurchaseOrder(id: number) {
  await client.delete(`/api/purchaseorder/${id}`);
}
