import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { markPlaces, refreshSoon } from './queries/stockWrites';
import { useSignalRContext } from './useSignalRContext';

/** Reads again what a live update has changed. One place at a time listens: the Dashboard, or else the layout of the other pages. */
export function useLiveRefresh(enabled = true) {
  const { on } = useSignalRContext();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    // Every update names what it is about, except between the tabs of the browser copy. LowStockAlert always comes with one of these.
    const unsubs = [
      on('StockMovementCreated', (about) => {
        const { movementId } = (about ?? {}) as { movementId?: number };
        refreshSoon(queryClient, ['inventory', 'reports', 'stockMovements'], { name: movementId === undefined ? undefined : `movement ${movementId}` });
        markPlaces(queryClient);
      }),
      on('InventoryUpdated', (about) => {
        const { itemId, action } = (about ?? {}) as { itemId?: number; action?: string };
        if (action === 'StockMovement' || action === 'PurchaseOrderDelivered') return; // The movement or the order says it too.
        refreshSoon(queryClient, ['inventory', 'reports', 'warehouses'], { name: action && `item ${itemId} ${action}` });
      }),
      on('PurchaseOrderUpdated', (about) => {
        const { orderId, status } = (about ?? {}) as { orderId?: number; status?: string };
        const views = !status || status === 'Delivered' ? ['purchaseOrders', 'inventory', 'reports', 'stockMovements'] : ['purchaseOrders'];
        refreshSoon(queryClient, views, { name: status && `order ${orderId} ${status}` });
      }),
    ];
    return () => unsubs.forEach((unsub) => unsub());
  }, [enabled, on, queryClient]);
}
