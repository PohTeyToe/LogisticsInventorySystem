import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { AxiosError } from 'axios'

type Row = Record<string, unknown> & { id: number }

// Synthetic in-memory API. A write is saved even when its reply is lost.
const server = vi.hoisted(() => ({
  rows: {} as Record<string, Row[]>,
  down: false,
  loseReply: false,
  reads: 0,
  posts: [] as unknown[],
  numbers: [] as string[],
  beforeItems: async () => {},
  beforeRead: async () => {},
}))

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/api/supplier') return { data: [{ id: 3, name: 'Acme' }] }
      if (url === '/api/inventory') {
        await server.beforeItems()
        const items = [1, 2].map((id) => ({ id, sku: `SYN-${id}`, name: `Part ${id}`, quantity: 5, unitPrice: 2 }))
        return { data: { items, totalCount: 2, page: 1, pageSize: 100, totalPages: 1 } }
      }
      server.reads++
      await server.beforeRead()
      if (server.down) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
      const { type, status } = config?.params ?? {}
      return { data: server.rows[url].filter((row) => (!type || row.type === type) && (!status || row.status === status)) }
    },
    post: async (url: string, { requestId, ...body }: { requestId: string }) => {
      // As the API does: the same number again changes nothing.
      if (!server.numbers.includes(requestId)) {
        server.numbers.push(requestId)
        server.posts.push(JSON.parse(JSON.stringify(body)))
        server.rows[url].push(url === '/api/stockmovement' ? movement(2, 'OUT', 'Saved Row') : order(2, 'Pending', 'Saved Row'))
      }
      if (server.loseReply) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
      return { data: {} }
    },
  },
}))

import StockMovements from '../StockMovements'
import PurchaseOrders from '../PurchaseOrders'
import { stockMovementKeys } from '../../hooks/queries/useStockMovementQueries'
import { purchaseOrderKeys } from '../../hooks/queries/usePurchaseOrderQueries'

const movement = (id: number, type: string, itemName: string): Row =>
  ({ id, type, itemName, itemSku: `SYN-${id}`, quantity: 4, reason: null, timestamp: '2026-12-01T00:00:00Z' })
const order = (id: number, status: string, supplierName: string): Row =>
  ({ id, status, supplierName, orderDate: '2026-12-01T00:00:00Z', totalAmount: 10, items: [] })

const lists = [
  {
    name: 'stock movements', page: <StockMovements />, keys: stockMovementKeys, filter: 'OUT',
    search: 'Search movements...', open: /Record Movement/, submit: 'Record Movement',
    choices: [/SYN-2\b/],
  },
  {
    name: 'purchase orders', page: <PurchaseOrders />, keys: purchaseOrderKeys, filter: 'Pending',
    search: 'Search orders...', open: /Create PO/, submit: 'Create Order',
    choices: ['Acme', /SYN-2\b/],
  },
]

function renderPage(page: React.ReactElement, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}

const tryAgain = () => fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
const choose = (option: HTMLOptionElement) =>
  fireEvent.change(option.closest('select')!, { target: { value: option.value } })

beforeEach(() => {
  server.rows = {
    '/api/stockmovement': [movement(1, 'OUT', 'First Row')],
    '/api/purchaseorder': [order(1, 'Pending', 'First Row')],
  }
  server.down = false
  server.loseReply = false
  server.reads = 0
  server.posts = []
  server.numbers = []
  server.beforeItems = async () => {}
  server.beforeRead = async () => {}
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

afterEach(() => onlineManager.setOnline(true))

describe.each(lists)('The list of $name', ({ name, page, keys, filter, search, open, submit, choices }) => {
  it('is not shown as empty when it could not be loaded', async () => {
    server.down = true
    renderPage(page)

    expect(await screen.findByRole('alert')).toHaveTextContent(`Could not load ${name}.`)
    expect(screen.queryByText(`No ${name} found`)).not.toBeInTheDocument()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled()

    server.down = false
    tryAgain()
    expect(await screen.findByText('First Row')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(server.posts).toEqual([])
  })

  it('says so offline, tries on request, and loads when the connection returns', async () => {
    onlineManager.setOnline(false)
    server.down = true
    renderPage(page)
    await screen.findByRole('alert')

    tryAgain()
    await waitFor(() => expect(server.reads).toBe(2))
    expect(await screen.findByRole('alert')).toHaveTextContent(`Could not load ${name}.`)

    server.down = false
    onlineManager.setOnline(true)
    expect(await screen.findByText('First Row')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each([
    ['first load', false, 'Could not load'],
    ['refresh', true, 'Could not refresh'],
  ])('can be read again when another page left its %s waiting for the connection', async (_kind, loaded, warning) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const queryKey = keys.list()
    if (loaded) client.setQueryData(queryKey, [])
    onlineManager.setOnline(false)
    void client.prefetchQuery({ queryKey, queryFn: () => [] })
    expect(client.getQueryState(queryKey)?.fetchStatus).toBe('paused')
    renderPage(page, client)

    expect(await screen.findByRole('alert')).toHaveTextContent(`${warning} ${name}.`)
    expect(screen.queryByText(`No ${name} found`)).not.toBeInTheDocument()
    tryAgain()
    expect(await screen.findByText('First Row')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the rows, filter and search when a refresh fails', async () => {
    const client = renderPage(page)
    await screen.findByText('First Row')
    fireEvent.click(screen.getByRole('button', { name: filter }))
    fireEvent.change(screen.getByPlaceholderText(search), { target: { value: 'first' } })
    await screen.findByText('First Row')
    server.down = true
    void client.invalidateQueries({ queryKey: keys.all })

    expect(await screen.findByRole('alert')).toHaveTextContent(`Could not refresh ${name}. This list may be out of date.`)
    expect(screen.getByText('First Row')).toBeInTheDocument()

    // Both rows match the search, but only one matches the filter.
    server.rows['/api/stockmovement'].push(movement(2, 'IN', 'First Other'))
    server.rows['/api/purchaseorder'].push(order(2, 'Shipped', 'First Other'))
    server.down = false
    tryAgain()
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(screen.getByText('First Row')).toBeInTheDocument()
    expect(screen.queryByText('First Other')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText(search)).toHaveValue('first')
  })

  it('says that a refresh is still running', async () => {
    const client = renderPage(page)
    await screen.findByText('First Row')
    let answer = () => {}
    server.beforeRead = () => new Promise<void>((resolve) => { answer = resolve })
    void client.invalidateQueries({ queryKey: keys.all })

    expect(await screen.findByText('Refreshing. May be out of date.')).toBeInTheDocument()
    expect(screen.getByText('First Row')).toBeInTheDocument()
    answer()
    await waitFor(() => expect(screen.queryByText('Refreshing. May be out of date.')).not.toBeInTheDocument())
  })

  it('shows a saved entry after a lost reply and a failed refresh, sent once', async () => {
    renderPage(page)
    await screen.findByText('First Row')
    fireEvent.click(screen.getByRole('button', { name: open }))
    const dialog = within(screen.getByRole('dialog'))
    for (const choice of choices) choose(await dialog.findByRole<HTMLOptionElement>('option', { name: choice }))
    server.loseReply = true
    server.down = true
    fireEvent.click(dialog.getByRole('button', { name: submit }))
    await dialog.findByText(/Could not confirm/)
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(`Could not refresh ${name}.`)
    expect(screen.getByText('First Row')).toBeInTheDocument()
    expect(screen.queryByText('Saved Row')).not.toBeInTheDocument()

    const before = server.reads
    tryAgain()
    await waitFor(() => expect(server.reads).toBe(before + 1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled())
    expect(screen.getByRole('alert')).toBeInTheDocument()

    server.down = false
    tryAgain()
    expect(await screen.findByText('Saved Row')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(server.posts).toHaveLength(1)
  })
})

it('records no item until one is chosen, and keeps what was entered before the items arrived', async () => {
  let answer = () => {}
  server.beforeItems = () => new Promise<void>((resolve) => { answer = resolve })
  renderPage(<StockMovements />)
  fireEvent.click(screen.getByRole('button', { name: /Record Movement/ }))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByDisplayValue('IN — Stock received'), { target: { value: 'OUT' } })
  fireEvent.change(dialog.getByDisplayValue('1'), { target: { value: '7' } })
  answer()

  const option = await dialog.findByRole<HTMLOptionElement>('option', { name: /SYN-2\b/ })
  expect(option.closest('select')).toHaveDisplayValue('Select an item...')
  fireEvent.click(dialog.getByRole('button', { name: 'Record Movement' }))
  expect(await dialog.findByText('Please select an inventory item')).toBeInTheDocument()
  expect(server.posts).toEqual([])

  choose(option)
  fireEvent.click(dialog.getByRole('button', { name: 'Record Movement' }))
  await screen.findByText('Stock movement recorded')
  expect(server.posts).toEqual([{ inventoryItemId: 2, type: 'OUT', quantity: 7 }])
})

it('orders from no supplier until one is chosen, and keeps what was entered before the lists arrived', async () => {
  let answer = () => {}
  server.beforeItems = () => new Promise<void>((resolve) => { answer = resolve })
  renderPage(<PurchaseOrders />)
  fireEvent.click(screen.getByRole('button', { name: /Create PO/ }))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByDisplayValue('1'), { target: { value: '7' } })
  answer()

  const supplier = await dialog.findByRole<HTMLOptionElement>('option', { name: 'Acme' })
  expect(supplier.closest('select')).toHaveDisplayValue('Select supplier...')
  choose(dialog.getByRole<HTMLOptionElement>('option', { name: /SYN-2\b/ }))
  fireEvent.click(dialog.getByRole('button', { name: 'Create Order' }))
  expect(await dialog.findByText('Please select a supplier.')).toBeInTheDocument()
  expect(server.posts).toEqual([])

  choose(supplier)
  fireEvent.click(dialog.getByRole('button', { name: 'Create Order' }))
  await screen.findByText('Purchase order created successfully')
  expect(server.posts).toEqual([{ supplierId: 3, items: [{ inventoryItemId: 2, quantity: 7, unitPrice: 2 }] }])
})
