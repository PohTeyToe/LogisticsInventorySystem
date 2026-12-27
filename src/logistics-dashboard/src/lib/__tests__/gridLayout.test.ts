import { describe, it, expect } from 'vitest'
import { fromFirstDashboard, growWidget, layoutsToSave, rowsForHeight, type GridLayouts } from '../gridLayout'

const saved: GridLayouts = {
  lg: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 3, minH: 3 },
    { i: 'movements', x: 0, y: 3, w: 5, h: 7, minH: 4 },
  ],
  sm: [
    { i: 'kpi', x: 0, y: 0, w: 12, h: 5, minH: 3 },
    { i: 'movements', x: 0, y: 5, w: 12, h: 7, minH: 4 },
  ],
}

/** The phone layout as the grid reports it, with the cards at this height. */
const reported = (h: number) => [
  { i: 'kpi', x: 0, y: 0, w: 12, h, minH: 16 },
  { i: 'movements', x: 0, y: h, w: 12, h: 7, minH: 4 },
]

describe('gridLayout', () => {
  it('counts the rows that show a height in full', () => {
    expect(rowsForHeight(168)).toBe(4)
    expect(rowsForHeight(169)).toBe(5)
    expect(rowsForHeight(696)).toBe(16)
  })

  it('grows the widget, moves what is below it and leaves the saved layouts alone', () => {
    const before = structuredClone(saved)
    expect(growWidget(saved, 'kpi', 16).sm).toEqual(reported(16))
    expect(saved).toEqual(before)
  })

  it('does not move a widget beside it', () => {
    const beside: GridLayouts = { lg: [{ i: 'kpi', x: 0, y: 0, w: 6, h: 3 }, { i: 'chart', x: 6, y: 0, w: 6, h: 7 }] }
    expect(growWidget(beside, 'kpi', 4).lg[1]).toEqual(beside.lg[1])
  })

  it('keeps a saved height that is already enough', () => {
    const [kpi, movements] = growWidget(saved, 'kpi', 4).sm
    expect(kpi).toMatchObject({ h: 5, minH: 4 })
    expect(movements.y).toBe(5)
  })

  it('does not save the added height, or anything for another window size', () => {
    const shown = growWidget(saved, 'kpi', 16)
    const result = layoutsToSave({ ...shown, sm: reported(16) }, shown, saved, 'kpi')
    expect(result.sm[0]).toEqual(saved.sm[0])
    expect(result.lg).toBe(saved.lg)
  })

  it('saves a height the user chose, larger or back to the smallest', () => {
    const shown = growWidget(saved, 'kpi', 16)
    const larger = layoutsToSave({ ...shown, sm: reported(18) }, shown, saved, 'kpi')
    expect(larger.sm[0]).toMatchObject({ h: 18, minH: 3 })

    const shownLarger = growWidget(larger, 'kpi', 16)
    const smallest = layoutsToSave({ ...shownLarger, sm: reported(16) }, shownLarger, larger, 'kpi')
    expect(smallest.sm[0]).toMatchObject({ h: 16, minH: 3 })
  })

  it('judges a height by the smallest one the grid allowed, not by what the cards need by now', () => {
    const shown = growWidget(saved, 'kpi', 4)
    const save = (h: number, minH: number) =>
      layoutsToSave({ ...shown, lg: [{ ...saved.lg[0], h, minH }] }, shown, saved, 'kpi').lg[0].h
    expect(save(5, 5)).toBe(3)
    expect(save(7, 5)).toBe(7)
  })

  describe('an arrangement from the first dashboard', () => {
    const at = (i: string, x: number, y: number, w: number, h: number) => ({ i, x, y, w, h, moved: false, static: false })
    // As the first dashboard saved it on every visit, with the summary cards two rows higher on that window.
    const looked: GridLayouts = {
      lg: [at('kpi', 0, 0, 12, 3), at('movements', 0, 5, 6, 9), at('warehouses', 6, 5, 3, 9), at('activity', 9, 5, 3, 9), at('chart', 0, 14, 6, 8), at('pipeline', 6, 14, 6, 8), at('heatmap', 0, 22, 12, 11)],
      md: [at('kpi', 0, 0, 12, 3), at('movements', 0, 3, 12, 8), at('warehouses', 0, 11, 6, 9), at('activity', 6, 11, 6, 9), at('chart', 0, 20, 6, 8), at('pipeline', 6, 20, 6, 8), at('heatmap', 0, 28, 12, 11)],
      sm: [at('kpi', 0, 0, 12, 5), at('movements', 0, 5, 12, 8), at('warehouses', 0, 13, 12, 9), at('activity', 0, 22, 12, 9), at('chart', 0, 31, 12, 8), at('pipeline', 0, 39, 12, 8), at('heatmap', 0, 47, 12, 11)],
    }
    const defaults: GridLayouts = { lg: [{ i: 'kpi', x: 0, y: 0, w: 12, h: 3 }, { i: 'movements', x: 0, y: 3, w: 7, h: 19 }, { i: 'chart', x: 7, y: 3, w: 5, h: 12 }], md: [], sm: [] }

    it('gives way to the new default when nobody made it', () => {
      expect(fromFirstDashboard(looked, defaults)).toBe(defaults)
    })

    it('keeps the places that somebody chose, high enough for what the widgets show now', () => {
      const mine = { ...looked, lg: looked.lg.map((item) => (item.i === 'movements' ? { ...item, x: 6 } : item.i === 'warehouses' ? { ...item, x: 0 } : item.i === 'chart' ? { ...item, h: 15 } : item)) }
      expect(fromFirstDashboard(mine, defaults).lg).toMatchObject([{ i: 'kpi', y: 0 }, { i: 'movements', x: 6, y: 3, w: 6, h: 19 }, { i: 'chart', x: 0, y: 3, w: 6, h: 15 }])
    })

    it('fills the hole that a widget has left', () => {
      const mine = { lg: [at('kpi', 0, 0, 12, 3), at('warehouses', 0, 3, 6, 9), at('movements', 6, 3, 6, 9), at('chart', 6, 12, 6, 8)] }
      expect(fromFirstDashboard(mine, defaults).lg).toMatchObject([{ i: 'kpi' }, { i: 'movements', x: 6, y: 3, h: 19 }, { i: 'chart', x: 0, y: 3 }])
    })
  })
})
