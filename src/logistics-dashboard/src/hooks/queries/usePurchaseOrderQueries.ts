import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getPurchaseOrders, getPurchaseOrder, createPurchaseOrder, updatePurchaseOrderStatus, deletePurchaseOrder } from '../../api/purchaseOrders';
import type { PurchaseOrder, PurchaseOrderStatus } from '../../types';
import { STOCK_VIEWS, checkedList, invalidateStock, markOwn, markPlaces, refreshSoon, showItems, stockWrite, writeAhead } from './stockWrites';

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
export function showOrder(queryClient: QueryClient, order: PurchaseOrder | undefined) {
  if (!order?.id || !order.status) return false;
  markOwn(queryClient, `order ${order.id} ${order.status}`);
  void queryClient.cancelQueries({ queryKey: purchaseOrderKeys.all });
  for (const [key, list] of queryClient.getQueriesData<PurchaseOrder[]>({ queryKey: purchaseOrderKeys.lists() })) {
    if (!list) continue;
    const status = key[2] as PurchaseOrderStatus | undefined;
    const fits = !status || status === order.status;
    const known = list.some((row) => row.id === order.id);
    queryClient.setQueryData(key, known ? list.flatMap((row) => (row.id !== order.id ? [row] : fits ? [order] : [])) : fits ? [order, ...list] : list);
  }
  queryClient.setQueryData(purchaseOrderKeys.detail(order.id), order);
  return true;
}

/** When a write to an order last got no answer, or was refused. */
const IN_DOUBT = ['order-in-doubt'];
/** Whether this list can still show an order as it was before such a write. */
export const listInDoubt = (queryClient: QueryClient, readAt: number) => (queryClient.getQueryData<number>(IN_DOUBT) ?? 0) >= readAt;

/**
 * After a write to an order. When the page already shows the answer, one read does for all steps of a burst. Without an
 * answer, it reads at once: a lost reply does not prove that nothing was saved.
 */
function settleOrder(queryClient: QueryClient, order: PurchaseOrder | undefined, movesStock: boolean) {
  const loading = queryClient.getQueriesData({ queryKey: purchaseOrderKeys.lists() }).some(([, list]) => list === undefined); // Stopped by the write.
  if (order?.id && !loading) {
    refreshSoon(queryClient, movesStock ? [...STOCK_VIEWS, 'purchaseOrders'] : ['purchaseOrders'], { own: true });
    if (movesStock) markPlaces(queryClient);
    return;
  }
  if (!order) queryClient.setQueryData(IN_DOUBT, Date.now());
  refreshOrders(queryClient);
  if (movesStock) invalidateStock(queryClient);
}

export function useCreatePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (order: Parameters<typeof createPurchaseOrder>[0]) => createPurchaseOrder(order),
    onSuccess: (order) => { showOrder(queryClient, order); },
    onSettled: (order) => settleOrder(queryClient, order, false),
  });
}

/** Identifies status writes, so that a page opened during one knows about it. */
export const orderStatusWrite = { mutationKey: ['purchaseOrderStatus'] };

export function useUpdatePurchaseOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    // A delivery changes the stock, so no count is read while one is on its way.
    mutationFn: ({ id, status }: { id: number; status: PurchaseOrderStatus }) => writeAhead(queryClient, async () => {
      const order = await updatePurchaseOrderStatus(id, status);
      if (showOrder(queryClient, order) && status === 'Delivered') {
        const brought = new Map<string, number>();
        for (const line of order.items ?? []) brought.set(line.itemSku, (brought.get(line.itemSku) ?? 0) + line.quantity);
        showItems(queryClient, (row) => (brought.has(row.sku) ? { ...row, quantity: row.quantity + brought.get(row.sku)! } : row));
      }
      return order;
    }),
    ...orderStatusWrite,
    ...stockWrite(queryClient),
    onSettled: (order, _error, { status }) => settleOrder(queryClient, order, status === 'Delivered' || !order), // A delivery adds its items to stock.
  });
}

export function useDeletePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deletePurchaseOrder(id),
    onSuccess: () => refreshOrders(queryClient),
  });
}
