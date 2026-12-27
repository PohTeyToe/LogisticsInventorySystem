import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string) => {
      if (url === '/api/inventory') return { data: { items: [], totalCount: 0, page: 1, pageSize: 100, totalPages: 0 } }
      if (url === '/api/report/valuation') {
        return { data: { totalItems: 0, totalQuantity: 0, totalValue: 0, categoryBreakdown: [], warehouseBreakdown: [] } }
      }
      return { data: [] }
    },
  },
}))

import Dashboard from '../Dashboard'

const LAYOUT = 'logistics-dashboard-layout-v3'
const FOUR_ROWS = 161 // Height of the cards in pixels, without the drag handle.
const FIVE_ROWS = 200
const SIX_COLUMNS = 632 // The grid is 1280 px wide here, because jsdom has no layout.

let stored: Record<string, string>
let cardsHeight: number
let measured: () => void

/** The cards now need this height. */
const measure = (height: number) => act(() => { cardsHeight = height; measured() })

beforeEach(() => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => { stored[key] = value },
    removeItem: (key: string) => { delete stored[key] },
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { measured = callback }
    observe() {}
    disconnect() {}
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => cardsHeight)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// The real grid ignores new layouts during a drag, so it reports the height and minimum from before the cards wrapped.
it.each([
  { name: 'only wider', w: 6, from: FIVE_ROWS, to: FOUR_ROWS, x: SIX_COLUMNS, y: 0, saved: { w: 12, h: 3 }, shown: '168px', below: 4 },
  { name: 'wider and 2 rows higher', w: 6, from: FIVE_ROWS, to: FOUR_ROWS, x: SIX_COLUMNS, y: 92, saved: { w: 12, h: 7 }, shown: '306px', below: 7 },
  { name: 'narrower and 1 row higher', w: 12, from: FOUR_ROWS, to: FIVE_ROWS, x: -SIX_COLUMNS, y: 46, saved: { w: 6, h: 5 }, shown: '214px', below: 0 },
])('saves only the height the user chose when the cards wrap during a resize: $name', async ({ w, from, to, x, y, saved, shown, below }) => {
  stored = {
    'logistics-dashboard-locked': 'false',
    [LAYOUT]: JSON.stringify({
      lg: [{ i: 'kpi', x: 0, y: 0, w, h: 3, minH: 3 }, { i: 'movements', x: 6, y: w === 12 ? 3 : 0, w: 6, h: 7, minH: 4 }],
    }),
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Routes>
          <Route element={<Outlet context={{}} />}>
            <Route path="*" element={<Dashboard />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const widget = (await screen.findByText('Total Items')).closest<HTMLElement>('.react-grid-item')!
  const handle = widget.querySelector('.react-resizable-handle')!
  measure(from)
  expect(widget.style.height, 'setup: the cards were measured').toBe(from === FIVE_ROWS ? '214px' : '168px')

  fireEvent.mouseDown(handle, { clientX: 0, clientY: 0 })
  fireEvent.mouseMove(document, { clientX: x, clientY: y })
  measure(to)
  fireEvent.mouseUp(document, { clientX: x, clientY: y })

  const [kpi, movements] = JSON.parse(stored[LAYOUT]).lg
  expect(kpi).toMatchObject({ x: 0, y: 0, ...saved, minH: 3 })
  expect(movements).toMatchObject({ x: 6, y: below, w: 6, h: 7, minH: 4 })
  expect(widget.style.height).toBe(shown)
})
