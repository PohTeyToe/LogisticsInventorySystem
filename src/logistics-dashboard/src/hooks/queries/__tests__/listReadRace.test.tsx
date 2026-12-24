import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError } from 'axios'

type Row = Record<string, unknown> & { id: number }

// Synthetic in-memory API. A list read is decided when it is asked, like on a real server. With `hold` on,
// its reply then waits in `replies`. A write is always saved, and its reply is always lost.
const server = vi.hoisted(() => ({
  rows: {} as Record<string, Row[]>,
  down: false,
  hold: false,
  reads: 0,
  replies: [] as (() => void)[],
  posts: [] as string[],
}))

vi.mock('../../../api/client', () => ({
  default: {
    get: async (url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === '/api/supplier') return { data: [{ id: 3, name: 'Acme' }] }
      if (url === '/api/inventory') {
        const items = [{ id: 2, sku: 'SYN-2', name: 'Part 2', quantity: 5, unitPrice: 2 }]
        return { data: { items, totalCount: 1, page: 1, pageSize: 100, totalPages: 1 } }
      }
      const { type, status } = config?.params ?? {}
      // Every synthetic movement is of the same item, so its history is the whole list.
      const data = server.rows[url.replace('/item/2/history', '')].filter((row) => (!type || row.type === type) && (!status || row.status === status))
      const failed = server.down
      server.reads++
      if (server.hold) await new Promise<void>((resolve) => { server.replies.push(resolve) })
      if (failed) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
      return { data }
    },
    post: async (url: string) => {
      server.posts.push(url)
      server.rows[url].push(row(2, 'Saved Row'))
      throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
    },
  },
}))

import StockMovements from '../../../pages/StockMovements'
import PurchaseOrders from '../../../pages/PurchaseOrders'
import { useDashboardMovements, useDashboardOrders } from '../useDashboardQueries'
import { stockMovementKeys, useItemMovementHistory } from '../useStockMovementQueries'
import { purchaseOrderKeys } from '../usePurchaseOrderQueries'

// Fits both lists.
const row = (id: number, name: string, type = 'OUT', status = 'Pending'): Row => ({
  id, type, status, itemName: name, supplierName: name, itemSku: `SYN-${id}`, quantity: 4, reason: null,
  timestamp: '2026-12-01T00:00:00Z', orderDate: '2026-12-01T00:00:00Z', totalAmount: 10, items: [],
})

const movements = {
  name: 'stock movements', url: '/api/stockmovement', page: <StockMovements />, key: stockMovementKeys.all,
  filter: 'OUT', open: /Record Movement/, submit: 'Record Movement',
}
const orders = {
  name: 'purchase orders', url: '/api/purchaseorder', page: <PurchaseOrders />, key: purchaseOrderKeys.all,
  filter: 'Pending', open: /Create PO/, submit: 'Create Order',
}

function renderPage(page: React.ReactElement, retry: number | false = false) {
  // The app's stale time, so that a list taken for current is not read again on a visit.
  const client = new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 0, staleTime: 30_000 } } })
  const wrap = (content: React.ReactElement) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{content}</MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(wrap(page))
  return { client, show: (next: React.ReactElement) => rerender(wrap(next)) }
}

const readsAsked = (count: number) => waitFor(() => expect(server.reads).toBe(count))
const reply = (index: number) => act(async () => server.replies[index]())
const replyToAll = () => act(async () => {
  server.hold = false
  server.replies.forEach((send) => send())
})

/** Enters a row that is saved, but whose reply is lost. */
async function saveWithoutReply({ open, submit }: { open: RegExp; submit: string }) {
  fireEvent.click(screen.getByRole('button', { name: open }))
  const dialog = within(screen.getByRole('dialog'))
  const option = await dialog.findByRole<HTMLOptionElement>('option', { name: /SYN-2\b/ })
  fireEvent.change(option.closest('select')!, { target: { value: option.value } })
  if (submit === orders.submit) {
    const supplier = await dialog.findByRole<HTMLOptionElement>('option', { name: 'Acme' })
    const select = supplier.closest('select')!
    expect(select).toHaveDisplayValue('Select supplier...')
    fireEvent.change(select, { target: { value: supplier.value } })
  }
  fireEvent.click(dialog.getByRole('button', { name: submit }))
  await dialog.findByText(/Could not confirm/)
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
}

beforeEach(() => {
  server.rows = {
    '/api/stockmovement': [row(1, 'First Row')],
    '/api/purchaseorder': [row(1, 'First Row')],
  }
  server.down = false
  server.hold = false
  server.reads = 0
  server.replies = []
  server.posts = []
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

describe.each([movements, orders])('A read of $name that began before a save with a lost reply', (list) => {
  const { name, url, page, key, filter } = list

  it('is not shown on the first load. The list is read again and has the entry, sent once', async () => {
    server.hold = true
    renderPage(page)
    await readsAsked(1)
    await saveWithoutReply(list)

    await reply(0)
    await readsAsked(2)
    expect(screen.queryByText('First Row')).not.toBeInTheDocument()

    await reply(1)
    expect(await screen.findByText('Saved Row')).toBeInTheDocument()
    expect(screen.getByText('First Row')).toBeInTheDocument()
    expect(server.reads).toBe(2)
    expect(server.posts).toEqual([url])
  })

  it('gives a warning, not the old rows, when reading again fails', async () => {
    server.hold = true
    renderPage(page)
    await readsAsked(1)
    await saveWithoutReply(list)
    server.down = true
    await replyToAll()

    expect(await screen.findByRole('alert')).toHaveTextContent(`Could not load ${name}.`)
    expect(screen.queryByText('First Row')).not.toBeInTheDocument()

    server.down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Saved Row')).toBeInTheDocument()
    expect(server.posts).toEqual([url])
  })

  it('is not shown when it was itself a retry of a failed first load', async () => {
    server.down = true
    renderPage(page)
    await screen.findByRole('alert')
    server.down = false
    server.hold = true
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await readsAsked(2)
    await saveWithoutReply(list)
    await replyToAll()

    expect(await screen.findByText('Saved Row')).toBeInTheDocument()
    expect(server.reads).toBe(3)
    expect(server.posts).toEqual([url])
  })

  it('is read again for a change during the second read too', async () => {
    server.hold = true
    const { client } = renderPage(page)
    await readsAsked(1)
    await saveWithoutReply(list)
    await reply(0)
    await readsAsked(2)
    server.rows[url].push(row(3, 'Later Row'))
    void client.invalidateQueries({ queryKey: key })
    await reply(1)
    await readsAsked(3)
    expect(screen.queryByText('Saved Row')).not.toBeInTheDocument()

    await reply(2)
    expect(await screen.findByText('Later Row')).toBeInTheDocument()
    expect(screen.getByText('Saved Row')).toBeInTheDocument()
  })

  // Every failed movement refreshes twice, so a replaced read can still be running and answer first.
  it.each([
    ['first load', 0],
    ['refresh', 1],
    ['repeated refresh', 2],
  ])('is not kept as current when its %s was left for another filter', async (_kind, refreshes) => {
    // Only in the unfiltered list.
    server.rows[url].push(row(3, 'Other Row', 'IN', 'Shipped'))
    server.hold = refreshes === 0
    const { client } = renderPage(page)
    if (refreshes > 0) {
      await screen.findByText('Other Row')
      server.hold = true
      for (let n = 0; n < refreshes; n++) void client.invalidateQueries({ queryKey: key })
    }
    const left = refreshes || 1
    await waitFor(() => expect(server.replies).toHaveLength(left))
    fireEvent.click(screen.getByRole('button', { name: filter }))
    await waitFor(() => expect(server.replies).toHaveLength(left + 1))
    await saveWithoutReply(list)
    await replyToAll()

    expect(await screen.findByText('Saved Row')).toBeInTheDocument()
    expect(screen.queryByText('Other Row')).not.toBeInTheDocument()
    await waitFor(() => expect(client.isFetching()).toBe(0))

    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(await screen.findByText('Other Row')).toBeInTheDocument()
    expect(await screen.findByText('Saved Row')).toBeInTheDocument()
    expect(server.posts).toEqual([url])
  })

  it('costs no extra read when nothing changes meanwhile', async () => {
    const { client } = renderPage(page)
    await screen.findByText('First Row')
    expect(server.reads).toBe(1)

    await act(() => client.invalidateQueries({ queryKey: key }))
    expect(server.reads).toBe(2)
  })
})

it('covers an order list that the Dashboard began to read', async () => {
  const DashboardOrders = () => {
    useDashboardOrders()
    return null
  }
  server.hold = true
  const { show } = renderPage(<DashboardOrders />)
  await readsAsked(1)
  show(<PurchaseOrders />)
  await saveWithoutReply(orders)
  expect(server.reads).toBe(1)
  await replyToAll()

  expect(await screen.findByText('Saved Row')).toBeInTheDocument()
  expect(server.reads).toBe(2)
  expect(server.posts).toEqual([orders.url])
})

// Hook output only: these check what the item drawer and the Dashboard are given, not how they show it.
const Rows = ({ rows = [] }: { rows?: { id: number; itemName: string }[] }) => (
  <ul aria-label="Hook rows">{rows.map((r) => <li key={r.id}>{r.itemName}</li>)}</ul>
)
const ItemHistory = () => <Rows rows={useItemMovementHistory(2).data} />
const LatestMovements = () => <Rows rows={useDashboardMovements().data} />
const hookRows = () => within(screen.getByRole('list', { name: 'Hook rows' }))

describe.each([
  ['item history', <ItemHistory />],
  ['latest Dashboard movements', <LatestMovements />],
])('A read of the %s that began before a save with a lost reply', (_name, view) => {
  it('is not given out on the first load. It is read again and has the entry, sent once', async () => {
    server.hold = true
    renderPage(<>{view}<StockMovements /></>)
    await readsAsked(2) // The hook's, then the page's.
    await saveWithoutReply(movements)

    await reply(0)
    await readsAsked(3)
    expect(hookRows().queryByText('First Row')).not.toBeInTheDocument()

    await replyToAll()
    expect(await hookRows().findByText('Saved Row')).toBeInTheDocument()
    expect(server.posts).toEqual([movements.url])
  })

  it.each(['first load', 'refresh'])('is not kept as current when its %s was left for another page', async (kind) => {
    server.hold = kind === 'first load'
    const { client, show } = renderPage(view)
    if (kind === 'refresh') {
      await hookRows().findByText('First Row')
      server.hold = true
      void client.invalidateQueries({ queryKey: movements.key })
    }
    await waitFor(() => expect(server.replies).toHaveLength(1))
    show(<StockMovements />)
    await waitFor(() => expect(server.replies).toHaveLength(2))
    await saveWithoutReply(movements)
    await replyToAll()
    await waitFor(() => expect(client.isFetching()).toBe(0))

    const reads = server.reads
    show(view)
    expect(hookRows().getByText('Saved Row')).toBeInTheDocument()
    expect(server.reads).toBe(reads) // Already read again, so the visit needs no new read.
    expect(server.posts).toEqual([movements.url])
  })

  it('is retried when its refresh fails after the view was closed and opened again', async () => {
    const { client, show } = renderPage(view, 1)
    await hookRows().findByText('First Row')
    server.rows[movements.url].push(row(2, 'Saved Row'))
    server.hold = true
    server.down = true
    void client.invalidateQueries({ queryKey: movements.key })
    await waitFor(() => expect(server.replies).toHaveLength(1))
    show(<></>) // Leaving cancels the retry. Coming back must restore it.
    show(view)
    server.down = false
    await replyToAll()

    expect(await hookRows().findByText('Saved Row')).toBeInTheDocument()
    expect(server.reads).toBe(3)
  })
})
