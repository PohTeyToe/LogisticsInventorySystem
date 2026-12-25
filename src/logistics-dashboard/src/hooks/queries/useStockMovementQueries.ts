import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getStockMovements, createStockMovement, getItemMovementHistory } from '../../api/stockMovements';
import type { StockMovementType } from '../../types';
import { checkedList, stockWrite } from './stockWrites';

export const stockMovementKeys = {
  all: ['stockMovements'] as const,
  lists: () => [...stockMovementKeys.all, 'list'] as const,
  list: (params?: { itemId?: number; type?: StockMovementType; limit?: number }) => [...stockMovementKeys.lists(), params] as const,
  itemHistory: (itemId: number) => [...stockMovementKeys.all, 'history', itemId] as const,
};

export function useStockMovementsList(params?: { itemId?: number; type?: StockMovementType; limit?: number }, options?: typeof checkedList) {
  return useQuery({
    queryKey: stockMovementKeys.list(params),
    queryFn: () => getStockMovements(params),
    ...options,
  });
}

export function useItemMovementHistory(itemId: number) {
  return useQuery({
    queryKey: stockMovementKeys.itemHistory(itemId),
    queryFn: () => getItemMovementHistory(itemId),
    enabled: itemId > 0,
    ...checkedList,
  });
}

export function useCreateStockMovement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (movement: { inventoryItemId: number; type: StockMovementType; quantity: number; reason?: string }) => createStockMovement(movement),
    ...stockWrite(queryClient),
  });
}
