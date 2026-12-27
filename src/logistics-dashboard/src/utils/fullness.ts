import type { Warehouse } from '../types';

/**
 * How full a building is, in words. Above its capacity a percentage says little, so the numbers are given instead. The API
 * sends the percentage only, so `units` is exact where the page has the stock.
 */
export function fullness({ utilizationPercentage, capacity }: Pick<Warehouse, 'utilizationPercentage' | 'capacity'>, units = Math.round(((utilizationPercentage || 0) * capacity) / 100)) {
  const share = capacity > 0 ? (units / capacity) * 100 : 0;
  const over = share > 100;
  return {
    over,
    percent: Math.round(share),
    label: over ? 'Over capacity' : `${Math.round(share)}% full`,
    numbers: `${units.toLocaleString()} units, room for ${capacity.toLocaleString()}`,
    /** The same for where there is hardly room. */
    short: over ? `Over capacity: ${units.toLocaleString()} for ${capacity.toLocaleString()}` : undefined,
    /** Both in one line. */
    line: over ? `over capacity: ${units.toLocaleString()} units, room for ${capacity.toLocaleString()}` : `${Math.round(share)}% full`,
  };
}

/** The units in each building, by its name: the API sends the name with an item, but not the id. */
export function unitsByWarehouse(items: { warehouseName: string; quantity: number }[]) {
  const units = new Map<string, number>();
  for (const item of items) units.set(item.warehouseName, (units.get(item.warehouseName) ?? 0) + item.quantity);
  return units;
}
