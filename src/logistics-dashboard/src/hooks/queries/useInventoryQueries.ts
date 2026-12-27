import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getInventory, getInventoryItem, getLowStockItems, createInventoryItem, updateInventoryItem } from '../../api/inventory';
import { fetchAllPages } from '../../api/fetchAllPages';
import type { CreateInventoryItemRequest, UpdateInventoryItemRequest } from '../../types';
import { STOCK_VIEWS, checkedList, invalidateStock, markOwn, readBetweenWrites, refreshSoon, showItems, showReports, stockWrite } from './stockWrites';

export const inventoryKeys = {
  all: ['inventory'] as const,
  lists: () => [...inventoryKeys.all, 'list'] as const,
  list: (page: number, pageSize: number, search?: string) => [...inventoryKeys.lists(), page, pageSize, search] as const,
  details: () => [...inventoryKeys.all, 'detail'] as const,
  detail: (id: number) => [...inventoryKeys.details(), id] as const,
  lowStock: (threshold?: number) => [...inventoryKeys.all, 'low-stock', threshold] as const,
};

export function useInventoryList(page: number, pageSize: number, search?: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: inventoryKeys.list(page, pageSize, search),
    queryFn: () => getInventory(page, pageSize, search),
    ...checkedList,
  });
}

export function useInventoryItem(id: number) {
  return useQuery({
    queryKey: inventoryKeys.detail(id),
    queryFn: () => getInventoryItem(id),
    enabled: id > 0,
  });
}

/** Every item, read page by page. `complete` is false when the list kept changing and some may be missing. */
export function useAllInventoryItems(refreshMs = 0, enabled = true) {
  const queryClient = useQueryClient();
  return useQuery({
    enabled,
    queryKey: [...inventoryKeys.all, 'all-items'] as const,
    queryFn: async ({ signal }) => {
      const all = await readBetweenWrites(queryClient, () => fetchAllPages((page, pageSize) => {
        signal.throwIfAborted(); // Leaving the page or refreshing stops the remaining requests.
        return getInventory(page, pageSize);
      }));
      signal.throwIfAborted();
      showReports(queryClient, all);
      return all;
    },
    refetchInterval: refreshMs || false,
  });
}

export function useLowStockItems(threshold?: number) {
  return useQuery({
    queryKey: inventoryKeys.lowStock(threshold),
    queryFn: () => getLowStockItems(threshold),
  });
}

export function useCreateInventoryItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (item: CreateInventoryItemRequest) => createInventoryItem(item),
    ...stockWrite(queryClient),
    onSuccess: (saved) => { if (saved?.id) markOwn(queryClient, `item ${saved.id} Created`); },
  });
}

export function useUpdateInventoryItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, item }: { id: number; item: UpdateInventoryItemRequest }) => updateInventoryItem(id, item),
    ...stockWrite(queryClient),
    // Show the saved stock at once, so a form reopened before the refetch does not start from the old row.
    onSuccess: (saved, { id }) => {
      markOwn(queryClient, `item ${id} Updated`);
      // The update response can leave out the category and warehouse names.
      showItems(queryClient, (row) => (row.id === id ? { ...row, ...saved, categoryName: row.categoryName, warehouseName: row.warehouseName } : row));
    },
    onSettled: (saved, _error, { item }) => {
      // Only counts and prices are worked out here. A new name or place shows in more lists.
      const known = saved && Object.keys(item).every((key) => ['quantity', 'expectedQuantity', 'unitPrice', 'reorderLevel'].includes(key));
      if (known) refreshSoon(queryClient, STOCK_VIEWS, { own: true });
      else invalidateStock(queryClient);
    },
  });
}
