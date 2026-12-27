import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Two made-up rows that fit all four lists. One name is the start of the other.
const rows = vi.hoisted(() => [1, 10].map((id) => ({
  id, name: `Part ${id}`, sku: `SYN-${id}`, quantity: 5, unitPrice: 2, reorderLevel: 1, categoryName: 'Bolts', warehouseName: 'North',
  description: '', itemCount: 0, contactEmail: '', phone: '', address: '', activeOrderCount: 0, capacity: 100, utilizationPercentage: 10, isActive: true,
})))

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string) => ({
      data: url === '/api/inventory' ? { items: rows, totalCount: 2, page: 1, pageSize: 20, totalPages: 1 } : rows,
    }),
  },
}))

import Inventory from '../Inventory'
import Categories from '../Categories'
import Suppliers from '../Suppliers'
import Warehouses from '../Warehouses'

async function openRow(page: React.ReactElement, name: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
  // The filters of a list can offer the same name.
  return within((await screen.findAllByText(name)).map((element) => element.closest('tr')).find((row) => row !== null)!)
}

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

// A string name must match the whole accessible name.
describe.each([
  { list: 'categories', page: <Categories />, title: 'Category', others: [] },
  { list: 'suppliers', page: <Suppliers />, title: 'Supplier', others: ['Performance'] },
  { list: 'warehouses', page: <Warehouses />, title: 'Warehouse', others: [] },
])('Row buttons in $list', ({ page, title, others }) => {
  it('are named after their action and their own row', async () => {
    const row = await openRow(page, 'Part 10')
    expect(row.getAllByRole('button')).toEqual(
      [...others, 'Edit Part 10', 'Delete Part 10'].map((name) => row.getByRole('button', { name })),
    )
  })

  it('edit the row they name', async () => {
    const row = await openRow(page, 'Part 10')
    fireEvent.click(row.getByRole('button', { name: 'Edit Part 10' }))
    expect(screen.getByText(`Edit ${title}`)).toBeInTheDocument()
    expect(screen.getByDisplayValue('Part 10')).toBeInTheDocument()
  })

  it('ask to delete the row they name', async () => {
    const row = await openRow(page, 'Part 10')
    fireEvent.click(row.getByRole('button', { name: 'Delete Part 10' }))
    expect(screen.getByText('Are you sure you want to delete "Part 10"? This action cannot be undone.')).toBeInTheDocument()
  })
})

it('Inventory keeps View, Edit and Delete, and changes the quantity in place', async () => {
  const row = await openRow(<Inventory />, 'Part 10')
  expect(row.getAllByRole('button')).toEqual([/^Change quantity of Part 10/, 'View', 'Edit', 'Delete'].map((name) => row.getByRole('button', { name })))
})
