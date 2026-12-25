import { afterEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('../../api/client', () => ({ default: api }))

import PurchaseOrders from '../PurchaseOrders'
import Settings from '../Settings'
import { AuthProvider } from '../../contexts/AuthContext'
import { formatCurrencyAxis, getPageSize, getRefreshInterval } from '../../hooks/useSettings'
import { applyStoredTheme } from '../../hooks/useTheme'
import { CSV_COLUMNS, toCsvRow } from '../../utils/inventoryCsv'
import { movementQuantity } from '../../utils/movement'
import type { InventoryItem } from '../../types'

afterEach(() => { localStorage.clear() })

const show = (page: React.ReactNode, path = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AuthProvider><MemoryRouter initialEntries={[path]}>{page}</MemoryRouter></AuthProvider>
  </QueryClientProvider>,
)

it('shows only the orders of the status in the link', async () => {
  api.get.mockResolvedValue({ data: [] })
  show(<PurchaseOrders />, '/purchase-orders?status=Shipped')
  const asked = () => api.get.mock.calls.map(([, config]) => config?.params?.status)
  await waitFor(() => expect(asked()).toEqual(['Shipped']))
  fireEvent.click(screen.getByRole('button', { name: 'All' }))
  await waitFor(() => expect(asked()).toEqual(['Shipped', undefined]))
})

it('changes no setting by opening the page, and only the one that was pressed', () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }))
  show(<Settings />)
  const before = localStorage.length // The theme, which is always stored.
  fireEvent.click(screen.getByRole('button', { name: 'Off' }))
  expect([localStorage.length - before, getRefreshInterval(), getPageSize()]).toEqual([1, 0, 20])
  localStorage.clear()
  expect(getRefreshInterval()).toBe(30)
  vi.unstubAllGlobals()
})

it('keeps the chosen theme when the app starts again', () => {
  localStorage.setItem('logistics-theme', 'light')
  applyStoredTheme()
  expect(document.documentElement).toHaveAttribute('data-theme', 'light')
  document.documentElement.removeAttribute('data-theme')
})

it('exports the columns that the import reads, with empty cells for what is missing', () => {
  // The names are the ones in the API's CsvInventoryRecord. Its own test imports this header.
  expect(CSV_COLUMNS.join()).toBe('SKU,Name,Description,Category,Warehouse,Location,Quantity,UnitPrice')
  const item = { sku: 'S-1', name: 'Bolt', quantity: 5, unitPrice: 0.5, location: null, categoryName: 'Hardware' }
  expect(toCsvRow(item as InventoryItem)).toEqual(['S-1', 'Bolt', '', 'Hardware', '', '', 5, 0.5])
})

it('writes axis values and movements for what they are', () => {
  expect([0, 500, 1000, 1500, 4500, 12000].map(formatCurrencyAxis)).toEqual(['$0', '$500', '$1k', '$1.5k', '$4.5k', '$12k'])
  expect((['IN', 'OUT', 'ADJUSTMENT'] as const).map((type) => movementQuantity({ type, quantity: 1200 })))
    .toEqual(['+1,200', '-1,200', 'set to 1,200'])
})
