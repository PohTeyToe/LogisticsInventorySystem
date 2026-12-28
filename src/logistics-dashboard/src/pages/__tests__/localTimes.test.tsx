import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { InternalAxiosRequestConfig } from 'axios'

vi.mock('../../utils/exportCsv', () => ({ exportToCsv: vi.fn() }))
// jsdom has no layout, so the charts draw nothing.
vi.mock('recharts', () => {
  const Nothing = () => null
  return { ResponsiveContainer: Nothing, BarChart: Nothing, Bar: Nothing, XAxis: Nothing, YAxis: Nothing, Tooltip: Nothing }
})

import client from '../../api/client'
import { exportToCsv } from '../../utils/exportCsv'
import { computeMovementTrends } from '../../components/analytics/analyticsHelpers'
import { getStockMovements } from '../../api/stockMovements'
import AuditLog from '../AuditLog'
import Dashboard from '../Dashboard'
import Inventory from '../Inventory'
import PurchaseOrders from '../PurchaseOrders'
import StockMovements from '../StockMovements'

// Synthetic API behind the app's real client. Like the real one, it sends stored moments in UTC, without a mark.
let movements: object[]
let sent: InternalAxiosRequestConfig[]

const movement = (id: number, timestamp: string) =>
  ({ id, itemName: 'Widget', itemSKU: 'SYN-7', type: 'IN', quantity: 4, reason: `Receipt ${id}`, timestamp })
/** Late on Christmas Day in Toronto, and the next day in UTC. */
const LATE = '2026-12-26T02:30:00.1234567'

client.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
  sent.push(config)
  const item = {
    id: 7, sku: 'SYN-007', name: 'Widget', quantity: 5, unitPrice: 2, reorderLevel: 1, categoryName: 'Nuts', warehouseName: 'West',
    createdAt: LATE, updatedAt: '2026-07-01T03:00:00', expiryDate: '2027-01-31T00:00:00',
  }
  const page = (items: object[]) => ({ items, totalCount: items.length, page: 1, pageSize: 20, totalPages: 1 })
  const data = {
    '/api/stockmovement': movements,
    '/api/purchaseorder': [{ id: 3, supplierName: 'Acme', status: 'Pending', totalAmount: 10, orderDate: LATE, items: [] }],
    '/api/inventory': page([item]),
    '/api/inventory/7': item,
    '/api/auditlog': page([{
      id: 1, entityType: 'InventoryItem', entityId: 7, action: 'Update', userId: null, timestamp: LATE,
      // The old value comes from the database, the new one does not.
      changes: JSON.stringify({ UpdatedAt: { Old: '2026-07-01T03:00:00', New: '2026-12-26T02:29:00Z' }, ExpiryDate: { Old: null, New: '2027-01-31T00:00:00' } }),
    }]),
    '/api/report/valuation': { totalItems: 1, totalValue: 10, categoryBreakdown: [], warehouseBreakdown: [] },
  }[config.url!] ?? []
  return { status: 200, statusText: '', headers: {}, config, data }
}

function renderPage(page: ReactElement) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Routes><Route element={<Outlet context={{}} />}><Route path="*" element={page} /></Route></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.stubEnv('TZ', 'America/Toronto')
  movements = [movement(1, LATE)]
  sent = []
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('In Toronto', () => {
  it('Stock Movements shows and exports the local time', async () => {
    renderPage(<StockMovements />)
    expect(await screen.findByText(/^12\/25\/2026, 9:30:00\sPM$/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    fireEvent.click(screen.getByText(/CSV/))
    expect(vi.mocked(exportToCsv).mock.calls[0][2][0][0]).toMatch(/^12\/25\/2026, 9:30:00\sPM$/)
  })

  it.each([
    ['in winter', '2026-12-25T10:11:34', /^12\/25\/2026, 5:11:34\sAM$/],
    ['in summer', '2026-07-01T10:11:34', /^7\/1\/2026, 6:11:34\sAM$/],
    ['before the clocks go forward', '2026-03-08T06:59:00', /^3\/8\/2026, 1:59:00\sAM$/],
    ['after the clocks went forward', '2026-03-08T07:00:00', /^3\/8\/2026, 3:00:00\sAM$/],
    ['before the clocks go back', '2026-11-01T05:59:00', /^11\/1\/2026, 1:59:00\sAM$/],
    ['after the clocks went back', '2026-11-01T06:00:00', /^11\/1\/2026, 1:00:00\sAM$/],
    ['when the API marks it already', '2026-12-25T10:11:34Z', /^12\/25\/2026, 5:11:34\sAM$/],
  ])('a movement has the right time %s', async (_when, timestamp, shown) => {
    movements = [movement(1, timestamp)]
    renderPage(<StockMovements />)
    expect(await screen.findByText(shown)).toBeInTheDocument()
  })

  it('Purchase Orders shows the local day', async () => {
    renderPage(<PurchaseOrders />)
    expect(await screen.findByText('12/25/2026')).toBeInTheDocument()
  })

  it('the Dashboard shows the local time of a movement', async () => {
    renderPage(<Dashboard />)
    // It says how long ago that was, and the moment itself on asking.
    expect((await screen.findAllByTitle(/^12\/25\/2026, 9:30:00\sPM$/)).length).toBeGreaterThan(0)
  })

  it('the item shows the local day of its moments, and an expiry date as it was entered', async () => {
    renderPage(<Inventory />)
    fireEvent.click(await screen.findByTitle('View'))
    const value = (label: string) => screen.getByText(label).nextElementSibling
    await waitFor(() => expect(value('Created')).toHaveTextContent('Dec 25, 2026'))
    expect(value('Last Updated')).toHaveTextContent('Jun 30, 2026')
    expect(value('Expiry Date')).toHaveTextContent('Jan 31, 2027')
  })

  it('Analytics counts a movement on its local day', async () => {
    expect(computeMovementTrends(await getStockMovements()).map(({ date }) => date)).toEqual(['Dec 25'])
  })

  it('the Audit Log shows the local time, also in the details, and its filter covers whole local days', async () => {
    renderPage(<AuditLog />)
    expect(await screen.findByText(/^12\/25\/2026, 9:30:00\sPM$/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Expand changes' }))
    expect(screen.getByText(/^6\/30\/2026, 11:00:00\sPM$/)).toBeInTheDocument()
    expect(screen.getByText(/^12\/25\/2026, 9:29:00\sPM$/)).toBeInTheDocument()
    expect(screen.getByText('2027-01-31T00:00:00')).toBeInTheDocument() // A calendar date, as it is stored.

    const [from, to] = ['From', 'To'].map((label) => within(screen.getByText(label).parentElement!).getByDisplayValue(''))
    fireEvent.change(from, { target: { value: '2026-12-25' } })
    fireEvent.change(to, { target: { value: '2026-12-25' } })
    await waitFor(() => expect(sent.at(-1)!.params).toMatchObject({ from: '2026-12-25T05:00:00.000Z', to: '2026-12-26T04:59:59.000Z' }))
  })
})
