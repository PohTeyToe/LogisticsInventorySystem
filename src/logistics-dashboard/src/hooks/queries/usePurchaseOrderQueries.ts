import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getPurchaseOrders, getPurchaseOrder, createPurchaseOrder, updatePurchaseOrderStatus, deletePurchaseOrder } from '../../api/purchaseOrders';
import type { PurchaseOrder, PurchaseOrderStatus } from '../../types';
import { checkedList, invalidateStock, stockWrite } from './stockWrites';

export const purchaseOrderKeys = {
  all: ['purchaseOrders'] as const,
  lists: () => [...purchaseOrderKeys.all, 'list'] as const,
  list: (status?: PurchaseOrderStatus) => [...purchaseOrderKeys.lists(), status] as const,
  details: () => [...purchaseOrderKeys.all, 'detail'] as const,
  detail: (id: number) => [...purchaseOrderKeys.details(), id] as const,
};

export function usePurchaseOrdersList(status?: PurchaseOrderStatus) {
  return useQuery({
    queryKey: purchaseOrderKeys.list(status),
    queryFn: () => getPurchaseOrders(status),
    ...checkedList,
  });
}

export function usePurchaseOrder(id: number) {
  return useQuery({
    queryKey: purchaseOrderKeys.detail(id),
    queryFn: () => getPurchaseOrder(id),
    enabled: id > 0,
  });
}

/** Reads the orders again. A read that is still running may be older than the write, so its answer is dropped. */
export function refreshOrders(queryClient: QueryClient) {
  void queryClient.cancelQueries({ queryKey: purchaseOrderKeys.all });
  void queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
}

/**
 * Puts an order as the API has just returned it in every list that is loaded. The next read can take a while, and until
 * then the page would offer the same step again.
 */
function showOrder(queryClient: QueryClient, order: PurchaseOrder | undefined) {
  if (!order?.id || !order.status) return;
  void queryClient.cancelQueries({ queryKey: purchaseOrderKeys.all });
  for (const [key, list] of queryClient.getQueriesData<PurchaseOrder[]>({ queryKey: purchaseOrderKeys.lists() })) {
    if (!list) continue;
    const status = key[2] as PurchaseOrderStatus | undefined;
    const fits = !status || status === order.status;
    const known = list.some((row) => row.id === order.id);
    queryClient.setQueryData(key, known ? list.flatMap((row) => (row.id !== order.id ? [row] : fits ? [order] : [])) : fits ? [order, ...list] : list);
  }
  queryClient.setQueryData(purchaseOrderKeys.detail(order.id), order);
}

export function useCreatePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (order: Parameters<typeof createPurchaseOrder>[0]) => createPurchaseOrder(order),
    onSuccess: (order) => { showOrder(queryClient, order); },
    onSettled: () => refreshOrders(queryClient), // After a failure too: a lost reply does not prove that nothing was saved.
  });
}

/** Identifies status writes, so that a page opened during one knows about it. */
export const orderStatusWrite = { mutationKey: ['purchaseOrderStatus'] };

export function useUpdatePurchaseOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: PurchaseOrderStatus }) => updatePurchaseOrderStatus(id, status),
    ...orderStatusWrite,
    ...stockWrite(queryClient),
    onSuccess: (order) => { showOrder(queryClient, order); },
    onSettled: () => {
      refreshOrders(queryClient);
      invalidateStock(queryClient); // A delivery adds its items to stock.
    },
  });
}

export function useDeletePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deletePurchaseOrder(id),
    onSuccess: () => refreshOrders(queryClient),
  });
}
