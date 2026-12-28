import { useCallback, useRef } from 'react';
import { notifyManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryKeys, useAllInventoryItems } from '../../hooks/queries/useInventoryQueries';
import { stockMovementKeys } from '../../hooks/queries/useStockMovementQueries';
import { STOCK_VIEWS, markPlaces, refreshSoon, showItems, showMovement, writeAhead } from '../../hooks/queries/stockWrites';
import { movementQuantity } from '../../utils/movement';
import type { InventoryItem } from '../../types';
import { moveStock, newest } from './server';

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

  /** Resolves to the movement, or to what went wrong. When it was not `refused`, nobody should do it again without a look. */
  const change = useCallback(async (item: InventoryItem, by: number, reason: string): Promise<{ problem: string; lost?: boolean; id?: number }> => {
    const type = by < 0 ? 'OUT' as const : 'IN' as const;
    const quantity = Math.abs(by);
    const add = (n: number) => queryClient.setQueryData<Unsaved>(UNSAVED, (all = NOTHING) => ({ ...all, [item.id]: (all[item.id] ?? 0) + n }));
    if (by > 0) back.current.add(item.id);
    const after = newest(queryClient, stockMovementKeys.lists());
    add(by);
    // No count is read from here until the server has said how it is, so nothing is counted twice.
    const result = await writeAhead(queryClient, async () => {
      const answer = await moveStock({ inventoryItemId: item.id, type, quantity, reason }, after, { refused: `Not saved: ${movementQuantity({ type, quantity })}.`, not: by < 0 ? 'nothing was taken' : 'nothing was put back' });
      const saved = 'movement' in answer;
      if (!saved) { if (by < 0) back.current.add(item.id); else back.current.delete(item.id); }
      notifyManager.batch(() => {
        const now = answer.stock;
        if (saved || now !== undefined) showItems(queryClient, (row) => (row.id === item.id ? { ...row, quantity: now ?? row.quantity + by } : row));
        if (saved) showMovement(queryClient, answer.movement);
        add(-by);
      });
      return answer;
    });
    const saved = 'movement' in result;
    if (saved && result.stock === undefined) refreshSoon(queryClient, ['inventory', 'reports'], { own: true });
    else refreshSoon(queryClient, STOCK_VIEWS); // Someone else may have changed the stock.
    markPlaces(queryClient);
    return saved ? { problem: '', id: result.movement.id } : { problem: result.problem, lost: !result.refused };
  }, [queryClient]);

  const items = query.data?.rows.map((row) => (unsaved[row.id] ? { ...row, quantity: Math.max(0, row.quantity + unsaved[row.id]) } : row));
  return { query, items, countNow, change, comesBack };
}
