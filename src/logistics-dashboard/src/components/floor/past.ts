import type { StockMovement } from '../../types';
import { isLow, levels } from './stack';

interface Item { id: number; sku: string; quantity: number; reorderLevel: number }
/** A recorded change of one product, with the counts before and after it. */
export interface Changed { id: number; at: number; from: number; to: number; /** Somebody counted, and nothing was moved. */ counted: boolean; reason: string }
/** One of them in words. */
export interface Chapter extends Changed { text: string }

/** So many of the lowest stacks can be in it, and so many things can happen. */
const LOWEST = 4;
const PRODUCTS = 2;
const MOST = 4;
/** A stack that was higher than this would not fit below the words. */
const HIGHEST = 3.2;
export const PLAYED_KEY = 'logistics-floor-played';
/** In this visit. */
export const wasPlayed = () => { try { return !!sessionStorage.getItem(PLAYED_KEY); } catch { return true; } };

const n = (value: number) => value.toLocaleString();

/**
 * Every change that the records can prove, from the count of today backwards. A count (ADJUSTMENT) says what was there after
 * it and not before, so nothing older is known about that product, unless there is an earlier count to go on from.
 */
export function provenChanges(movements: StockMovement[], items: Item[]): Changed[] {
  const found: Changed[] = [];
  // What was taken back has not happened: neither it nor the way back.
  const undone = new Set(movements.flatMap((m) => { const [, id] = /^Undone: movement (\d+)$/.exec(m.reason ?? '') ?? []; return id ? [m.id, Number(id)] : []; }));
  for (const { id, sku, quantity } of items) {
    const own = movements.filter((m) => m.itemSku === sku && !undone.has(m.id)).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id - b.id);
    // A transfer is recorded as out and in at the same moment, and nothing has gone.
    const moments: { at: number; by: number; count?: number; reason: string }[] = [];
    for (const m of own) {
      const at = Date.parse(m.timestamp);
      let now = moments.at(-1);
      if (now?.at !== at) moments.push((now = { at, by: 0, reason: '' }));
      now.reason = m.reason ?? '';
      if (m.type === 'ADJUSTMENT') Object.assign(now, { count: m.quantity, by: 0 });
      else now.by += m.type === 'IN' ? m.quantity : -m.quantity;
    }
    let after = quantity;
    for (let i = moments.length - 1; i >= 0; i--) {
      const { at, by, count, reason } = moments[i];
      let before: number | undefined = after - by;
      if (count !== undefined) {
        let counted = i - 1;
        while (counted >= 0 && moments[counted].count === undefined) counted--;
        before = counted < 0 ? undefined : moments.slice(counted, i).reduce((sum, m) => sum + (m.count ?? 0) + m.by, 0);
      }
      if (before === undefined || before < 0) break; // Not known, or changed without a record.
      if (before !== after) found.push({ id, at, from: before, to: after, counted: count !== undefined, reason });
      after = before;
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

/** What happened, and why, as far as the record says it. */
function inWords({ from, to, counted, reason }: Changed) {
  const units = Math.abs(to - from);
  // "Cycle count - 5 gaskets degraded in storage"
  const found = counted && / - (.+)$/.exec(reason)?.[1];
  if (found && found.startsWith(`${units} `)) return `${found}.`;
  if (counted) return `${n(units)} ${to < from ? 'fewer' : 'more'} than recorded.`;
  const [verb, forWhom] = to > from ? ['arrive', undefined] : ['go out', /^Order fulfillment #\d+ - (.+)$/.exec(reason)?.[1]];
  return `${n(units)} ${units === 1 ? { arrive: 'arrives', 'go out': 'goes out' }[verb] : verb}${forWhom ? ` for ${forWhom}` : ''}.`;
}

/**
 * Why the lowest stacks are low today: what was last taken from them, and the delivery before it. Few things, because it is
 * told one after the other. Nothing when the records do not say.
 */
export function storyOf(movements: StockMovement[], items: Item[]): Chapter[] {
  const lowest = items.filter(isLow).sort((a, b) => levels(a.quantity, a.reorderLevel) - levels(b.quantity, b.reorderLevel) || a.quantity - b.quantity || a.id - b.id).slice(0, LOWEST);
  const changes = provenChanges(movements, lowest);
  const told = lowest.flatMap((item) => {
    const own = changes.filter((c) => c.id === item.id);
    const fell = own.at(-1);
    if (!fell || fell.to > fell.from) return [];
    const before = own.at(-2);
    const all = before && before.to > before.from ? [before, fell] : [fell];
    if (all.some((c) => levels(Math.max(c.from, c.to), item.reorderLevel) > HIGHEST)) return [];
    return [{ all, drop: levels(fell.from - fell.to, item.reorderLevel) }];
  }).sort((a, b) => b.drop - a.drop).slice(0, PRODUCTS).flatMap(({ all }) => all);
  return told.slice(0, MOST).sort((a, b) => a.at - b.at).map((change) => ({ ...change, text: inWords(change) }));
}
/** What stood there before the first of it. */
export const beginning = (story: Chapter[]) => {
  const start = new Map<number, number>();
  for (const { id, from } of story) if (!start.has(id)) start.set(id, from);
  return start;
};
