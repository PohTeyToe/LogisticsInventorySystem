import type { QueryClient, QueryFunctionContext } from '@tanstack/react-query';

/** Refreshes the cached views that depend on stock counts, in the background. */
export function invalidateStock(queryClient: QueryClient) {
  for (const view of ['inventory', 'reports', 'stockMovements']) {
    void queryClient.invalidateQueries({ queryKey: [view] });
  }
  // Utilization depends on stock, but the pages that write stock only list warehouse names.
  // Refetch on the next visit instead of once per write, to stay within the API's rate limit.
  void queryClient.invalidateQueries({ queryKey: ['warehouses'], refetchType: 'none' });
}

/** Query options for the lists that people check when a write gets no reply. */
export const checkedList = {
  // Offline, try and fail now. The default waits, and then "Try again" would do nothing.
  networkMode: 'always' as const,
  refetchOnReconnect: true, // Off by default in this mode.
};

/**
 * Reads a list, and reads it again if a write was reported meanwhile: the first answer may be older than the save.
 * The cache alone would show that answer as current, because a refresh joins a first load instead of replacing it.
 */
export async function readUnchanged<T>({ client, queryKey }: Pick<QueryFunctionContext, 'client' | 'queryKey'>, read: () => Promise<T>) {
  const query = client.getQueryCache().find({ queryKey });
  const thisRead = query?.promise;
  let list: T;
  do {
    // An earlier failure or write leaves the list marked. Clear that, to see only what happens during this read.
    // Date any old rows back instead, so that a view opened meanwhile still joins this read and keeps its retry.
    query?.setState({ isInvalidated: false, dataUpdatedAt: 0 });
    list = await read();
    // A refresh can replace this read while it runs. The mark then belongs to the newer one.
  } while (query?.state.isInvalidated && query.promise === thisRead);
  return list;
}

/** Mutation options for every write that can change stock. */
export function stockWrite(queryClient: QueryClient) {
  return {
    // Offline, fail now. The default waits and sends an old count after reconnecting.
    networkMode: 'always' as const,
    // Refresh after failures too: a lost response does not prove that nothing was saved.
    onSettled: () => invalidateStock(queryClient),
  };
}
