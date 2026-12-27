import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getStockMovements, createStockMovement, getItemMovementHistory, transferStock } from '../../api/stockMovements';
import type { StockMovementType, Warehouse } from '../../types';
import { STOCK_VIEWS, checkedList, invalidateStock, markOwn, refreshSoon, showItems, showMovement, stockWrite, writeAhead } from './stockWrites';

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
    onSuccess: (saved) => showMovement(queryClient, saved),
  });
}

export function useTransferStock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (asked: Parameters<typeof transferStock>[0]) => writeAhead(queryClient, async () => {
      const saved = await transferStock(asked);
      if (!saved?.outMovement) return saved;
      markOwn(queryClient, `item ${asked.inventoryItemId} Transfer`);
      showMovement(queryClient, saved.outMovement);
      showMovement(queryClient, saved.inMovement);
      const places = queryClient.getQueryData<Warehouse[]>(['warehouses', 'list']);
      const to = places?.find((w) => w.id === asked.destinationWarehouseId);
      if (!places || !to) return saved;
      showItems(queryClient, (row) => (row.id === asked.inventoryItemId ? { ...row, warehouseName: to.name, warehouseZone: null, location: null } : row));
      queryClient.setQueryData<Warehouse[]>(['warehouses', 'list'], places.map((w) => ({ ...w, itemCount: w.itemCount + (w === to ? 1 : w.id === asked.sourceWarehouseId ? -1 : 0) })));
      return saved;
    }),
    networkMode: 'always' as const, // Offline, fail now, as every stock write.
    onSettled: (saved) => {
      const views = [...STOCK_VIEWS, 'warehouses']; // The page that moves stock shows how full they are.
      if (saved?.outMovement && queryClient.getQueryData(['warehouses', 'list'])) refreshSoon(queryClient, views, { own: true });
      else {
        invalidateStock(queryClient);
        void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      }
    },
  });
}
