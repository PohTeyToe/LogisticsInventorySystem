import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Synthetic API. Only which reads are sent matters here: the real one counts them all against one limit.
// With `hold` on, a reply waits in `replies`.
const server = vi.hoisted(() => ({ lowStock: 0, reads: [] as string[], hold: false, replies: [] as (() => void)[] }))

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string) => {
      server.reads.push(url)
      if (server.hold) await new Promise<void>((resolve) => { server.replies.push(resolve) })
      switch (url) {
        case '/api/report/valuation':
          return { data: { totalItems: 0, totalValue: 0, categoryBreakdown: [], warehouseBreakdown: [] } }
        case '/api/inventory':
          return { data: { items: [], totalCount: 0, page: 1, pageSize: 100, totalPages: 0 } }
        case '/api/report/low-stock':
          return { data: Array.from({ length: server.lowStock }, (_, itemId) => ({ itemId, sku: `S${itemId}`, name: `Item ${itemId}` })) }
        default:
          return { data: [] }
      }
    },
  },
}))

vi.mock('recharts', () => {
  const Nothing = () => null
  return {
    ResponsiveContainer: Nothing, BarChart: Nothing, Bar: Nothing, XAxis: Nothing, YAxis: Nothing, Tooltip: Nothing,
  }
})

import Dashboard from '../Dashboard'
import { SignalRContext } from '../../contexts/signalRContextDef'

const handlers = new Map<string, (about?: object) => void>()
const live = {
  status: 'connected' as const,
  on: (event: string, handler: (about?: object) => void) => {
    handlers.set(event, handler)
    return () => { handlers.delete(event) }
  },
}
const send = (event: string, about?: object) => handlers.get(event)?.(about)
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

function renderPage() {
  // The app's stale time, so that a view taken for current is not read again on a visit.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  const wrap = (page: React.ReactNode) => (
    <QueryClientProvider client={client}>
      <SignalRContext.Provider value={live}>
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={{}} />}>
              <Route path="*" element={page} />
            </Route>
          </Routes>
        </MemoryRouter>
      </SignalRContext.Provider>
    </QueryClientProvider>
  )
  const { rerender } = render(wrap(<Dashboard />))
  return (page: React.ReactNode) => rerender(wrap(page))
}

beforeEach(() => {
  vi.useFakeTimers()
  server.lowStock = 0
  server.reads = []
  server.hold = false
  server.replies = []
  handlers.clear()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Dashboard live updates', () => {
  it('announces a low stock item that comes up, but not the ones on the first list', async () => {
    server.lowStock = 6
    renderPage()
    await pass(100)
    expect(screen.getByText('Low Stock Actions')).toHaveTextContent(/^Low Stock Actions\s*6$/) // Not 16.
    expect(screen.queryByText(/new low stock alert/)).not.toBeInTheDocument()

    server.lowStock = 7
    act(() => send('InventoryUpdated'))
    await pass(1000)
    expect(screen.getByText('1 new low stock alert detected')).toBeInTheDocument()
  })

  it('reads each view once for a delivery of 27 order lines', async () => {
    renderPage()
    await pass(100)
    expect(server.reads).toHaveLength(7)
    server.reads = []

    // What the API sends for it: the order, then every item.
    act(() => {
      send('PurchaseOrderUpdated', { orderId: 3, status: 'Delivered' })
      for (let line = 0; line < 27; line++) send('InventoryUpdated', { itemId: line, action: 'PurchaseOrderDelivered' })
    })
    await pass(1000)

    expect(server.reads.sort()).toEqual([
      '/api/inventory', '/api/purchaseorder', '/api/report/low-stock', '/api/report/valuation', '/api/stockmovement',
    ])
  })

  it('does not call a list empty before it has arrived', async () => {
    server.hold = true
    renderPage()
    await pass(100)
    // The reports first, as when the API has just woken up.
    const reports = server.reads.flatMap((url, i) => url.startsWith('/api/report') ? [server.replies[i]] : [])
    await act(async () => reports.forEach((reply) => reply()))
    await pass(100)
    const page = () => document.body.textContent
    expect(page()).not.toMatch(/No warehouses|No recent|No purchase orders|0\.0%/)
    expect(screen.getByText('Open Purchase Orders')).toBeInTheDocument()

    await act(async () => server.replies.forEach((reply) => reply()))
    await pass(100)
    expect(page()).toMatch(/No warehouses configured/)
    expect(page()).toMatch(/No recent activity/)
  })

  // The answers under way may be older than the second change.
  it('reads again when an event arrives during a read', async () => {
    renderPage()
    await pass(100)
    server.reads = []
    server.hold = true

    act(() => send('InventoryUpdated'))
    await pass(600)
    expect(server.reads).toHaveLength(4)

    act(() => send('InventoryUpdated'))
    server.hold = false
    await act(async () => server.replies.forEach((reply) => reply()))
    await pass(5000) // Not at once: many changes elsewhere must not use up the visitor's requests.
    expect(server.reads).toHaveLength(8)
  })

  it('still reads the changed views when the user leaves at once and comes back', async () => {
    const show = renderPage()
    await pass(100)
    server.reads = []

    act(() => send('StockMovementCreated'))
    show(<p>Another page</p>)
    show(<Dashboard />)
    await pass(1000)

    expect(server.reads.sort()).toEqual([
      '/api/inventory', '/api/report/low-stock', '/api/report/valuation', '/api/stockmovement', '/api/warehouse',
    ])
  })
})
