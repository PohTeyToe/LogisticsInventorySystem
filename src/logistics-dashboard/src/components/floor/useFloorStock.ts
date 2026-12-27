import { useCallback, useState } from 'react';
import { notifyManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryKeys, useAllInventoryItems } from '../../hooks/queries/useInventoryQueries';
import { useCreateStockMovement } from '../../hooks/queries/useStockMovementQueries';
import { describeWriteError } from '../../utils/writeError';
import { movementQuantity } from '../../utils/movement';
import type { InventoryItem } from '../../types';

type Rows = { rows: InventoryItem[]; complete: boolean };
type Unsaved = Record<number, number>;
const ALL = [...inventoryKeys.all, 'all-items'];
/**
 * What is on its way to the server, per item. It lives beside the stock in the cache, so that both change in one step when
 * a movement is saved. Otherwise the old count would come back for a moment.
 */
const UNSAVED = ['unsaved-stock'];
const NOTHING: Unsaved = {};

/** The stock on the floor, with changes shown at once and saved as stock movements. A refused one goes back by itself. */
export function useFloorStock(refreshMs: number) {
  const queryClient = useQueryClient();
  const query = useAllInventoryItems(refreshMs);
  const { mutateAsync } = useCreateStockMovement();
  const { data: unsaved = NOTHING } = useQuery<Unsaved>({ queryKey: UNSAVED, queryFn: () => NOTHING, enabled: false, initialData: NOTHING });
  const [error, setError] = useState<{ id: number; message: string }>();

  const change = useCallback(async (item: InventoryItem, by: number) => {
    if (!by) return;
    const type = by < 0 ? 'OUT' as const : 'IN' as const;
    const quantity = Math.abs(by);
    const add = (n: number) => queryClient.setQueryData<Unsaved>(UNSAVED, (all = NOTHING) => ({ ...all, [item.id]: (all[item.id] ?? 0) + n }));
    setError(undefined);
    add(by);
    void queryClient.cancelQueries({ queryKey: ALL }); // It may bring the count from before this movement.
    try {
      await mutateAsync({ inventoryItemId: item.id, type, quantity, reason: type === 'OUT' ? 'Taken from the stack' : 'Put on the stack' });
      notifyManager.batch(() => {
        queryClient.setQueryData<Rows>(ALL, (all) => all && {
          ...all, rows: all.rows.map((row) => (row.id === item.id ? { ...row, quantity: row.quantity + by } : row)),
        });
        add(-by);
      });
    } catch (e) {
      add(-by);
      setError({
        id: item.id,
        message: describeWriteError(e, `Not saved: ${movementQuantity({ type, quantity })}.`, `Could not confirm ${movementQuantity({ type, quantity })}. Check the count before you repeat it.`),
      });
    }
  }, [mutateAsync, queryClient]);

  const items = query.data?.rows.map((row) => (unsaved[row.id] ? { ...row, quantity: Math.max(0, row.quantity + unsaved[row.id]) } : row));
  return { query, items, change, error };
}
