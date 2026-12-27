import type { InventoryItem } from '../../types';
import { isLow, levels } from './stack';

export interface SceneItem {
  id: number;
  sku: string;
  name: string;
  quantity: number;
  reorderLevel: number;
  /** Units in orders that have not arrived. */
  incoming: number;
  warehouse: string;
  category: string;
}

export const toSceneItem = (item: InventoryItem, onOrder: Map<string, number>): SceneItem => ({
  id: item.id, sku: item.sku, name: item.name, quantity: item.quantity, reorderLevel: item.reorderLevel,
  incoming: onOrder.get(item.sku) ?? 0, warehouse: item.warehouseName ?? '', category: item.categoryName ?? '',
});

export type Arrangement = 'lowest' | 'warehouse' | 'category';

export interface FloorGroup {
  name: string;
  /** From left to right. */
  ids: number[];
}

/** A floor with more products than this shows only the ones that matter now. The rest stands in one block. */
export const MOST_STACKS = 40;
/** How many of the products closest to the yellow it shows besides those in it. */
export const TIGHTEST = 24;

const level = (item: SceneItem) => levels(item.quantity, item.reorderLevel);
/** With what is on order, because the dashed outline needs the room too. */
const height = (item: SceneItem) => levels(item.quantity + item.incoming, item.reorderLevel);

/** The products that have to stand on a crowded floor: all in the yellow, the tightest of the others, and what is on order. */
export function standsOnFloor(items: SceneItem[]): Set<number> {
  if (items.length <= MOST_STACKS) return new Set(items.map((i) => i.id));
  const healthy = items.filter((i) => !isLow(i)).sort((a, b) => level(a) - level(b));
  return new Set([...items.filter(isLow), ...healthy.slice(0, TIGHTEST), ...healthy.filter((i) => i.incoming > 0)].map((i) => i.id));
}

/**
 * Who stands where. On a wide floor the skyline leaves room for the heading on the left and the label on the right, so
 * the lowest stacks stand at the sides. On a narrow one the lowest come first, because the rest is out of sight.
 */
export function arrange(items: SceneItem[], by: Arrangement, narrow: boolean): FloorGroup[] {
  const tight = [...items].sort((a, b) => level(a) - level(b) || a.id - b.id);
  if (by === 'lowest') {
    const groups = [
      { name: 'In the yellow', ids: tight.filter(isLow).map((i) => i.id) },
      { name: 'Closest to it first', ids: tight.filter((i) => !isLow(i)).map((i) => i.id) },
    ].filter((g) => g.ids.length > 0);
    return narrow ? groups : groups.map((g) => ({ ...g, ids: g.ids.reverse() })).reverse();
  }

  const members = new Map<string, SceneItem[]>();
  for (const item of tight) {
    const name = item[by] || 'Not assigned';
    members.set(name, [...(members.get(name) ?? []), item]);
  }
  const tallest = (name: string, of: typeof level) => Math.max(...members.get(name)!.map(of));
  let names = [...members.keys()];
  if (by === 'warehouse') {
    names.sort((a, b) => members.get(b)!.length - members.get(a)!.length || a.localeCompare(b));
  } else {
    names.sort((a, b) => tallest(a, height) - tallest(b, height));
    if (!narrow && names.length > 3) {
      const [right, left, next, ...middle] = names;
      names = [left, next, ...middle.sort((a, b) => tallest(b, level) - tallest(a, level)), right];
    }
  }

  let before = 0;
  return names.map((name) => {
    const group = members.get(name)!;
    const rises = narrow || before + group.length / 2 < items.length * 0.45;
    before += group.length;
    const sorted = narrow ? group : [...group].sort((a, b) => height(a) - height(b) || a.id - b.id);
    return { name, ids: (rises ? sorted : [...sorted].reverse()).map((i) => i.id) };
  });
}
