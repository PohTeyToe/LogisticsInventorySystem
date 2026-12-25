import type { StockMovement } from '../types';

/** An adjustment holds the quantity that was counted, not a change. */
export function movementQuantity({ type, quantity }: Pick<StockMovement, 'type' | 'quantity'>): string {
  const units = quantity.toLocaleString();
  return type === 'IN' ? `+${units}` : type === 'OUT' ? `-${units}` : `set to ${units}`;
}

/** Day and time in the reader's own time zone, short enough for a narrow table. */
export const movementTime = (timestamp: string) =>
  new Date(timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
