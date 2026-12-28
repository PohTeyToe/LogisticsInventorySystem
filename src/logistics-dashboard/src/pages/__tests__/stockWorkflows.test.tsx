import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, type AxiosResponse } from 'axios'

// Synthetic in-memory API with the real one's rules: at most 100 items a page, order lines by item id,
// and only its own status names.
const server = vi.hoisted(() => ({
  items: [] as { id: number; sku: string; name: string; quantity: number; unitPrice: number }[],
  suppliers: [] as { id: number; name: string }[],
  order: {} as Record<string, unknown>,
  posts: [] as unknown[],
  numbers: [] as string[],
  statuses: [] as string[],
  postError: undefined as unknown,
  putError: undefined as unknown,
  reply: undefined as Promise<void> | undefined,
  afterPage: (() => {}) as (page: number) => void,
  gets: [] as string[],
  ordersError: undefined as unknown,
}))

const refusal = (status: number, data: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, { status, data } as AxiosResponse)

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string, config?: { params?: { page: number; pageSize: number } }) => {
      server.gets.push(url)
      switch (url) {
        case '/api/inventory': {
          const { page, pageSize } = config!.params!
          if (pageSize > 100) throw refusal(400, { error: 'PageSize must be between 1 and 100.' })
          const items = server.items.slice((page - 1) * pageSize, page * pageSize)
          const data = { items, totalCount: server.items.length, page, pageSize, totalPages: Math.ceil(server.items.length / pageSize) }
          server.afterPage(page)
          return { data }
        }
        case '/api/supplier': return { data: server.suppliers }
        case '/api/purchaseorder':
          if (server.ordersError) throw server.ordersError
          return { data: [{ ...server.order }] }
        default: return { data: [] }
      }
    },
    // As the API does: the same number again changes nothing.
    post: async (_url: string, { requestId, ...body }: { requestId: string }) => {
      if (!server.numbers.includes(requestId)) server.posts.push(JSON.parse(JSON.stringify(body)))
      server.numbers.push(requestId)
      await server.reply
      if (server.postError) throw server.postError
      return { data: {} }
    },
    put: async (_url: string, { status, requestId }: { status: string; requestId: string }) => {
      if (!server.numbers.includes(requestId)) server.statuses.push(status)
      server.numbers.push(requestId)
      if (!['Pending', 'Approved', 'Shipped', 'Delivered', 'Cancelled'].includes(status)) throw refusal(400, {})
      server.order.status = status
      await server.reply
      if (server.putError) throw server.putError
      return { data: { ...server.order } }
    },
  },
}))

import StockMovements from '../StockMovements'
import PurchaseOrders from '../PurchaseOrders'

function renderPage(page: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
}

const choose = (option: HTMLOptionElement) =>
  fireEvent.change(option.closest('select')!, { target: { value: option.value } })

async function openDialog(page: React.ReactElement, button: RegExp) {
  renderPage(page)
  fireEvent.click(screen.getByRole('button', { name: button }))
  const dialog = within(screen.getByRole('dialog'))
  choose(await dialog.findByRole<HTMLOptionElement>('option', { name: /SYN-241\b/ }))
  const supplier = dialog.queryByText<HTMLOptionElement>('Acme') // Only the order form has one.
  if (supplier) choose(supplier)
  return dialog
}

beforeEach(() => {
  // The first and the 241st item share a name.
  server.items = Array.from({ length: 250 }, (_, n) => ({
    id: n + 1, sku: `SYN-${n + 1}`, name: n === 0 || n === 240 ? 'Bracket' : `Item ${n + 1}`, quantity: 5, unitPrice: n + 1,
  }))
  server.suppliers = [{ id: 8, name: 'First Listed' }, { id: 3, name: 'Acme' }]
  server.order = { id: 9, supplierName: 'Acme', orderDate: '2026-12-01T00:00:00Z', status: 'Shipped', totalAmount: 10, items: [] }
  server.posts = []
  server.numbers = []
  server.statuses = []
  server.gets = []
  server.postError = undefined
  server.putError = undefined
  server.ordersError = undefined
  server.reply = undefined
  server.afterPage = () => {}
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

describe('Recording a stock movement', () => {
  it('records the chosen item when the inventory has more than 100', async () => {
    const dialog = await openDialog(<StockMovements />, /Record Movement/)
    fireEvent.click(dialog.getByRole('button', { name: 'Record Movement' }))

    await screen.findByText('Stock movement recorded')
    expect(server.posts).toEqual([{ inventoryItemId: 241, type: 'IN', quantity: 1 }])
  })

  it('shows why the API refused it', async () => {
    const dialog = await openDialog(<StockMovements />, /Record Movement/)
    server.postError = refusal(400, 'Insufficient stock. Available: 5, Requested: 6')
    fireEvent.click(dialog.getByRole('button', { name: 'Record Movement' }))

    expect(await dialog.findByText('Insufficient stock. Available: 5, Requested: 6')).toBeInTheDocument()
  })

  it('asks for a check, not a repeat, when no reply arrives', async () => {
    const dialog = await openDialog(<StockMovements />, /Record Movement/)
    const reads = () => server.gets.filter((url) => url === '/api/stockmovement').length
    const before = reads()
    server.postError = new AxiosError('Network Error')
    fireEvent.click(dialog.getByRole('button', { name: 'Record Movement' }))

    expect(await dialog.findByText(/Could not confirm the movement/)).toBeInTheDocument()
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
  })
})

describe('Reading the item list in pages', () => {
  it('still offers every item when one is deleted between two pages', async () => {
    server.afterPage = () => { server.items = server.items.filter((item) => item.id !== 5) }
    const dialog = await openDialog(<StockMovements />, /Record Movement/)

    expect(dialog.getByRole('option', { name: /SYN-101\b/ })).toBeInTheDocument()
    expect(dialog.queryByText(/Some items may be missing/)).not.toBeInTheDocument()
  })

  it('says so when some items may still be missing', async () => {
    server.afterPage = () => { server.items = server.items.slice(1) }
    const dialog = await openDialog(<StockMovements />, /Record Movement/)

    expect(await dialog.findByText(/Some items may be missing/)).toBeInTheDocument()
  })
})

describe('A reply that arrives after the form was closed', () => {
  it.each([
    ['movement', <StockMovements />, /Record Movement/, 'Record Movement'],
    ['order', <PurchaseOrders />, /Create PO/, 'Create Order'],
  ])('%s: a refusal is still reported', async (kind, page, open, submit) => {
    const dialog = await openDialog(page, open)
    let answer = () => {}
    server.reply = new Promise((resolve) => { answer = resolve })
    server.postError = refusal(400, 'Synthetic refusal')
    fireEvent.click(dialog.getByRole('button', { name: submit }))
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    answer()

    expect(await screen.findByText(`Earlier ${kind}: Synthetic refusal`)).toBeInTheDocument()
  })
})

describe('A form reopened before the earlier reply arrives', () => {
  it.each([
    ['movement: recorded', <StockMovements />, /Record Movement/, 'Record Movement'],
    ['order: created', <PurchaseOrders />, /Create PO/, 'Create Order'],
  ])('stays open and says so (%s)', async (result, page, open, submit) => {
    const dialog = await openDialog(page, open)
    let answer = () => {}
    server.reply = new Promise((resolve) => { answer = resolve })
    fireEvent.click(dialog.getByRole('button', { name: submit }))
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: open }))
    answer()

    const next = within(await screen.findByRole('dialog'))
    expect(await next.findByText(`Earlier ${result}. Do not enter it again.`)).toBeInTheDocument()
  })
})

describe('Ordering and receiving stock', () => {
  it('orders the chosen item when another has the same name', async () => {
    const dialog = await openDialog(<PurchaseOrders />, /Create PO/)
    fireEvent.click(dialog.getByRole('button', { name: 'Create Order' }))

    await screen.findByText('Purchase order created successfully')
    expect(server.posts).toEqual([{ supplierId: 3, items: [{ inventoryItemId: 241, quantity: 1, unitPrice: 241 }] }])
  })

  it('asks for the supplier again when the form is reopened, even if the list has changed', async () => {
    const dialog = await openDialog(<PurchaseOrders />, /Create PO/)
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    server.suppliers = [{ id: 5, name: 'New Supplier' }]
    fireEvent.click(screen.getByRole('button', { name: /Create PO/ }))

    const next = within(screen.getByRole('dialog'))
    const supplier = await next.findByText('New Supplier')
    expect(supplier.closest('select')).toHaveDisplayValue('Select supplier...')
    choose(next.getByText<HTMLOptionElement>(/SYN-241\b/))
    fireEvent.click(next.getByRole('button', { name: 'Create Order' }))
    expect(await next.findByText('Please select a supplier.')).toBeInTheDocument()
    expect(server.posts).toEqual([])
  })

  it('receives a shipped order with the status the API knows', async () => {
    renderPage(<PurchaseOrders />)
    fireEvent.click(within(await screen.findByRole('row', { name: /PO-0009/ })).getByRole('button', { name: 'Deliver' }))

    await screen.findByText('Order advanced to Delivered')
    expect(server.statuses).toEqual(['Delivered'])
  })

  it('sends one delivery when its button is pressed again while saving', async () => {
    let release = () => {}
    server.reply = new Promise((resolve) => { release = resolve })
    renderPage(<PurchaseOrders />)
    const button = within(await screen.findByRole('row', { name: /PO-0009/ })).getByRole('button', { name: 'Deliver' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(button).toBeDisabled())
    release()

    await screen.findByText('Order advanced to Delivered')
    expect(server.statuses).toEqual(['Delivered'])
  })

  it('offers no second delivery while the list may still show the old status', async () => {
    server.putError = new AxiosError('Network Error')
    renderPage(<PurchaseOrders />)
    const button = () => within(screen.getByRole('row', { name: /PO-0009/ })).queryByRole('button', { name: 'Deliver' })
    await screen.findByRole('row', { name: /PO-0009/ })
    server.ordersError = new AxiosError('Network Error')
    fireEvent.click(button()!)

    await screen.findByText(/This list may be out of date/)
    expect(button()).toBeDisabled()
    fireEvent.click(button()!)
    expect(server.statuses).toEqual(['Delivered'])

    server.ordersError = undefined
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(button()).not.toBeInTheDocument())
  })

  it('offers no second delivery after leaving the page and coming back while it saves', async () => {
    let release = () => {}
    server.reply = new Promise((resolve) => { release = resolve })
    const Visit = ({ here }: { here: boolean }) => here ? <PurchaseOrders /> : null
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const at = (here: boolean) => <QueryClientProvider client={client}><MemoryRouter><Visit here={here} /></MemoryRouter></QueryClientProvider>
    const view = render(at(true))
    const button = async () => within(await screen.findByRole('row', { name: /PO-0009/ })).getByRole('button', { name: 'Deliver' })
    fireEvent.click(await button())
    view.rerender(at(false))
    view.rerender(at(true))
    await waitFor(() => expect(client.isFetching()).toBe(0)) // The list is current again, but the save still runs.
    fireEvent.click(await button())
    expect(await button()).toBeDisabled()
    expect(server.statuses).toEqual(['Delivered'])
    release()
  })

  it('shows the real status when the reply to a delivery is lost', async () => {
    server.putError = new AxiosError('Network Error')
    renderPage(<PurchaseOrders />)
    const row = await screen.findByRole('row', { name: /PO-0009/ })
    fireEvent.click(within(row).getByRole('button', { name: 'Deliver' }))

    await screen.findByText(/Could not confirm the change/)
    await waitFor(() => expect(within(screen.getByRole('row', { name: /PO-0009/ })).queryByRole('button')).not.toBeInTheDocument())
  })
})
