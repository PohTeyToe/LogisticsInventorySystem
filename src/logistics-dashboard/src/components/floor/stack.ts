import { drawingOf, shapeOf } from './goods';

/** Products that have landed on the floor in this visit. They stand there when the floor is shown again. */
export const landed = new Set<string>();

/** Someone who asked for less motion gets the result without the way there. */
export const wantsStillness = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const NICE = [1, 2, 3, 5, 10, 15, 20, 25, 50, 100, 200, 250, 500, 1000];

/** Counts are compared by how often they cover the reorder level, so one line on the floor fits every product. */
export const levels = (quantity: number, reorderLevel: number) => (reorderLevel > 0 ? quantity / reorderLevel : quantity > 0 ? 2 : 0);

/** Low stock as everywhere in the app: at or below the reorder level. */
export const isLow = (item: { quantity: number; reorderLevel: number }) => item.quantity <= item.reorderLevel;

/** How many units one drawn piece stands for: the fewest that leave it tall enough to see what it is. */
export function unitsPerPiece(sku: string, reorderLevel: number, width: number, line: number) {
  if (reorderLevel <= 0) return 1;
  const perUnit = line / reorderLevel;
  const smallest = Math.min(Math.max(width * shapeOf(sku) * 0.62, 5), line / 3);
  return NICE.find((n) => n * perUnit >= smallest) ?? Math.ceil(smallest / perUnit);
}

/** A little out of line, as goods are, but the same each time. */
const nudge = (seed: number, i: number) => Math.sin(seed * 12.9 + i * 78.2) * 0.9;

export interface StackShape {
  height: number;
  pieces: number;
  pieceHeight: number;
  svg: string;
}

/** The pieces of one stack from the floor up, in a box of `width` by `height`. The top one is cut when it is not full. */
export function drawStack(sku: string, quantity: number, reorderLevel: number, width: number, line: number, seed: number, limit = Infinity): StackShape {
  const units = unitsPerPiece(sku, reorderLevel, width, line);
  const perUnit = reorderLevel > 0 ? line / reorderLevel : (line * 2) / Math.max(quantity, 1);
  const pieceHeight = reorderLevel > 0 ? units * perUnit : line / 3;
  const height = Math.min(reorderLevel > 0 ? quantity * perUnit : quantity > 0 ? line * 2 : 0, limit);
  const pieces = height > 0 ? Math.ceil(height / pieceHeight - 0.001) : 0;
  const draw = drawingOf(sku);
  let svg = '';
  for (let i = 0; i < pieces; i++) {
    const full = Math.min(pieceHeight, height - i * pieceHeight);
    svg += `<g transform="translate(${(1.5 + nudge(seed, i)).toFixed(1)} ${(height - i * pieceHeight - full).toFixed(1)})">${draw(width - 3, full, i)}</g>`;
  }
  return { height, pieces, pieceHeight, svg };
}

/** On a gauge, two pieces reach the reorder level, whatever the product is. */
export const PER_LEVEL = 2;

/** How many pieces stand for a stock. They are always whole, and more than two only when the stock is above the level. */
export function wholePieces(quantity: number, reorderLevel: number) {
  if (quantity <= 0) return 0;
  const pieces = Math.round(levels(quantity, reorderLevel) * PER_LEVEL);
  return isLow({ quantity, reorderLevel }) ? Math.min(PER_LEVEL, Math.max(1, pieces)) : Math.max(PER_LEVEL + 1, pieces);
}
