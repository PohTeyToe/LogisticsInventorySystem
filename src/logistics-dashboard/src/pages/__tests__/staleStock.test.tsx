import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { AxiosError, type AxiosResponse } from 'axios'

// Synthetic in-memory API. Like the real one, it applies only the fields it is sent,
// ignores `sku` on update, refuses a count based on other stock, and returns category and warehouse names without their ids.
const server = vi.hoisted(() => ({
  item: {} as Record<string, unknown>,
  puts: [] as Record<string, unknown>[],
  post: (): unknown => ({}),
  putError: undefined as unknown,
  onPut: () => {},
  beforeGet: (async () => {}) as (url: string) => Promise<void>,
}))

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string) => {
      await server.beforeGet(url)
      switch (url) {
        case '/api/inventory': return { data: { items: [{ ...server.item }], totalCount: 1, page: 1, pageSize: 20, totalPages: 1 } }
        case '/api/inventory/7': return { data: { ...server.item } }
        case '/api/category': return { data: [{ id: 1, name: 'Bolts' }, { id: 2, name: 'Nuts' }] }
        case '/api/warehouse': return { data: [{ id: 1, name: 'East' }, { id: 2, name: 'West' }] }
        default: return { data: [] }
      }
    },
    put: async (_url: string, body: unknown) => {
      if (server.putError) {
        const error = server.putError
        server.putError = undefined
        throw error
      }
      const sent = JSON.parse(JSON.stringify(body)) as Record<string, unknown>
      server.onPut()
      server.onPut = () => {}
      const { expectedQuantity, ...fields } = sent
      if (expectedQuantity !== undefined && expectedQuantity !== server.item.quantity) throw conflict()
      server.puts.push(sent)
      server.item = { ...server.item, ...fields, sku: server.item.sku }
      return { data: { ...server.item } }
    },
    post: async () => ({ data: server.post() }),
  },
}))

import Inventory from '../Inventory'
import StockMovements from '../StockMovements'
import CsvImport from '../CsvImport'
import { inventoryKeys } from '../../hooks/queries/useInventoryQueries'
import { reportKeys } from '../../hooks/queries/useReportQueries'
import { warehouseKeys } from '../../hooks/queries/useWarehouseQueries'

const inventoryList = inventoryKeys.list(1, 20)

function renderPage(page: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
  return queryClient
}

async function openEdit() {
  renderPage(<Inventory />)
  await screen.findByText('Widget')
  // The selects need their options before a choice can be made.
  await waitFor(() => expect(screen.getByTitle('Edit')).toBeEnabled())
  fireEvent.click(screen.getByTitle('Edit'))
  const dialog = within(screen.getByRole('dialog'))
  await dialog.findByRole('option', { name: 'Bolts' })
  return dialog
}

const conflict = () => new AxiosError('conflict', undefined, undefined, undefined, { status: 409 } as AxiosResponse)
type Dialog = Awaited<ReturnType<typeof openEdit>>
const rename = (dialog: Dialog) =>
  fireEvent.change(dialog.getByPlaceholderText('Item name'), { target: { value: 'Renamed' } })
const setCount = (dialog: Dialog, from: string, to: string) =>
  fireEvent.change(dialog.getByDisplayValue(from), { target: { value: to } })
const save = (dialog: Dialog) => fireEvent.click(dialog.getByRole('button', { name: 'Update' }))

beforeEach(() => {
  server.item = {
    id: 7, sku: 'SYN-007', name: 'Widget', description: null, quantity: 100, location: null,
    unitPrice: 2.5, categoryName: 'Nuts', warehouseName: 'West', reorderLevel: 10,
  }
  server.puts = []
  server.post = () => ({})
  server.putError = undefined
  server.onPut = () => {}
  server.beforeGet = async () => {}
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

afterEach(() => onlineManager.setOnline(true))

describe('Editing an item whose stock changed after the page loaded', () => {
  it('open at 100, 60 issued elsewhere, save a name, reopen: 40 remain', async () => {
    const dialog = await openEdit()
    expect(dialog.getByDisplayValue('100')).toBeInTheDocument()
    server.item.quantity = 40
    // The refreshed list never arrives. The old count must still not return to the form.
    server.beforeGet = () => new Promise(() => {})

    rename(dialog)
    save(dialog)

    await screen.findByText('Item updated successfully')
    expect(server.item).toMatchObject({ name: 'Renamed', quantity: 40 })
    expect(server.puts).toEqual([{ name: 'Renamed' }])

    await waitFor(() => expect(screen.getByTitle('Edit')).toBeEnabled())
    fireEvent.click(screen.getByTitle('Edit'))
    expect(within(screen.getByRole('dialog')).getByDisplayValue('40')).toBeInTheDocument()
  })

  it('a new count is held until the user has seen the current stock', async () => {
    const dialog = await openEdit()
    server.item.quantity = 40

    setCount(dialog, '100', '105')
    save(dialog)

    expect(await dialog.findByRole('alert')).toHaveTextContent('stock changed from 100 to 40')
    expect(server.puts).toEqual([])

    await waitFor(() => expect(dialog.getByRole('button', { name: 'Update' })).toBeEnabled())
    save(dialog)
    await screen.findByText('Item updated successfully')
    expect(server.item.quantity).toBe(105)
  })

  it('stock that moves between the check and the save is not overwritten', async () => {
    const dialog = await openEdit()
    let arrived = false
    server.onPut = () => { arrived = true; server.item.quantity = 40 }

    setCount(dialog, '100', '105')
    save(dialog)
    await waitFor(() => expect(arrived).toBe(true))
    expect(server.item.quantity).toBe(40)

    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('stock changed from 100 to 40'))
    expect(dialog.getByDisplayValue('105')).toBeInTheDocument()

    await waitFor(() => expect(dialog.getByRole('button', { name: 'Update' })).toBeEnabled())
    save(dialog)
    await screen.findByText('Item updated successfully')
    expect(server.item.quantity).toBe(105)
  })

  it('a name saved again after a conflict does not bring the old count back', async () => {
    const dialog = await openEdit()
    server.item.quantity = 40
    server.putError = conflict()
    rename(dialog)
    save(dialog)
    await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('stock changed from 100 to 40'))
    expect(dialog.getByDisplayValue('Renamed')).toBeInTheDocument()
    expect(dialog.getByDisplayValue('40')).toBeInTheDocument()

    await waitFor(() => expect(dialog.getByRole('button', { name: 'Update' })).toBeEnabled())
    save(dialog)
    await screen.findByText('Item updated successfully')
    expect(server.puts).toEqual([{ name: 'Renamed' }])
    expect(server.item.quantity).toBe(40)
  })
})

describe('Saving an item', () => {
  it('Cancel stops a new count that is still being checked', async () => {
    const dialog = await openEdit()
    let answer = () => {}
    server.beforeGet = () => new Promise<void>((resolve) => { answer = resolve })
    setCount(dialog, '100', '0')
    save(dialog)
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByTitle('Edit')).toBeDisabled()
    answer()

    await waitFor(() => expect(screen.getByTitle('Edit')).toBeEnabled())
    expect(server.puts).toEqual([])
  })

  it('a save made offline is tried now, not sent later', async () => {
    const dialog = await openEdit()
    onlineManager.setOnline(false)
    server.putError = new AxiosError('Network Error', AxiosError.ERR_NETWORK)
    rename(dialog)
    save(dialog)

    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not confirm the save')
    onlineManager.setOnline(true)
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Update' })).toBeEnabled())
    expect(server.puts).toEqual([])
  })

  it('an intentional count change is sent on its own', async () => {
    const dialog = await openEdit()
    setCount(dialog, '100', '0')
    save(dialog)

    await screen.findByText('Item updated successfully')
    expect(server.puts).toEqual([{ quantity: 0, expectedQuantity: 100 }])
  })

  it('a conflict keeps the form open and does not claim the item was saved', async () => {
    const dialog = await openEdit()
    server.putError = conflict()
    // The error must not wait for the list to refresh.
    server.beforeGet = () => new Promise(() => {})
    rename(dialog)
    save(dialog)

    expect(await dialog.findByRole('alert')).toHaveTextContent('Not saved')
    expect(dialog.getByDisplayValue('Renamed')).toBeInTheDocument()
    expect(screen.queryByText('Item updated successfully')).not.toBeInTheDocument()
    expect(server.item.name).toBe('Widget')
  })

  it('does not offer a SKU change or claim an untouched form was saved', async () => {
    const dialog = await openEdit()
    expect(dialog.getByDisplayValue('SYN-007')).toBeDisabled()
    save(dialog)

    await screen.findByText('No changes to save')
    expect(screen.queryByText('Item updated successfully')).not.toBeInTheDocument()
    expect(server.puts).toEqual([])
  })

  it('shows the real category and can move the item to the first one', async () => {
    const dialog = await openEdit()
    const category = dialog.getByDisplayValue('Nuts (unchanged)')
    expect(dialog.getByDisplayValue('West (unchanged)')).toBeInTheDocument()

    fireEvent.change(category, { target: { value: '1' } })
    save(dialog)

    await screen.findByText('Item updated successfully')
    expect(server.puts).toEqual([{ categoryId: 1 }])
  })
})

describe('Refreshing cached stock after other writes', () => {
  function seed(queryClient: QueryClient) {
    queryClient.setQueryData(inventoryList, { items: [] })
    queryClient.setQueryData(reportKeys.lowStock(), [])
    queryClient.setQueryData(warehouseKeys.list(), [])
    return () => [inventoryList, reportKeys.lowStock(), warehouseKeys.list()].map((key) => queryClient.getQueryState(key)?.isInvalidated)
  }

  // The real API rejects the 200 items this dialog asks for, so today it opens empty.
  // The fake accepts it, to cover the refresh once that is fixed.
  it.each([
    ['saved', () => ({})],
    ['failed', () => { throw new Error('Synthetic failure') }],
  ])('a stock movement that %s', async (_result, post) => {
    server.post = post
    const stale = seed(renderPage(<StockMovements />))
    fireEvent.click(screen.getByRole('button', { name: 'Record Movement' }))
    const dialog = within(screen.getByRole('dialog'))
    const option = await dialog.findByRole<HTMLOptionElement>('option', { name: /Widget/ })
    fireEvent.change(option.closest('select')!, { target: { value: option.value } })
    fireEvent.click(dialog.getByRole('button', { name: 'Record Movement' }))

    await waitFor(() => expect(stale()).toEqual([true, true, true]))
  })

  it.each([
    ['Import', true],
    ['Validate Only', false],
  ])('CSV %s refreshes stock: %s', async (button, refreshed) => {
    server.post = () => ({ totalRows: 1, successCount: 1, errorCount: 0, errors: [] })
    const stale = seed(renderPage(<CsvImport />))
    const input = document.querySelector('input[type="file"]')!
    fireEvent.change(input, { target: { files: [new File(['synthetic'], 'stock.csv')] } })
    fireEvent.click(screen.getByRole('button', { name: button }))

    await screen.findByText('Total Rows')
    expect(stale()).toEqual([refreshed, refreshed, refreshed])
  })
})

describe('A failed read of stock is not shown as "nothing there"', () => {
  const fail = (path: string) => { server.beforeGet = async (url) => { if (url === path) throw new AxiosError('Network Error') } }

  it('when the item list cannot be loaded, and recovers', async () => {
    fail('/api/inventory')
    renderPage(<Inventory />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load inventory items.')
    expect(screen.getByText('Inventory items not loaded')).toBeInTheDocument()
    expect(screen.queryByText('No inventory items found')).not.toBeInTheDocument()

    server.beforeGet = async () => {}
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('Widget')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('when a refresh of the item list fails', async () => {
    const queryClient = renderPage(<Inventory />)
    await screen.findByText('Widget')
    fail('/api/inventory')
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.lists() })
    expect(await screen.findByRole('alert')).toHaveTextContent('This list may be out of date.')
    expect(screen.getByText('Widget')).toBeInTheDocument()
  })

  it('when the movements of an item cannot be loaded, and recovers', async () => {
    fail('/api/stockmovement/item/7/history')
    renderPage(<Inventory />)
    fireEvent.click(await screen.findByTitle('View'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the movement history.')
    expect(screen.queryByText('No stock movements recorded for this item.')).not.toBeInTheDocument()

    server.beforeGet = async () => {}
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('No stock movements recorded for this item.')
  })
})

describe('A CSV import without a reply', () => {
  it('says so on the page, without the result of an earlier check', async () => {
    server.post = () => ({ totalRows: 10, successCount: 10, errorCount: 0, errors: [] })
    renderPage(<CsvImport />)
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['synthetic'], 'stock.csv')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Validate Only' }))
    await screen.findByText('Total Rows')

    server.post = () => { throw new AxiosError('Network Error') }
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm the import. Check the item list before importing again.')
    expect(screen.queryByText('Total Rows')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Validate Only' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Failed to check the CSV'))
  })
})
