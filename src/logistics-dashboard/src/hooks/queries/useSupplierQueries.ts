import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getSuppliers, createSupplier, updateSupplier } from '../../api/suppliers';

export const supplierKeys = {
  all: ['suppliers'] as const,
  list: () => [...supplierKeys.all, 'list'] as const,
};

/**
 * Reads the list again after a save that was made, or may have been. While no page shows the list, that waits for the next visit.
 * First drops a read that is still running: it may be older than the save, and the cache alone could show it as current,
 * because a refresh joins a first load, and leaves alone a read whose page was left.
 */
export function refreshSuppliers(queryClient: QueryClient) {
  const queryKey = supplierKeys.list();
  void queryClient.cancelQueries({ queryKey }); // Not awaited: it acts at once, so no other read can begin in between.
  void queryClient.invalidateQueries({ queryKey });
}

export const suppliersQuery = { queryKey: supplierKeys.list(), queryFn: getSuppliers };

export const useSuppliersList = () => useQuery(suppliersQuery);

export function useCreateSupplier() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always', // The default can hold a save back and send it after reconnecting, even after Cancel.
    mutationFn: (supplier: { name: string; contactEmail?: string; phone?: string; address?: string }) => createSupplier(supplier),
    onSuccess: () => refreshSuppliers(queryClient),
  });
}

export function useUpdateSupplier() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always', // The default can hold a save back and send it after reconnecting, even after Cancel.
    mutationFn: ({ id, supplier }: { id: number; supplier: { name?: string; contactEmail?: string; phone?: string; address?: string } }) => updateSupplier(id, supplier),
    onSuccess: () => refreshSuppliers(queryClient),
  });
}
