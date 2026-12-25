import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'

const VALUE = '/api/report/valuation'
const ALERTS = '/api/report/low-stock'

// Synthetic API behind the real pages, queries and API modules. An answer is decided when it is asked for, like on a
// real server. For the reports in `held`, the reply then waits in `replies`.
const server = vi.hoisted(() => ({
  valuation: {} as Record<string, unknown>,
  alerts: [] as Record<string, unknown>[],
  down: [] as string[],
  held: [] as string[],
  replies: [] as (() => void)[],
  /** The report reads only. */
  sent: [] as string[],
}))

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string) => {
      if (url === '/api/inventory') return { data: { items: [], totalCount: 0, page: 1, pageSize: 100, totalPages: 0 } }
      if (url === '/api/stockmovement') {
        return { data: [{ id: 1, itemName: 'Moved', itemSku: 'SYN-9', type: 'IN', quantity: 5, reason: '', timestamp: '2026-12-01T00:00:00Z' }] }
      }
      if (!url.startsWith('/api/report/')) return { data: [] }

      server.sent.push(url)
      const failed = server.down.includes(url)
      const data = url === '/api/report/valuation' ? server.valuation : server.alerts
      if (server.held.includes(url)) await new Promise<void>((resolve) => { server.replies.push(resolve) })
      if (failed) throw new Error('Synthetic failure')
      return { data }
    },
  },
}))

const files = vi.hoisted(() => ({ saved: [] as unknown[][] }))
vi.mock('../../utils/exportCsv', () => ({ exportToCsv: (file: string, _headers: string[], rows: unknown[][]) => { files.saved.push([file, rows]) } }))
vi.mock('../../utils/exportPdf', () => ({
  exportTableToPdf: (title: string, _headers: string[], rows: unknown[][], file: string) => { files.saved.push([title, file, rows]) },
}))

// jsdom has no layout, so the charts print the names they were given.
vi.mock('recharts', () => {
  const Names = ({ data }: { data: { name: string }[] }) => <div>{data.map(({ name }) => name).join(' ')}</div>
  const Children = ({ children }: { children: ReactNode }) => <div>{children}</div>
  const Nothing = () => null
  return {
    ResponsiveContainer: Children, PieChart: Children, BarChart: Names, Pie: Names,
    Bar: Nothing, Cell: Nothing, XAxis: Nothing, YAxis: Nothing, Tooltip: Nothing,
  }
})

import Dashboard from '../Dashboard'
import Reports from '../Reports'
import { reportKeys } from '../../hooks/queries/useReportQueries'
import { invalidateStock } from '../../hooks/queries/stockWrites'
import { createQueryClient } from '../../lib/queryClient'

const breakdown = (name: string) => [{ [name]: name === 'categoryName' ? 'Parts' : 'East', itemCount: 12, totalValue: 900 }]
const FULL = {
  totalItems: 12, totalQuantity: 40, totalValue: 900,
  categoryBreakdown: breakdown('categoryName'), warehouseBreakdown: breakdown('warehouseName'),
}
const EMPTY = { totalItems: 0, totalQuantity: 0, totalValue: 0, categoryBreakdown: [], warehouseBreakdown: [] }
const LOW = [{ itemId: 7, sku: 'SYN-7', name: 'Widget', currentQuantity: 3, reorderLevel: 10, warehouseName: 'East' }]

// `value` and `alerts` are the labels of summary cards.
const dashboard = {
  page: 'Dashboard', element: <Dashboard />, value: 'Inventory Value', alerts: 'Low Stock Alerts',
  table: 'Low Stock Actions', chart: 'Inventory Value by Category', noData: 'No category data available',
}
const reports = {
  page: 'Reports', element: <Reports />, value: 'Total Value', alerts: 'Low Stock Items',
  table: 'Low Stock Alerts', chart: 'Value by Category', noData: 'No data',
}

const testClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function renderPage(element: ReactNode, client = testClient()) {
  const wrap = (content: ReactNode) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          <Route element={<Outlet context={{}} />}>
            <Route path="*" element={content} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(wrap(element))
  return { client, show: (next: ReactNode) => rerender(wrap(next)) }
}

/** The label, figure and note of a summary card, without the note that only explains the figure. Waits for the number animation. */
const shows = (label: string, figure: string) =>
  waitFor(() => expect(screen.getByText(label).parentElement!.parentElement!.textContent!
    .replace(/(in \d+ categor(y|ies)|At or below the reorder level|Quantity in stock × unit price)$/, '')).toBe(label + figure))
const tryAgain = () => screen.getByRole('button', { name: 'Try again' })
const status = () => screen.getByRole('status')
const noNotice = () => {
  expect(screen.queryByRole('button', { name: /^Try/ })).not.toBeInTheDocument()
  expect(screen.queryByText(/Could not|Not loaded|Not refreshed|Report updates are paused|Unavailable|out of date|\(old\)/)).not.toBeInTheDocument()
}
const release = () => act(async () => { server.replies.splice(0).forEach((reply) => reply()) })

/** The stored refresh interval of the Dashboard, in seconds. Off when null. */
let refresh: string | null

beforeEach(() => {
  Object.assign(server, { valuation: FULL, alerts: LOW, down: [], held: [], replies: [], sent: [] })
  files.saved = []
  refresh = null
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => key === 'logistics-refresh-interval' ? refresh : null, setItem: () => {}, removeItem: () => {},
  })
  // Finish the number animations at once.
  vi.stubGlobal('requestAnimationFrame', (done: (time: number) => void) => setTimeout(() => done(performance.now() + 5000), 0))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
})

afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
})

describe.each([dashboard, reports])('$page', ({ page, element, value, alerts, table, chart, noData }) => {
  it('shows both reports after one read each', async () => {
    renderPage(element)

    await shows('Total Items', '12')
    await shows(value, '$900')
    await shows(alerts, '1')
    expect(screen.getByText('Parts')).toBeInTheDocument()
    expect(screen.getByText('Widget')).toBeInTheDocument()
    noNotice()
    expect(server.sent).toEqual([VALUE, ALERTS])
  })

  it('shows real zeros as zeros', async () => {
    Object.assign(server, { valuation: EMPTY, alerts: [] })
    renderPage(element)

    await shows('Total Items', '0')
    await shows(value, '$0')
    await shows(alerts, '0')
    expect(screen.getAllByText(noData).length).toBeGreaterThan(0)
    noNotice()
  })

  it('says that the valuation is unavailable, keeps the alerts, and reads only the valuation again on request', async () => {
    server.down = [VALUE]
    renderPage(element)

    expect(await screen.findByText(/Could not load: inventory valuation\./)).toBeInTheDocument()
    await shows('Total Items', '—Unavailable')
    await shows(value, '—Unavailable')
    await shows(alerts, '1')
    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.getByText(chart)).toBeInTheDocument()
    expect(screen.queryByText(noData)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument()

    server.down = []
    fireEvent.click(tryAgain())
    await shows('Total Items', '12')
    await shows(value, '$900')
    expect(screen.getByText('Parts')).toBeInTheDocument()
    noNotice()
    expect(server.sent).toEqual([VALUE, ALERTS, VALUE])
  })

  it('says that the alerts are unavailable, keeps the valuation, and reads only the alerts again on request', async () => {
    server.down = [ALERTS]
    renderPage(element)

    expect(await screen.findByText(/Could not load: low-stock alerts\./)).toBeInTheDocument()
    await shows(alerts, '—Unavailable')
    await shows('Total Items', '12')
    await shows(value, '$900')
    expect(screen.getByText('Parts')).toBeInTheDocument()

    server.down = []
    fireEvent.click(tryAgain())
    await shows(alerts, '1')
    expect(screen.getByText('Widget')).toBeInTheDocument()
    noNotice()
    expect(server.sent).toEqual([VALUE, ALERTS, ALERTS])
  })

  it('recovers to real zeros', async () => {
    Object.assign(server, { valuation: EMPTY, alerts: [], down: [VALUE, ALERTS] })
    renderPage(element)
    expect(await screen.findByText(/Could not load: inventory valuation, low-stock alerts\./)).toBeInTheDocument()

    server.down = []
    fireEvent.click(tryAgain())
    await shows('Total Items', '0')
    await shows(alerts, '0')
    noNotice()
  })

  it('reads both again on request, and keeps the one that fails again unavailable', async () => {
    server.down = [VALUE, ALERTS]
    renderPage(element)
    await screen.findByText(/Could not load: inventory valuation, low-stock alerts\./)

    server.down = [VALUE]
    fireEvent.click(tryAgain())
    await shows(alerts, '1')
    expect(await screen.findByText(/Could not load: inventory valuation\./)).toBeInTheDocument()
    await waitFor(() => expect(status()).toHaveTextContent('Not all reports could be loaded.'))
    await shows('Total Items', '—Unavailable')
    expect(server.sent).toEqual([VALUE, ALERTS, VALUE, ALERTS])
  })

  it('tells a screen reader how a retry goes, and keeps the notice, the focus and the other figures meanwhile', async () => {
    Object.assign(server, { alerts: [], down: [VALUE] })
    renderPage(element)
    await screen.findByText(/Could not load: inventory valuation\./)
    await shows(alerts, '0')
    expect(status()).toBeEmptyDOMElement()
    const notice = screen.getByRole('alert')
    const button = tryAgain()

    server.held = [VALUE]
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(status()).toHaveTextContent('Trying again.'))
    expect(button).toHaveTextContent('Trying again...')
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).toHaveFocus()
    fireEvent.click(button) // Does nothing now.
    await waitFor(() => expect(server.replies).toHaveLength(1))
    await shows('Total Items', '—Unavailable')
    await shows(alerts, '0')
    if (page === 'Dashboard') expect(screen.getByText('Moved')).toBeInTheDocument()

    await release()
    await waitFor(() => expect(status()).toHaveTextContent('Not all reports could be loaded.'))
    expect(screen.getByRole('alert')).toBe(notice)
    expect(tryAgain()).toHaveFocus()
    expect(server.sent).toEqual([VALUE, ALERTS, VALUE])

    Object.assign(server, { down: [], held: [] })
    fireEvent.click(tryAgain())
    await shows('Total Items', '12')
    expect(status()).toHaveTextContent('Stock reports loaded.')
    noNotice()
  })

  it('marks the old valuation and its time when the refresh after a stock write fails', async () => {
    const { client } = renderPage(element)
    await shows('Total Items', '12')
    const time = new Date(client.getQueryState(reportKeys.valuation())!.dataUpdatedAt).toLocaleString()

    server.down = [VALUE]
    act(() => invalidateStock(client))
    const message = await screen.findByText(/Not refreshed: inventory valuation\./)
    expect(message.textContent).toContain(`from ${time} and may be out of date`)
    await shows('Total Items (old)', '12')
    await shows(`${value} (old)`, '$900')
    await shows(alerts, '1')
    expect(screen.getByText(`${chart} (may be out of date)`)).toBeInTheDocument()
    expect(screen.getByText('Parts')).toBeInTheDocument()
    expect(screen.getByText(table)).toBeInTheDocument()
    expect(screen.queryByText(/Last updated/)).not.toBeInTheDocument()

    Object.assign(server, { valuation: { ...FULL, totalItems: 11 }, down: [] })
    fireEvent.click(tryAgain())
    await shows('Total Items', '11')
    noNotice()
    if (page === 'Dashboard') expect(screen.getByText(/Last updated/)).toBeInTheDocument()
    expect(server.sent).toEqual([VALUE, ALERTS, VALUE, ALERTS, VALUE])
  })

  it('marks the old alerts when their refresh after a stock write fails', async () => {
    const { client } = renderPage(element)
    await shows(alerts, '1')

    server.down = [ALERTS]
    act(() => invalidateStock(client))
    expect(await screen.findByText(/Not refreshed: low-stock alerts\./)).toBeInTheDocument()
    await shows(`${alerts} (old)`, '1')
    await shows('Total Items', '12')
    expect(screen.getByText(`${table} (may be out of date)`)).toBeInTheDocument()
    expect(screen.getByText('Widget')).toBeInTheDocument()
    expect(screen.getByText(chart)).toBeInTheDocument()
  })

  it('shows neither zeros nor the older answers when the reads that replace a first load fail', async () => {
    server.held = [VALUE, ALERTS]
    const { client } = renderPage(element)
    await waitFor(() => expect(server.sent).toEqual([VALUE, ALERTS]))

    Object.assign(server, { held: [], down: [VALUE, ALERTS] })
    act(() => {
      void client.cancelQueries({ queryKey: reportKeys.all }) // As in the separate change to invalidateStock (1428).
      invalidateStock(client)
    })
    await release()
    expect(await screen.findByText(/Could not load: inventory valuation, low-stock alerts\./)).toBeInTheDocument()
    await shows('Total Items', '—Unavailable')
    await shows(alerts, '—Unavailable')
    expect(server.sent).toEqual([VALUE, ALERTS, VALUE, ALERTS])
  })

  it('claims no failed read when opened offline, and loads once when the connection returns', async () => {
    onlineManager.setOnline(false)
    renderPage(element)

    expect(await screen.findByText(/Report updates are paused/)).toBeInTheDocument()
    expect(screen.getByText('Not loaded yet: inventory valuation, low-stock alerts.')).toBeInTheDocument()
    expect(screen.queryByText(/Could not|Unavailable/)).not.toBeInTheDocument()
    await shows('Total Items', '—Not loaded')
    await shows(alerts, '—Not loaded')
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(server.sent).toEqual([])

    act(() => onlineManager.setOnline(true))
    await shows('Total Items', '12')
    await shows(alerts, '1')
    noNotice()
    expect(status()).toHaveTextContent('Stock reports loaded.')
    expect(server.sent).toEqual([VALUE, ALERTS])
  })

  it('still says that a read failed when it is repeated offline, and recovers with the connection', async () => {
    server.down = [VALUE]
    renderPage(element)
    await screen.findByText(/Could not load: inventory valuation\./)

    act(() => onlineManager.setOnline(false))
    fireEvent.click(tryAgain())
    expect(await screen.findByText(/Report updates are paused/)).toBeInTheDocument()
    expect(screen.getByText(/Could not load: inventory valuation\./)).toBeInTheDocument()

    server.down = []
    act(() => onlineManager.setOnline(true))
    await shows('Total Items', '12')
    noNotice()
  })

  it('marks the old figures when a refresh waits for the connection', async () => {
    const { client } = renderPage(element)
    await shows('Total Items', '12')
    await shows(alerts, '1')
    noNotice()

    act(() => {
      onlineManager.setOnline(false)
      invalidateStock(client)
    })
    expect(await screen.findByText(/Report updates are paused/)).toBeInTheDocument()
    await shows('Total Items (old)', '12')
    await shows(`${alerts} (old)`, '1')

    act(() => onlineManager.setOnline(true))
    await waitFor(noNotice)
    await shows('Total Items', '12')
  })

  it('keeps old figures marked while a resumed refresh is on its way, and then reports the recovery', async () => {
    const { client } = renderPage(element)
    await shows('Total Items', '12')
    await shows(alerts, '1')
    act(() => {
      onlineManager.setOnline(false)
      invalidateStock(client)
    })
    await screen.findByText(/Report updates are paused/)

    Object.assign(server, { valuation: { ...FULL, totalItems: 11 }, held: [VALUE] })
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(server.replies).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText(/Report updates are paused/)).not.toBeInTheDocument())
    await shows(alerts, '1') // Already refreshed.
    await shows('Total Items (old)', '12')
    expect(screen.getByText(/Not refreshed: inventory valuation\./)).toBeInTheDocument()
    expect(screen.queryByText(/Not refreshed: low-stock alerts\./)).not.toBeInTheDocument()
    expect(status()).toBeEmptyDOMElement()

    await release()
    await shows('Total Items', '11')
    noNotice()
    expect(status()).toHaveTextContent('Stock reports loaded.')
    expect(server.sent).toEqual([VALUE, ALERTS, VALUE, ALERTS])

    act(() => invalidateStock(client)) // An ordinary refresh does not make the figures old.
    await waitFor(() => expect(server.replies).toHaveLength(1))
    await shows('Total Items', '11')
    noNotice()
  })

  it('reports no recovery when a resumed refresh fails', async () => {
    const { client } = renderPage(element)
    await shows('Total Items', '12')
    await shows(alerts, '1')
    act(() => {
      onlineManager.setOnline(false)
      invalidateStock(client)
    })
    await screen.findByText(/Report updates are paused/)

    Object.assign(server, { down: [VALUE], held: [VALUE] })
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(server.replies).toHaveLength(1))
    await waitFor(() => expect(screen.queryByText(/Report updates are paused/)).not.toBeInTheDocument())
    await shows('Total Items (old)', '12')
    expect(status()).toBeEmptyDOMElement()

    await release()
    await waitFor(() => expect(client.getQueryState(reportKeys.valuation())!.status).toBe('error'))
    await shows('Total Items (old)', '12')
    expect(screen.getByText(/Not refreshed: inventory valuation\./)).toBeInTheDocument()
    expect(status()).toBeEmptyDOMElement()

    Object.assign(server, { down: [], held: [] })
    fireEvent.click(tryAgain())
    await shows('Total Items', '12')
    noNotice()
    expect(status()).toHaveTextContent('Stock reports loaded.')
  })

  // The app's own cache settings: one automatic repeat after a second, and answers that stay fresh for 30 seconds.
  describe('visited again, with the query defaults of the app', () => {
    const patient = { timeout: 5000 }

    it('shows a failure only once the report has failed on this visit', async () => {
      server.down = [VALUE]
      const { show } = renderPage(element, createQueryClient())
      await screen.findByText(/Could not load: inventory valuation\./, {}, patient)
      expect(server.sent).toEqual([VALUE, ALERTS, VALUE])

      show(<p>Elsewhere</p>)
      server.held = [VALUE]
      show(element)
      await waitFor(() => expect(server.replies).toHaveLength(1))
      noNotice()
      expect(screen.getAllByText('Loading').length).toBeGreaterThan(0)

      server.held = []
      await release()
      await screen.findByText(/Could not load: inventory valuation\./, {}, patient)
      expect(server.sent).toEqual([VALUE, ALERTS, VALUE, VALUE, VALUE])
    }, 15_000)

    it('keeps old figures marked until they are refreshed', async () => {
      const { client, show } = renderPage(element, createQueryClient())
      await shows('Total Items', '12')
      server.down = [VALUE]
      act(() => invalidateStock(client))
      await screen.findByText(/Not refreshed: inventory valuation\./, {}, patient)

      show(<p>Elsewhere</p>)
      Object.assign(server, { down: [], held: [VALUE] })
      show(element)
      await waitFor(() => expect(server.replies).toHaveLength(1))
      await shows('Total Items (old)', '12')
      expect(screen.getByText(/Not refreshed: inventory valuation\./)).toBeInTheDocument()

      await release()
      await shows('Total Items', '12')
      noNotice()
    }, 15_000)
  })
})

it.each([
  ['missing', 'Total Items', '—Unavailable'],
  ['old', 'Total Items (old)', '12'],
])('Dashboard leaves the notice and the focus alone while automatic refreshes keep failing (%s figures)', async (figures, label, figure) => {
  refresh = '0.05'
  server.alerts = [] // Any alerts would be announced by a message of their own.
  if (figures === 'missing') server.down = [VALUE]
  const { client } = renderPage(dashboard.element)
  if (figures === 'old') {
    await shows('Total Items', '12')
    server.down = [VALUE]
  }
  const notice = await screen.findByRole('alert')
  await shows(label, figure)
  tryAgain().focus()

  const changes: string[] = []
  const observer = new MutationObserver((records) => { changes.push(...records.map(({ type }) => type)) })
  observer.observe(notice.parentElement!, { childList: true, characterData: true, attributes: true, subtree: true })
  const failures = () => client.getQueryState(reportKeys.valuation())!.errorUpdateCount
  const before = failures()
  await waitFor(() => expect(failures()).toBeGreaterThan(before + 3), { timeout: 4000 })
  observer.disconnect()

  expect(changes).toEqual([])
  expect(screen.getByRole('alert')).toBe(notice)
  expect(tryAgain()).toHaveFocus()
  expect(status()).toBeEmptyDOMElement()
  await shows(label, figure)

  server.down = []
  await shows('Total Items', '12')
  await waitFor(() => expect(status()).toHaveTextContent('Stock reports loaded.'))
  noNotice()
})

it('Dashboard shows no zero for alerts that are still loading', async () => {
  server.held = [ALERTS]
  renderPage(dashboard.element)

  await shows('Total Items', '12')
  await shows(dashboard.alerts, '—Loading')
  noNotice()

  await release()
  await shows(dashboard.alerts, '1')
})

it('Reports names an export of old figures as such, and only then', async () => {
  const { client } = renderPage(reports.element)
  await shows('Total Items', '12')
  const exportBoth = () => {
    for (const kind of ['Export CSV', 'Export PDF']) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Export' })[0])
      fireEvent.click(screen.getByRole('button', { name: kind }))
    }
    return files.saved.splice(0)
  }
  expect(exportBoth()).toEqual([
    ['category-breakdown.csv', [['Parts', 12, 900]]],
    ['Value by Category', 'category-breakdown', [['Parts', '12', '900']]],
  ])

  server.down = [VALUE]
  act(() => invalidateStock(client))
  await screen.findByText(/Not refreshed: inventory valuation\./)
  expect(exportBoth()).toEqual([
    ['category-breakdown-may-be-out-of-date.csv', [['Parts', 12, 900]]],
    ['Value by Category (may be out of date)', 'category-breakdown-may-be-out-of-date', [['Parts', '12', '900']]],
  ])
})
