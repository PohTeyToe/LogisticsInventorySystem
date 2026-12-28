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
  /** Those of them that the visitor has ordered here. They stand on the stack as an outline until they arrive. */
  ordered: number;
  warehouse: string;
  category: string;
}

export const toSceneItem = (item: InventoryItem, onOrder: Map<string, number>, ordered = 0): SceneItem => ({
  id: item.id, sku: item.sku, name: item.name, quantity: item.quantity, reorderLevel: item.reorderLevel,
  incoming: onOrder.get(item.sku) ?? 0, ordered, warehouse: item.warehouseName ?? '', category: item.categoryName ?? '',
});

/** What the heading on the left takes. */
export const TITLE = { share: 0.44, height: 262, words: 0.39 };
/** What stood on a new floor when the story begins that the dashboard tells first. The waiting screen starts there, so that no number jumps. A test holds it to the records. */
export const BEGINS: Record<string, number> = { 'RBR-GSK-033': 7, 'RLY-SSR-005': 7 };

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

/** The products that have to stand on a crowded floor: all in the yellow, the tightest of the others, and what is on order. */
export function standsOnFloor(items: SceneItem[]): Set<number> {
  if (items.length <= MOST_STACKS) return new Set(items.map((i) => i.id));
  const healthy = items.filter((i) => !isLow(i)).sort((a, b) => level(a) - level(b));
  return new Set([...items.filter(isLow), ...healthy.slice(0, TIGHTEST), ...healthy.filter((i) => i.incoming > 0)].map((i) => i.id));
}

/** The scarcest first. Where two are equally scarce, the one with fewer units. */
const scarcest = (a: SceneItem, b: SceneItem) => level(a) - level(b) || a.quantity - b.quantity || a.id - b.id;
const ids = (items: SceneItem[]) => items.map((i) => i.id);

/** One row from the lowest stack to the tallest. */
export const lowestFirst = (items: SceneItem[]): FloorGroup[] => (items.length ? [{ name: 'Lowest first', ids: ids([...items].sort(scarcest)) }] : []);

/** The floor of one building. The skyline leaves room for the heading on the left and the label on the right. */
export function byCategory(items: SceneItem[]): FloorGroup[] {
  const members = new Map<string, SceneItem[]>();
  for (const item of [...items].sort(scarcest)) {
    const name = item.category || 'Not assigned';
    members.set(name, [...(members.get(name) ?? []), item]);
  }
  const tallest = (name: string) => Math.max(...members.get(name)!.map(level));
  let names = [...members.keys()].sort((a, b) => tallest(a) - tallest(b));
  if (names.length > 3) {
    const [right, left, next, ...middle] = names;
    names = [left, next, ...middle.sort((a, b) => tallest(b) - tallest(a)), right];
  }
  let before = 0;
  return names.map((name) => {
    const group = members.get(name)!;
    const rises = before + group.length / 2 < items.length * 0.45;
    before += group.length;
    return { name, ids: ids(rises ? group : [...group].reverse()) };
  });
}
