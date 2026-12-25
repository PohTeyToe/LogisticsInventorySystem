// Data computation helpers for analytics components

import type { InventoryItem, StockMovement, StockMovementType } from '../../types';

// ---------- ABC Analysis ----------
export interface AbcItem {
  name: string;
  sku: string;
  value: number;
  cumulativePct: number;
  abcClass: 'A' | 'B' | 'C';
}

export function computeAbcAnalysis(items: InventoryItem[]): AbcItem[] {
  const valued = items
    .map((it) => ({ name: it.name, sku: it.sku, value: it.quantity * it.unitPrice }))
    .sort((a, b) => b.value - a.value);

  const totalValue = valued.reduce((s, v) => s + v.value, 0);
  if (totalValue === 0) return [];

  // Class A is the first 80% of the value, B the next 15% and C the rest.
  let cumulative = 0;
  return valued.map((it, idx) => {
    cumulative += it.value;
    const cumulativePct = (cumulative / totalValue) * 100;
    const abcClass = idx === 0 ? 'A' : cumulativePct <= 80 ? 'A' : cumulativePct <= 95 ? 'B' : 'C';
    return { ...it, cumulativePct, abcClass };
  });
}

// ---------- Movement scope ----------
/** Says how many movements of the given types feed a figure. The API sends only the newest movements, so older ones may exist. */
export function movementScope(movements: StockMovement[], ...types: StockMovementType[]): string {
  const count = movements.length;
  if (count === 0) return 'no movements';
  const used = movements.filter((m) => types.includes(m.type)).length;
  return `${used} ${types.join(' or ')} of latest ${count} ${count === 1 ? 'movement' : 'movements'}`;
}

// ---------- Movement trends ----------
export interface MovementTrend {
  date: string;
  inQty: number;
  outQty: number;
}

const DAY_MS = 86_400_000;

/** Units per local day, oldest first. Days without any are zero, or two days a week apart would look like neighbors. */
export function computeMovementTrends(movements: StockMovement[]): MovementTrend[] {
  const byDay = new Map<number, MovementTrend>();
  const at = (time: number) => {
    const day = new Date(time).setHours(0, 0, 0, 0);
    if (!byDay.has(day)) {
      byDay.set(day, { date: new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), inQty: 0, outQty: 0 });
    }
    return byDay.get(day)!;
  };
  for (const m of movements) {
    if (m.type === 'IN') at(Date.parse(m.timestamp)).inQty += m.quantity;
    else if (m.type === 'OUT') at(Date.parse(m.timestamp)).outQty += m.quantity;
  }
  const days = [...byDay.keys()];
  // Noon, because a day is an hour shorter or longer when the clocks change.
  for (let time = Math.min(...days) + DAY_MS / 2; time < Math.max(...days); time += DAY_MS) at(time);
  return [...byDay].sort(([a], [b]) => a - b).map(([, trend]) => trend);
}

// ---------- Top movers ----------
export interface TopMover {
  sku: string;
  name: string;
  unitsIn: number;
  unitsOut: number;
  netChange: number;
}

export function computeTopMovers(movements: StockMovement[]): TopMover[] {
  const map = new Map<string, TopMover>();
  for (const m of movements) {
    if (m.type === 'ADJUSTMENT') continue; // A new count, not units that moved.
    const existing = map.get(m.itemSku) || { sku: m.itemSku, name: m.itemName, unitsIn: 0, unitsOut: 0, netChange: 0 };
    if (m.type === 'IN') {
      existing.unitsIn += m.quantity;
      existing.netChange += m.quantity;
    } else {
      existing.unitsOut += m.quantity;
      existing.netChange -= m.quantity;
    }
    map.set(m.itemSku, existing);
  }
  return Array.from(map.values())
    .sort((a, b) => (b.unitsIn + b.unitsOut) - (a.unitsIn + a.unitsOut))
    .slice(0, 10);
}
