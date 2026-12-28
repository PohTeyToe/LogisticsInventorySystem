import type { StockMovement } from '../../types';
import { CRANE } from './crane';
import { piecesFor } from './stack';

interface Item { id: number; sku: string; quantity: number; reorderLevel: number }
/** A recorded change of one product, with the counts before and after it. */
export interface Changed { id: number; at: number; from: number; to: number; levels: number }

/** What the floor shows at a moment of the run. `crane` sends it, and the goods are there when it is down. */
export interface Step { at: number; day: number; id?: number; to?: number; crane?: boolean }
export interface Past { start: Map<number, number>; steps: Step[]; ends: number }

/** With fewer than this there is nothing to tell. With more, it begins later. */
const FEWEST = 3;
const MOST = 24;
const MOST_TRIPS = 3;
const DAY = 24 * 60 * 60 * 1000;

/** How long it takes all in all, when there is enough to show, and the rest between two changes. */
const LONG_MS = 6_000;
const LOOK_MS = 500;
const REST = { least: 70, most: 700 };
/** From box to box, and at most for all of one stack. */
const BOX_MS = { each: 65, all: 620 };

/**
 * Every change that the records can prove, from the count of today backwards. A count (ADJUSTMENT) says what was there after
 * it and not before, so nothing older is known about that product, unless there is an earlier count to go on from.
 */
export function provenChanges(movements: StockMovement[], items: Item[]): Changed[] {
  const found: Changed[] = [];
  for (const { id, sku, quantity, reorderLevel } of items) {
    const own = movements.filter((m) => m.itemSku === sku).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id - b.id);
    // A transfer is recorded as out and in at the same moment, and nothing has gone.
    const moments: { at: number; by: number; count?: number }[] = [];
    for (const m of own) {
      const at = Date.parse(m.timestamp);
      let now = moments.at(-1);
      if (now?.at !== at) moments.push((now = { at, by: 0 }));
      if (m.type === 'ADJUSTMENT') Object.assign(now, { count: m.quantity, by: 0 });
      else now.by += m.type === 'IN' ? m.quantity : -m.quantity;
    }
    let after = quantity;
    for (let i = moments.length - 1; i >= 0; i--) {
      const { at, by, count } = moments[i];
      let before: number | undefined = after - by;
      if (count !== undefined) {
        let counted = i - 1;
        while (counted >= 0 && moments[counted].count === undefined) counted--;
        before = counted < 0 ? undefined : moments.slice(counted, i).reduce((sum, m) => sum + (m.count ?? 0) + m.by, 0);
      }
      if (before === undefined || before < 0) break; // Not known, or changed without a record.
      if (before !== after) found.push({ id, at, from: before, to: after, levels: Math.abs(after - before) / Math.max(reorderLevel, 1) });
      after = before;
    }
  }
  return found.sort((a, b) => a.at - b.at || b.levels - a.levels);
}

interface Trip { goods: Changed[]; levels: number }

/**
 * How the stock came to be what it is today, as a run of a few seconds: one stack after the other gives something away, and one
 * crane brings the largest deliveries. Only what is `inView` takes time. The rest changes along with it.
 */
export function pastOf(movements: StockMovement[], items: Item[], inView: Set<number>, unitsPerPiece: (id: number) => number): Past | undefined {
  let changes = provenChanges(movements, items);
  const seen = changes.filter((c) => inView.has(c.id));
  if (seen.length < FEWEST) return undefined;
  const begins = seen[Math.max(0, seen.length - MOST)].at;
  changes = changes.filter((c) => c.at >= begins);

  // What came in one after the other within a day came with one crane.
  const beats: (Changed | Trip)[] = [];
  for (const change of changes) {
    const last = beats.at(-1);
    if (change.to < change.from || !inView.has(change.id)) { beats.push(change); continue; }
    if (last && 'goods' in last && change.at - last.goods[0].at < DAY) { last.goods.push(change); last.levels = Math.max(last.levels, change.levels); }
    else beats.push({ goods: [change], levels: change.levels });
  }
  const trips = new Set(beats.filter((b): b is Trip => 'goods' in b && b.levels >= 1).sort((a, b) => b.levels - a.levels).slice(0, MOST_TRIPS));
  const boxes = ({ id, from, to }: Changed) => {
    const units = unitsPerPiece(id);
    const [first, last] = [piecesFor(from, units), piecesFor(to, units)];
    return [...Array.from({ length: Math.max(0, first - last - 1) }, (_, i) => (first - 1 - i) * units), to];
  };
  const shown = beats.filter((b) => 'goods' in b || inView.has(b.id));
  const pace = (count: number) => Math.min(BOX_MS.each, BOX_MS.all / count);
  const busy = shown.reduce((sum, b) => sum + ('goods' in b ? 0 : Math.min(boxes(b).length * BOX_MS.each, BOX_MS.all)), 0);
  const rest = Math.min(REST.most, Math.max(REST.least, (LONG_MS - LOOK_MS - busy) / shown.length));

  const steps: Step[] = [{ at: 0, day: begins }];
  let at = LOOK_MS;
  let free = LOOK_MS; // The crane, from here on.
  const still = new Map<number, number>(); // Since when a stack is as the crane will find it.
  for (const beat of beats) {
    if (!('goods' in beat)) {
      if (!inView.has(beat.id)) { steps.push({ at, day: beat.at, id: beat.id, to: beat.to }); continue; }
      const counts = boxes(beat);
      for (const to of counts) { steps.push({ at, day: beat.at, id: beat.id, to }); at += pace(counts.length); }
      still.set(beat.id, at);
    } else {
      const main = beat.goods.reduce((a, b) => (b.levels > a.levels ? b : a));
      if (trips.has(beat)) {
        at = Math.max(at, free + CRANE.quick.down, (still.get(main.id) ?? 0) + CRANE.quick.down);
        steps.push({ at: at - CRANE.quick.down, day: NaN, id: main.id, to: beat.goods.filter((g) => g.id === main.id).at(-1)!.to, crane: true });
        free = at - CRANE.quick.down + CRANE.quick.all;
      }
      for (const { id, to, at: day } of beat.goods) steps.push(trips.has(beat) && id === main.id ? { at, day } : { at, day, id, to });
    }
    at += rest;
  }
  const start = new Map<number, number>();
  for (const { id, from } of changes) if (!start.has(id)) start.set(id, from);
  // In a stable order, so that a crane that starts early does not change what the others show.
  return { start, steps: steps.sort((a, b) => a.at - b.at), ends: Math.max(at, free) + 300 };
}
