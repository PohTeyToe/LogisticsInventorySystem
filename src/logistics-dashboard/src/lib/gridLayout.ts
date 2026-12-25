// Shim for react-grid-layout with verbatimModuleSyntax
// The library uses CJS exports that don't map cleanly to ESM
import ReactGridLayout from 'react-grid-layout';

// In CJS, the module exports an object with Responsive and WidthProvider as properties
// but TypeScript sees the default export as the class component
const RGL = ReactGridLayout as unknown as {
  Responsive: typeof ReactGridLayout;
  WidthProvider: <P>(component: React.ComponentType<P>) => React.ComponentType<Omit<P, 'width'>>;
};

export const ResponsiveGridLayout = RGL.WidthProvider(RGL.Responsive);

export interface GridLayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  static?: boolean;
}

export type GridLayouts = Record<string, GridLayoutItem[]>;

export const GRID_ROW_HEIGHT = 30;
export const GRID_GAP = 16;

/** How many grid rows it takes to show this many pixels. */
export function rowsForHeight(height: number): number {
  return Math.ceil((height + GRID_GAP) / (GRID_ROW_HEIGHT + GRID_GAP));
}

/**
 * The saved layouts with one widget at least `rows` high, which is also as small as it can be resized.
 * Everything below it moves down as far, so the order is the same after the grid has closed the gaps.
 */
export function growWidget(saved: GridLayouts, id: string, rows: number): GridLayouts {
  const shown: GridLayouts = {};
  for (const [size, items] of Object.entries(saved)) {
    const widget = items.find((item) => item.i === id);
    if (!widget) {
      shown[size] = items;
      continue;
    }
    const end = widget.y + widget.h;
    const extra = Math.max(0, rows - widget.h);
    shown[size] = items.map((item) => {
      if (item === widget) return { ...item, h: item.h + extra, minH: Math.max(item.minH ?? 1, rows) };
      return item.y >= end ? { ...item, y: item.y + extra } : item;
    });
  }
  return shown;
}

/**
 * What to save when the grid reports `next` after it was given `shown`, which is `growWidget` of `saved`.
 * The added height depends on the window, so it is not saved. A height the user chose is.
 *
 * During a drag the grid ignores new layouts. The height it then reports belongs to the `minH` reported with it, not to
 * the rows the widget needs by now.
 */
export function layoutsToSave(next: GridLayouts, shown: GridLayouts, saved: GridLayouts, id: string): GridLayouts {
  const result: GridLayouts = {};
  for (const [size, items] of Object.entries(next)) {
    // The grid hands back the layouts of the other window sizes as they were given to it.
    if (items === shown[size]) {
      result[size] = saved[size];
      continue;
    }
    const before = saved[size]?.find((item) => item.i === id);
    result[size] = !before ? items : items.map((item) => {
      if (item.i !== id) return item;
      const smallest = item.minH ?? 1;
      const chosen = item.h > smallest || before.h > smallest;
      return { ...item, h: chosen ? item.h : before.h, minH: before.minH };
    });
  }
  return result;
}
