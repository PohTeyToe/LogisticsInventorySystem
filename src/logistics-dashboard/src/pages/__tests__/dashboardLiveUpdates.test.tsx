import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { InventoryItem } from '../../types'

// Synthetic API. Only which reads are sent matters here: the real one counts them all against one limit.
// With `hold` on, a reply waits in `replies`. With `down` on, the stock can't be read.
const server = vi.hoisted(() => ({ items: [] as InventoryItem[], down: false, lowStock: 0, reads: [] as string[], hold: false, replies: [] as (() => void)[] }))

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string) => {
      server.reads.push(url)
      if (server.hold) await new Promise<void>((resolve) => { server.replies.push(resolve) })
      switch (url) {
        case '/api/report/valuation':
          return { data: { totalItems: server.items.length, totalValue: 0, categoryBreakdown: [], warehouseBreakdown: [] } }
        case '/api/inventory':
          if (server.down) throw new Error('Not now')
          return { data: { items: [...server.items], totalCount: server.items.length, page: 1, pageSize: 100, totalPages: 1 } }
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
  server.items = []
  server.down = false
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
  it('reads each view once for a delivery of 27 order lines', async () => {
    renderPage()
    await pass(100)
    expect(server.reads.sort()).toEqual(['/api/inventory', '/api/purchaseorder', '/api/stockmovement'])
    server.reads = []

    // What the API sends for it: the order, then every item.
    act(() => {
      send('PurchaseOrderUpdated', { orderId: 3, status: 'Delivered' })
      for (let line = 0; line < 27; line++) send('InventoryUpdated', { itemId: line, action: 'PurchaseOrderDelivered' })
    })
    await pass(1000)

    expect(server.reads.sort()).toEqual(['/api/inventory', '/api/purchaseorder', '/api/stockmovement'])
  })

  it('does not call a list empty before it has arrived, and says when it cannot come', async () => {
    server.hold = true
    renderPage()
    await pass(100)
    const page = () => document.body.textContent
    expect(page()).toMatch(/Bringing in the stock/)
    expect(page()).not.toMatch(/No recent|nothing on the floor/)

    await act(async () => server.replies.forEach((reply) => reply()))
    await pass(100)
    expect(page()).toMatch(/There is nothing on the floor yet/)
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
    expect(server.reads).toEqual(['/api/inventory'])

    act(() => send('InventoryUpdated'))
    server.hold = false
    await act(async () => server.replies.forEach((reply) => reply()))
    await pass(5000) // Not at once: many changes elsewhere must not use up the visitor's requests.
    expect(server.reads).toEqual(['/api/inventory', '/api/inventory'])
  })

  it('still reads the changed views when the user leaves at once and comes back', async () => {
    const show = renderPage()
    await pass(100)
    server.reads = []

    act(() => send('StockMovementCreated'))
    show(<p>Another page</p>)
    show(<Dashboard />)
    await pass(1000)

    expect(server.reads.sort()).toEqual(['/api/inventory', '/api/stockmovement'])
  })

  describe('with products on the floor', () => {
    const product = (id: number, quantity = 10) => ({ id, sku: `S${id}`, name: `Part ${id}`, quantity, unitPrice: 2, reorderLevel: 4, categoryName: 'Tools', warehouseName: 'West' }) as InventoryItem
    const said = () => screen.getByText(/of \d+$/).parentElement!.textContent

    it('shows a stack that was added, went low or was deleted elsewhere', async () => {
      server.items = [product(1), product(2)]
      renderPage()
      await pass(3000)
      expect(said()).toBe('No stack of 2 need reordering now.')
      server.items = [product(1), product(2, 4), product(3)]
      act(() => send('InventoryUpdated', { itemId: 3, action: 'Created' }))
      await pass(3000)
      expect(said()).toBe('1 stack of 3 needs reordering now.')
      expect(document.querySelector('[data-stack="2"]')).toHaveAttribute('data-low')
      server.items = [product(1)]
      act(() => send('InventoryUpdated', { itemId: 3, action: 'Deleted' }))
      await pass(6000)
      expect(document.querySelectorAll('[data-stack]')).toHaveLength(1)
    })
  })
})
