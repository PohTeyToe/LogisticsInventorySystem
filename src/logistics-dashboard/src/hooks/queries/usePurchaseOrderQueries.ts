import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getPurchaseOrders, getPurchaseOrder, createPurchaseOrder, updatePurchaseOrderStatus, deletePurchaseOrder } from '../../api/purchaseOrders';
import type { PurchaseOrderStatus } from '../../types';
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

export function useCreatePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (order: Parameters<typeof createPurchaseOrder>[0]) => createPurchaseOrder(order),
    onSuccess: () => {
      void queryClient.cancelQueries({ queryKey: purchaseOrderKeys.all });
      queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
    },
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
    onSettled: () => {
      void queryClient.cancelQueries({ queryKey: purchaseOrderKeys.all });
      queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
      invalidateStock(queryClient); // A delivery adds its items to stock.
    },
  });
}

export function useDeletePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deletePurchaseOrder(id),
    onSuccess: () => {
      void queryClient.cancelQueries({ queryKey: purchaseOrderKeys.all });
      queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
    },
  });
}
