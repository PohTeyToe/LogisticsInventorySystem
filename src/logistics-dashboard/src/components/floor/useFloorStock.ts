import { useCallback, useRef } from 'react';
import { notifyManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { inventoryKeys, useAllInventoryItems } from '../../hooks/queries/useInventoryQueries';
import { createStockMovement, reverseStockMovement } from '../../api/stockMovements';
import { STOCK_VIEWS, markPlaces, refreshSoon, showItems, showMovement, writeAhead } from '../../hooks/queries/stockWrites';
import { describeWriteError } from '../../utils/writeError';
import { isAxiosError } from 'axios';
import type { InventoryItem, StockMovement } from '../../types';

type Rows = { rows: InventoryItem[]; complete: boolean };
type Unsaved = Record<number, number>;
const ALL = [...inventoryKeys.all, 'all-items'];
/**
 * What is on its way to the server, per item. It lives beside the stock in the cache, so that both change in one step when
 * a movement is saved. Otherwise the old count would come back for a moment.
 */
const UNSAVED = ['unsaved-stock'];
const NOTHING: Unsaved = {};
/** It was undone before, which is all that was wanted. */
const isDone = (e: unknown) => isAxiosError(e) && e.response?.status === 409 && !!e.config?.url?.endsWith('/reverse');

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

  /** Resolves to the movement that `send` saves, or to what went wrong. */
  const change = useCallback(async (item: InventoryItem, by: number, send: () => Promise<StockMovement>, words: { refused: string; unknown: string }): Promise<{ problem: string; id?: number }> => {
    const add = (n: number) => queryClient.setQueryData<Unsaved>(UNSAVED, (all = NOTHING) => ({ ...all, [item.id]: (all[item.id] ?? 0) + n }));
    if (by > 0) back.current.add(item.id);
    add(by);
    try {
      const id = await writeAhead(queryClient, async () => {
        const movement = await send();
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
      if (by < 0) back.current.add(item.id); else back.current.delete(item.id);
      add(-by);
      refreshSoon(queryClient, STOCK_VIEWS); // Someone else may have changed the stock, or nobody knows.
      return { problem: isDone(e) ? '' : describeWriteError(e, words.refused, words.unknown) };
    } finally {
      markPlaces(queryClient);
    }
  }, [queryClient]);
  /** Out of the stock that the visitor saw. When it is another one by now, the server refuses it. */
  const take = useCallback((item: InventoryItem, units: number) => change(
    item, -units, () => createStockMovement({ inventoryItemId: item.id, type: 'OUT', quantity: units, reason: 'Taken from the stack', expectedStock: item.quantity }),
    { refused: 'Nothing was taken.', unknown: `No answer from the server, so nobody knows whether ${units.toLocaleString()} were taken. Check the stock movements.` },
  ), [change]);
  /** What exactly this movement has taken. Once, so it can be tried again. */
  const putBack = useCallback((item: InventoryItem, units: number, movement: number) => change(
    item, units, () => reverseStockMovement(movement), { refused: 'Nothing was put back.', unknown: 'No answer from the server. Undo can be pressed again: nothing is put back twice.' },
  ), [change]);

  const items = query.data?.rows.map((row) => (unsaved[row.id] ? { ...row, quantity: Math.max(0, row.quantity + unsaved[row.id]) } : row));
  return { query, items, countNow, take, putBack, comesBack };
}
