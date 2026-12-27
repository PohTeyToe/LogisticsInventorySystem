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

/** Where every widget of the first dashboard was, as it was saved for every visitor who only looked at it. */
const FIRST_DASHBOARD: Record<string, Record<string, [x: number, y: number, w: number, h: number]>> = {
  lg: { kpi: [0, 0, 12, 3], movements: [0, 3, 6, 9], warehouses: [6, 3, 3, 9], activity: [9, 3, 3, 9], chart: [0, 12, 6, 8], pipeline: [6, 12, 6, 8], heatmap: [0, 20, 12, 11] },
  md: { kpi: [0, 0, 12, 3], movements: [0, 3, 12, 8], warehouses: [0, 11, 6, 9], activity: [6, 11, 6, 9], chart: [0, 20, 6, 8], pipeline: [6, 20, 6, 8], heatmap: [0, 28, 12, 11] },
  sm: { kpi: [0, 0, 12, 5], movements: [0, 5, 12, 8], warehouses: [0, 13, 12, 9], activity: [0, 22, 12, 9], chart: [0, 31, 12, 8], pipeline: [0, 39, 12, 8], heatmap: [0, 47, 12, 11] },
};

function isFirstDashboard(saved: GridLayouts): boolean {
  return Object.entries(saved).every(([size, items]) => {
    const first = FIRST_DASHBOARD[size];
    if (!first || items.length !== Object.keys(first).length) return false;
    // The summary cards grow with the window and push everything below them down, so only the distances below them count.
    const below = (y: number, all: number[]) => y - Math.min(...all);
    const ys = items.filter((item) => item.i !== 'kpi').map((item) => item.y);
    const firstYs = Object.entries(first).filter(([id]) => id !== 'kpi').map(([, at]) => at[1]);
    return items.every((item) => {
      const at = first[item.i];
      if (!at) return false;
      return item.i === 'kpi' || (item.x === at[0] && item.w === at[2] && item.h === at[3] && below(item.y, ys) === below(at[1], firstYs));
    });
  });
}

/**
 * An arrangement from the first dashboard, for this one. Nobody chose the one that was saved by itself, so that gives
 * way to the new default. One that somebody made keeps its places and widths, without the widgets that are gone. What the
 * others show has grown, so they are at least as high as they are by default, and the grid moves the rest down.
 */
export function fromFirstDashboard(saved: GridLayouts, defaults: GridLayouts): GridLayouts {
  if (isFirstDashboard(saved)) return defaults;
  return Object.fromEntries(Object.entries(defaults).map(([size, widgets]) => {
    const kept = widgets.map((widget) => {
      const before = saved[size]?.find((item) => item.i === widget.i);
      return before ? { ...widget, x: before.x, y: before.y, w: before.w, h: Math.max(before.h, widget.h) } : { ...widget, y: 1_000 + widget.y };
    });
    return [size, saved[size]?.length ? closeGaps(kept) : widgets];
  }));
}

const COLUMNS = 12;

/** A widget that is gone leaves a hole, and one that has grown makes it larger. Whatever would stand far below such a hole goes into it. */
function closeGaps(widgets: GridLayoutItem[]): GridLayoutItem[] {
  const filled = Array<number>(COLUMNS).fill(0);
  const topAt = (x: number, w: number) => Math.max(...filled.slice(x, x + w));
  return [...widgets].sort((a, b) => a.y - b.y || a.x - b.x).map((widget) => {
    const higher = [0, COLUMNS - widget.w].sort((a, b) => topAt(a, widget.w) - topAt(b, widget.w))[0];
    const x = topAt(widget.x, widget.w) - topAt(higher, widget.w) > 4 ? higher : widget.x;
    const y = topAt(x, widget.w);
    filled.fill(y + widget.h, x, x + widget.w);
    return { ...widget, x, y };
  });
}
