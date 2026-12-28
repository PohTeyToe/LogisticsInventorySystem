import { drawingOf, moved, shapeOf } from './goods';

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
export const nudge = (seed: number, i: number) => Math.sin(seed * 12.9 + i * 78.2) * 0.9;

/** How a stack is measured: the units in one drawn piece, and the pixels that a unit and a piece take. */
export function measure(sku: string, quantity: number, reorderLevel: number, width: number, line: number) {
  if (reorderLevel > 0) {
    const units = unitsPerPiece(sku, reorderLevel, width, line);
    const perUnit = line / reorderLevel;
    return { units, perUnit, pieceHeight: units * perUnit };
  }
  // Nothing to compare with, so any stock is as high as two levels.
  const perUnit = (line * 2) / Math.max(quantity, 1);
  return { units: line / 3 / perUnit, perUnit, pieceHeight: line / 3 };
}

/** The pieces that it takes to draw this many units. */
export const piecesFor = (quantity: number, units: number) => Math.max(0, Math.ceil(quantity / units - 0.001));

/** A hand that has not gone farther than this from where it began has not moved the stack. */
export const SLOP = 6;

/**
 * The units that a hand has pulled when it is this many pixels above where it took the stack, or below it when negative. It
 * depends on nothing but the place, so a hand that goes back to where it began has done nothing.
 */
export const pulledBy = (pixels: number, stock: number, perUnit: number) => {
  const far = Math.max(0, Math.abs(pixels) - SLOP) / perUnit;
  return pixels > 0 ? far : far && Math.max(-stock, -far);
};

/** The pieces of one stack from the floor up, in a box of `width` by `height`. The top one is cut when it is not full. */
export function drawStack(sku: string, quantity: number, reorderLevel: number, width: number, line: number, seed: number, limit = Infinity) {
  const { perUnit, pieceHeight } = measure(sku, quantity, reorderLevel, width, line);
  const height = Math.min(quantity * perUnit, limit);
  const pieces = piecesFor(height, pieceHeight);
  const draw = drawingOf(sku);
  let svg = '';
  for (let i = 0; i < pieces; i++) {
    const full = Math.min(pieceHeight, height - i * pieceHeight);
    svg += `<g>${moved(draw(width - 3, full, i), 1.5 + nudge(seed, i), height - i * pieceHeight - full)}</g>`;
  }
  return { height, pieces, pieceHeight, svg };
}

/** Only what stands between these two counts, drawn as it will stand there. A crane brings it in one load. */
export function drawLoad(sku: string, from: number, to: number, reorderLevel: number, width: number, line: number, seed: number) {
  const { units, perUnit } = measure(sku, to, reorderLevel, width, line);
  const draw = drawingOf(sku);
  let svg = '';
  for (let i = Math.floor(from / units + 0.001); i * units < to; i++) {
    const [low, high] = [Math.max(from, i * units), Math.min(to, (i + 1) * units)];
    if (high > low) svg += moved(draw(width - 3, (high - low) * perUnit, i), 1.5 + nudge(seed, i), (to - high) * perUnit);
  }
  return { height: (to - from) * perUnit, svg };
}

/** Goods that somebody is about to order: a shadow of the pieces. */
export function drawOrdered(sku: string, pieces: number, width: number, pieceHeight: number, seed: number) {
  const draw = drawingOf(sku);
  let svg = '';
  for (let i = 0; i < pieces; i++) svg += moved(draw(width, pieceHeight, i), nudge(seed, i + 50) * 0.5, -(i + 1) * pieceHeight);
  return svg;
}

/** On a gauge, two pieces reach the reorder level, whatever the product is. */
export const PER_LEVEL = 2;

/** How many pieces stand for a stock. They are always whole, and more than two only when the stock is above the level. */
export function wholePieces(quantity: number, reorderLevel: number) {
  if (quantity <= 0) return 0;
  const pieces = Math.round(levels(quantity, reorderLevel) * PER_LEVEL);
  return isLow({ quantity, reorderLevel }) ? Math.min(PER_LEVEL, Math.max(1, pieces)) : Math.max(PER_LEVEL + 1, pieces);
}
