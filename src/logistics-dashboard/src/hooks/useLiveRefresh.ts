import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSignalRContext } from './useSignalRContext';

/** Reads again what a live update has changed. One place at a time listens: the Dashboard, or else the layout of the other pages. */
export function useLiveRefresh(enabled = true) {
  const { on } = useSignalRContext();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    const changed = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Read once, after the last event: a delivery sends one event per order line, and all users share the API's rate limit.
    // The timer outlives the page, because the next page can show the same views.
    const refresh = (...views: string[]) => {
      views.forEach((view) => changed.add(view));
      clearTimeout(timer);
      timer = setTimeout(() => {
        changed.forEach((view) => queryClient.invalidateQueries({ queryKey: [view] }));
        changed.clear();
      }, 500);
    };
    const unsubs = [
      on('InventoryUpdated', () => refresh('reports', 'inventory', 'warehouses')),
      on('StockMovementCreated', () => refresh('stockMovements', 'reports', 'inventory')),
      on('PurchaseOrderUpdated', () => refresh('purchaseOrders', 'reports', 'inventory')),
      on('LowStockAlert', () => refresh('reports')),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, [enabled, on, queryClient]);
}
