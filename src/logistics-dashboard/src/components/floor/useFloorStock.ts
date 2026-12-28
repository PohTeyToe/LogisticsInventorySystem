import { useCallback, useRef } from 'react';
import { notifyManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryKeys, useAllInventoryItems } from '../../hooks/queries/useInventoryQueries';
import { createStockMovement } from '../../api/stockMovements';
import { STOCK_VIEWS, markPlaces, refreshSoon, showItems, showMovement, writeAhead } from '../../hooks/queries/stockWrites';
import { describeWriteError, isUnconfirmed } from '../../utils/writeError';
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
  const { data: unsaved = NOTHING } = useQuery<Unsaved>({ queryKey: UNSAVED, queryFn: () => NOTHING, enabled: false, initialData: NOTHING });

  /** The count this very moment. What the page has drawn can be one press behind. */
  const countNow = useCallback((id: number) => Math.max(0,
    (queryClient.getQueryData<Rows>(ALL)?.rows.find((row) => row.id === id)?.quantity ?? 0) + (queryClient.getQueryData<Unsaved>(UNSAVED)?.[id] ?? 0)), [queryClient]);

  /** Stacks that get back what was only just taken off them. Everything else that comes is brought by the crane. */
  const back = useRef(new Set<number>());
  const comesBack = useCallback((id: number) => back.current.delete(id), []);

  /** Resolves to the movement, or to what went wrong. When the answer was `lost`, nobody knows whether it was saved. */
  const change = useCallback(async (item: InventoryItem, by: number, reason: string): Promise<{ problem: string; lost?: boolean; id?: number }> => {
    const type = by < 0 ? 'OUT' as const : 'IN' as const;
    const quantity = Math.abs(by);
    const add = (n: number) => queryClient.setQueryData<Unsaved>(UNSAVED, (all = NOTHING) => ({ ...all, [item.id]: (all[item.id] ?? 0) + n }));
    if (by > 0) back.current.add(item.id);
    add(by);
    try {
      const id = await writeAhead(queryClient, async () => {
        const movement = await createStockMovement({ inventoryItemId: item.id, type, quantity, reason });
        notifyManager.batch(() => {
          showItems(queryClient, (row) => (row.id === item.id ? { ...row, quantity: row.quantity + by } : row));
          showMovement(queryClient, movement);
          add(-by);
        });
        return movement.id;
      });
      refreshSoon(queryClient, ['inventory', 'reports'], { own: true });
      return { problem: '', id };
    } catch (e) {
      const lost = isUnconfirmed(e);
      if (by < 0) back.current.add(item.id); else if (!lost) back.current.delete(item.id);
      add(-by);
      const problem = describeWriteError(e, `Not saved: ${movementQuantity({ type, quantity })}.`, `Could not confirm ${movementQuantity({ type, quantity })}. Check the count before you repeat it.`);
      refreshSoon(queryClient, STOCK_VIEWS); // Someone else may have changed the stock, or only the reply was lost.
      return { problem, lost };
    } finally {
      markPlaces(queryClient);
    }
  }, [queryClient]);

  const items = query.data?.rows.map((row) => (unsaved[row.id] ? { ...row, quantity: Math.max(0, row.quantity + unsaved[row.id]) } : row));
  return { query, items, countNow, change, comesBack };
}
