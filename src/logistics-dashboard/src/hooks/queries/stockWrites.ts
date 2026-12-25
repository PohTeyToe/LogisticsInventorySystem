import type { QueryClient } from '@tanstack/react-query';

/** Refreshes the cached views that depend on stock counts, in the background. */
export function invalidateStock(queryClient: QueryClient) {
  // A read that is still running may be older than the write. On a first load, the refresh below would join it.
  // On a page that is not open, its late answer would unmark the view. Cancel ignores that answer and sends nothing.
  for (const view of ['inventory', 'reports', 'stockMovements']) {
    void queryClient.cancelQueries({ queryKey: [view] });
  }
  for (const view of ['inventory', 'reports', 'stockMovements']) {
    void queryClient.invalidateQueries({ queryKey: [view] });
  }
  // Utilization and the number of items depend on stock, but the pages that write stock only list the names.
  // Refetch on the next visit instead of once per write, to stay within the API's rate limit.
  void queryClient.invalidateQueries({ queryKey: ['warehouses'], refetchType: 'none' });
  void queryClient.invalidateQueries({ queryKey: ['categories'], refetchType: 'none' });
}

/** Query options for the lists that people check when a write gets no reply. */
export const checkedList = {
  // Offline, try and fail now. The default waits, and then "Try again" would do nothing.
  networkMode: 'always' as const,
  refetchOnReconnect: true, // Off by default in this mode.
};

/** Mutation options for every write that can change stock. */
export function stockWrite(queryClient: QueryClient) {
  return {
    // Offline, fail now. The default waits and sends an old count after reconnecting.
    networkMode: 'always' as const,
    // Refresh after failures too: a lost response does not prove that nothing was saved.
    onSettled: () => invalidateStock(queryClient),
  };
}
