import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'

// Synthetic API with the real one's rules: 400 above 100 items a page, and the newest 50 movements unless asked otherwise.
const server = vi.hoisted(() => ({
  items: [] as { id: number; sku: string; name: string; quantity: number; unitPrice: number }[],
  movements: [] as { id: number; itemName: string; itemSku: string; type: string; quantity: number; timestamp: string }[],
  pages: [] as number[],
  down: [] as string[],
  slow: [] as string[],
  beforePage: (() => {}) as (page: number) => void | Promise<void>,
}))

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string, config?: { params?: { page: number; pageSize: number; limit?: number } }) => {
      if (server.slow.includes(url)) await new Promise(() => {})
      if (server.down.includes(url)) throw new Error('Synthetic failure')
      switch (url) {
        case '/api/inventory': {
          const { page, pageSize } = config!.params!
          server.pages.push(page)
          if (pageSize > 100) throw new Error('PageSize must be between 1 and 100.')
          await server.beforePage(page)
          const items = server.items.slice((page - 1) * pageSize, page * pageSize)
          return { data: { items, totalCount: server.items.length, page, pageSize, totalPages: Math.ceil(server.items.length / pageSize) } }
        }
        case '/api/stockmovement':
          return { data: [...server.movements].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, config?.params?.limit ?? 50) }
        default:
          return { data: { totalItems: 1, totalValue: 400, categoryBreakdown: [{ categoryName: 'Parts', itemCount: 1, totalValue: 400 }], warehouseBreakdown: [] } }
      }
    },
  },
}))

// jsdom has no layout, so the charts print the rows they were given.
vi.mock('recharts', () => {
  const Chart = ({ data }: { data?: { sku?: string }[] }) => <div>{data?.map((row) => row.sku).join(' ')}</div>
  const Nothing = () => null
  return {
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    ComposedChart: Chart, AreaChart: Chart, Treemap: Nothing,
    Bar: Nothing, Line: Nothing, Area: Nothing, XAxis: Nothing, YAxis: Nothing, Tooltip: Nothing,
  }
})

import Analytics from '../Analytics'

const makeItems = (count: number) => Array.from({ length: count }, (_, n) => ({
  id: n + 1, sku: `SYN-${n + 1}`, name: `Item ${n + 1}`, quantity: (n + 1) % 2, unitPrice: n + 1,
}))

// Oldest first, a day apart. The first is a large OUT, and the rest take turns: OUT 2, IN 1, ADJUSTMENT 9.
const makeMovements = (count: number) => Array.from({ length: count }, (_, n) => {
  const [type, quantity] = n === 0 ? ['OUT', 1000] : [['OUT', 2], ['IN', 1], ['ADJUSTMENT', 9]][(n - 1) % 3] as [string, number]
  const name = n === 0 ? 'Oldest' : 'Mover'
  return { id: n + 1, itemName: name, itemSku: name.toUpperCase(), type, quantity, timestamp: new Date(Date.UTC(2026, 9, 1 + n)).toISOString() }
})

function renderPage(retry: number | false = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 0 } } })
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          <Route element={<Outlet context={{}} />}>
            <Route path="*" element={<Analytics />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...view, client }
}

beforeEach(() => {
  server.items = makeItems(201)
  server.movements = makeMovements(2)
  server.pages = []
  server.down = []
  server.slow = []
  server.beforePage = () => {}
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // Finish the number animations at once.
  vi.stubGlobal('requestAnimationFrame', (done: (time: number) => void) => setTimeout(() => done(performance.now() + 5000), 0))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
})

afterEach(() => {
  onlineManager.setOnline(true)
})

describe('Analytics with every inventory size', () => {
  // Odd items are in stock, so the share differs once any page is missing.
  it.each([
    [0, [1], '0.0%'],
    [1, [1], '100.0%'],
    [100, [1], '50.0%'],
    [101, [1, 2], '50.5%'],
    [201, [1, 2, 3], '50.2%'],
  ])('counts all %i items', async (count, pages, inStock) => {
    server.items = makeItems(count)
    renderPage()

    expect(await screen.findByText(inStock)).toBeInTheDocument()
    expect(screen.queryByText('No inventory data for ABC analysis') !== null).toBe(count === 0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(server.pages).toEqual(pages)
  })
})

describe('Analytics says which movements its figures cover', () => {
  // Each label must sit in its own card.
  const card = (title: string) => screen.getByText(title).parentElement!.parentElement!.textContent
  const heading = (title: string) => screen.getByText(title).textContent

  // Stock value is 400, so turnover is OUT units / 4. The oldest movement alone adds 250.
  it.each([
    [0, 'no movements', 'no movements', 'no movements', '0.00', false],
    [1, '1 OUT of latest 1 movement', '0 IN of latest 1 movement', '1 IN or OUT of latest 1 movement', '250.00', true],
    [49, '17 OUT of latest 49 movements', '16 IN of latest 49 movements', '33 IN or OUT of latest 49 movements', '258.00', true],
    [50, '18 OUT of latest 50 movements', '16 IN of latest 50 movements', '34 IN or OUT of latest 50 movements', '258.50', true],
    [51, '17 OUT of latest 50 movements', '17 IN of latest 50 movements', '34 IN or OUT of latest 50 movements', '8.50', false],
  ])('with %i recorded: %s', async (count, outScope, inScope, bothScope, turnover, oldestCounted) => {
    server.movements = makeMovements(count)
    renderPage()

    await screen.findByText(turnover)
    expect(card('Inventory Turnover')).toBe(`Inventory Turnover${turnover}${outScope}`)
    await waitFor(() => expect(card('Avg Days to Restock')).toBe(`Avg Days to Restock${count > 2 ? '3d' : 'N/A'}${inScope}`))
    expect(/movement/.test(`${card('Stock Accuracy')}${card('Carrying Cost')}`)).toBe(false)
    expect(heading('Stock Movement Trends')).toBe(`Stock Movement Trends${bothScope}`)
    expect(heading('Top Movers by Volume')).toBe(`Top Movers by VolumeTop 10 from ${bothScope}`)
    expect(screen.queryByText('OLDEST') !== null).toBe(oldestCounted)
  })

  it('ranks Top Movers by the IN and OUT units of the newest 50 only', async () => {
    server.movements = makeMovements(51)
    renderPage()

    const row = (await screen.findByText('MOVER')).parentElement!
    expect([...row.children].map((cell) => cell.textContent)).toEqual(['MOVER', 'Mover', '+17', '-34', '-17', 'Net Out'])
  })

  it('follows the newest 50 through each refresh', async () => {
    server.movements = makeMovements(1)
    const { client } = renderPage()
    await screen.findByText('250.00')

    const receipts = makeMovements(51).slice(1).map((m) => ({ ...m, type: 'IN' }))
    server.movements = [...server.movements, ...receipts]
    void client.invalidateQueries({ queryKey: ['stockMovements'] })

    await waitFor(() => expect(card('Inventory Turnover')).toBe('Inventory Turnover0.000 OUT of latest 50 movements'))
    expect(heading('Top Movers by Volume')).toBe('Top Movers by VolumeTop 10 from 50 IN or OUT of latest 50 movements')

    // Still 50 movements, but a different mix.
    const sales = [1, 2, 3].map((n) => ({ ...receipts[0], id: 100 + n, type: 'OUT', quantity: 400, timestamp: `2026-12-0${n}T00:00:00Z` }))
    server.movements = [...server.movements, ...sales]
    void client.invalidateQueries({ queryKey: ['stockMovements'] })

    await waitFor(() => expect(card('Inventory Turnover')).toBe('Inventory Turnover300.003 OUT of latest 50 movements'))
  })
})

describe('Analytics when something fails', () => {
  it('says so when a middle page fails, then loads everything on request', async () => {
    server.beforePage = (page) => { if (page === 2) throw new Error('Synthetic failure') }
    renderPage()

    expect(await screen.findByText(/Could not load: inventory items\./)).toBeInTheDocument()
    expect(server.pages).toEqual([1, 2])
    expect(screen.queryByText('No inventory data for ABC analysis')).not.toBeInTheDocument()
    expect(screen.queryByText('Stock Accuracy')).not.toBeInTheDocument()
    expect(await screen.findByText('Mover')).toBeInTheDocument()

    server.beforePage = () => {}
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('50.2%')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('recovers from one failed page without a message', async () => {
    let failures = 1
    server.beforePage = (page) => { if (page === 2 && failures-- > 0) throw new Error('Synthetic failure') }
    renderPage(1)

    expect(await screen.findByText('50.2%')).toBeInTheDocument()
    expect(server.pages).toEqual([1, 2, 1, 2, 3])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('loads every failed source again on request', async () => {
    server.down = ['/api/inventory', '/api/stockmovement', '/api/report/valuation']
    renderPage()
    await screen.findByText(/Could not load: inventory items, stock movements, inventory valuation\./)

    server.down = []
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('50.2%')).toBeInTheDocument()
    expect(screen.getByText('$100')).toBeInTheDocument() // A quarter of the 400 in stock.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('retries a failed source while another is still loading', async () => {
    server.down = ['/api/inventory']
    server.slow = ['/api/report/valuation']
    renderPage()
    await screen.findByText(/Could not load: inventory items\./)

    server.down = []
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/SYN-201/)).toBeInTheDocument()
  })

  it.each([
    ['/api/stockmovement', 'stock movements', ['Top Movers by Volume', 'Stock Movement Trends'], 'ABC Analysis (Pareto)'],
    ['/api/report/valuation', 'inventory valuation', ['Category Value Distribution'], 'Top Movers by Volume'],
  ])('%s: hides only the charts that need it', async (url, name, hidden, kept) => {
    server.down = [url]
    renderPage()

    expect(await screen.findByText(new RegExp(`Could not load: ${name}\\.`))).toBeInTheDocument()
    hidden.forEach((title) => expect(screen.queryByText(title)).not.toBeInTheDocument())
    expect(screen.queryByText('Carrying Cost')).not.toBeInTheDocument()
    expect(screen.getByText(kept)).toBeInTheDocument()
  })

  it('keeps the last figures when a refresh fails', async () => {
    const { client } = renderPage()
    await screen.findByText('50.2%')
    server.down = ['/api/inventory']
    void client.invalidateQueries({ queryKey: ['inventory'] })

    expect(await screen.findByText(/Could not refresh: inventory items\./)).toBeInTheDocument()
    expect(screen.getByText('50.2%')).toBeInTheDocument()
  })

  it('says so when the inventory keeps changing while it loads', async () => {
    server.beforePage = () => { server.items = server.items.slice(1) }
    renderPage()

    expect(await screen.findByText(/Some items may be missing/)).toBeInTheDocument()
    expect(server.pages).toEqual([1, 2, 1, 2])

    let answer = () => {}
    server.beforePage = (page) => page === 1 ? new Promise((resolve) => { answer = resolve }) : undefined
    const again = screen.getByRole<HTMLButtonElement>('button', { name: 'Try again' })
    fireEvent.click(again)
    await waitFor(() => expect(again.disabled).toBe(true))
    answer()
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('shows no summary figures until every source has answered', async () => {
    server.slow = ['/api/report/valuation']
    renderPage()

    expect(await screen.findByText('Mover')).toBeInTheDocument()
    await screen.findByText(/SYN-201/)
    expect(screen.queryByText('Carrying Cost')).not.toBeInTheDocument()
  })

  it('says so while offline, and loads once the connection returns', async () => {
    onlineManager.setOnline(false)
    renderPage()

    expect(await screen.findByText(/You are offline/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.queryByText('No inventory data for ABC analysis')).not.toBeInTheDocument()
    expect(screen.queryByText('No movement data available')).not.toBeInTheDocument()
    expect(screen.queryByText('No category data available')).not.toBeInTheDocument()
    expect(screen.queryByText('No movement data')).not.toBeInTheDocument()
    expect(screen.queryByText('Stock Accuracy')).not.toBeInTheDocument()

    onlineManager.setOnline(true)
    expect(await screen.findByText('50.2%')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says so when "Try again" is pressed offline', async () => {
    server.down = ['/api/inventory']
    renderPage()
    await screen.findByText(/Could not load: inventory items\./)
    onlineManager.setOnline(false)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByText(/You are offline/)).toBeInTheDocument()
  })

  it('keeps the figures and says so when a refresh waits for the connection', async () => {
    const { client } = renderPage()
    await screen.findByText('50.2%')
    onlineManager.setOnline(false)
    void client.invalidateQueries({ queryKey: ['reports'] })

    expect(await screen.findByText(/You are offline/)).toBeInTheDocument()
    expect(screen.getByText('50.2%')).toBeInTheDocument()
  })
})

it('stops reading pages after the user leaves', async () => {
  let answer = () => {}
  server.beforePage = () => new Promise((resolve) => { answer = resolve })
  const { unmount } = renderPage()
  await waitFor(() => expect(server.pages).toEqual([1]))
  unmount()
  answer()
  await new Promise((resolve) => setTimeout(resolve, 20))

  expect(server.pages).toEqual([1])
})
