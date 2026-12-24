import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { AxiosError, type AxiosResponse } from 'axios'

type Fate = 'refused' | 'limited' | 'fault' | 'reply lost' | 'not sent'

// Synthetic in-memory API. A delete removes the row unless its fate says otherwise, and answers 404 for a missing one.
// With `hold` on, each delete waits in `replies` before it is decided. With `down` on, reads fail.
const server = vi.hoisted(() => ({
  rows: {} as Record<string, { id: number }[]>,
  fates: {} as Record<number, Fate | undefined>,
  hold: false,
  replies: {} as Record<number, () => void>,
  deletes: [] as number[],
  reads: [] as string[],
  down: false,
}))

const failure = (status: number, data: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, { status, data } as AxiosResponse)

vi.mock('../../api/client', () => ({
  default: {
    get: async (url: string, config?: { params?: { page: number; pageSize: number } }) => {
      server.reads.push(url)
      if (server.down) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
      const rows = [...(server.rows[url] ?? [])]
      if (url !== '/api/inventory') return { data: rows }
      const { page, pageSize } = config!.params!
      const items = rows.slice((page - 1) * pageSize, page * pageSize)
      return { data: { items, totalCount: rows.length, page, pageSize, totalPages: Math.ceil(rows.length / pageSize) } }
    },
    delete: async (path: string) => {
      const url = path.slice(0, path.lastIndexOf('/'))
      const id = Number(path.slice(url.length + 1))
      server.deletes.push(id)
      if (server.hold) await new Promise<void>((resolve) => { server.replies[id] = resolve })
      const fate = server.fates[id]
      if (fate === 'not sent') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
      if (!server.rows[url].some((row) => row.id === id)) throw failure(404, 'Not found')
      if (fate === 'refused') throw failure(400, 'Still in use.')
      if (fate === 'limited') throw failure(429, '')
      if (fate === 'fault') throw failure(400, { error: { message: 'Unexpected' } })
      server.rows[url] = server.rows[url].filter((row) => row.id !== id)
      if (fate === 'reply lost') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
      return { data: undefined }
    },
  },
}))

import Inventory from '../Inventory'
import Categories from '../Categories'
import Suppliers from '../Suppliers'
import Warehouses from '../Warehouses'

// Fits all four lists.
const row = (id: number) => ({
  id, name: `Part ${id}`, sku: `SYN-${id}`, quantity: 5, unitPrice: 2, reorderLevel: 1, categoryName: 'Bolts', warehouseName: 'North',
  description: '', itemCount: 0, contactEmail: '', phone: '', address: '', activeOrderCount: 0, capacity: 100, utilizationPercentage: 10, isActive: true,
})
const rows = (count: number) => Array.from({ length: count }, (_, index) => row(index + 1))

const inventory = { name: 'inventory', url: '/api/inventory', page: <Inventory />, noun: 'item(s)', bulk: 'Delete Selected Items', single: 'Delete Inventory Item' }
const lists = [
  inventory,
  { name: 'categories', url: '/api/category', page: <Categories />, noun: 'category(ies)', bulk: 'Delete Selected Categories', single: 'Delete Category' },
  { name: 'suppliers', url: '/api/supplier', page: <Suppliers />, noun: 'supplier(s)', bulk: 'Delete Selected Suppliers', single: 'Delete Supplier' },
  { name: 'warehouses', url: '/api/warehouse', page: <Warehouses />, noun: 'warehouse(s)', bulk: 'Delete Selected Warehouses', single: 'Delete Warehouse' },
]

async function openPage(page: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrap = (content: React.ReactElement) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{content}</MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(wrap(page))
  await screen.findByText('Part 1')
  return { show: (next: React.ReactElement) => rerender(wrap(next)) }
}

const tableRow = (name: string) => within(screen.getByText(name).closest('tr')!)
const box = (name: string) => tableRow(name).getByRole('checkbox')
const tick = (...names: string[]) => names.forEach((name) => fireEvent.click(box(name)))
// The dialog has no role of its own, so find it by its title.
const dialog = (title: string) => within(screen.getByText(title).parentElement!)
const press = (title: string, name: string) => fireEvent.click(dialog(title).getByRole('button', { name }))
const barButton = (name: string) => screen.getByRole('button', { name })
const reply = (id: number) => act(async () => server.replies[id]())
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })

beforeEach(() => {
  server.rows = {}
  server.fates = {}
  server.hold = false
  server.replies = {}
  server.deletes = []
  server.reads = []
  server.down = false
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
})

afterEach(() => {
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

describe.each(lists)('Deleting selected $name', ({ url, page, noun, bulk, single }) => {
  beforeEach(() => { server.rows = { [url]: rows(6) } })

  it('deletes each once, says so, and reads the list again once', async () => {
    await openPage(page)
    tick('Part 1', 'Part 2', 'Part 3')
    fireEvent.click(barButton('Delete Selected'))
    server.reads = []
    press(bulk, 'Delete All')

    expect(await screen.findByText(`3 ${noun} deleted successfully`)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Part 1')).not.toBeInTheDocument())
    await settle()
    expect(server.deletes).toEqual([1, 2, 3])
    expect(server.reads.filter((read) => read === url)).toHaveLength(1)
    expect(screen.queryByText(bulk)).not.toBeInTheDocument()
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()
  })

  it('tells deleted, gone, refused and unknown apart, and keeps only the refused rows selected', async () => {
    await openPage(page)
    tick('Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5', 'Part 6')
    server.rows[url] = server.rows[url].filter((item) => item.id !== 2) // Deleted by someone else.
    server.fates = { 3: 'refused', 4: 'reply lost', 5: 'fault', 6: 'limited' }
    fireEvent.click(barButton('Delete Selected'))
    press(bulk, 'Delete All')

    expect(await screen.findByText(
      `1 ${noun} deleted successfully, 1 already gone. `
      + '2 not confirmed and may already be deleted: Part 4, Part 5. Check the list before deleting again. '
      + '2 not deleted: Part 3, Part 6. Still in use. / Not accepted. Too many requests. Wait before trying again.',
    )).toBeInTheDocument()
    // The list is read again, although some deletes failed.
    await waitFor(() => expect(screen.queryByText('Part 4')).not.toBeInTheDocument())
    expect(box('Part 3')).toBeChecked()
    expect(box('Part 5')).not.toBeChecked()
    expect(box('Part 6')).toBeChecked()
    expect(screen.getByText('2 items selected')).toBeInTheDocument()

    // The dialog is closed, and nothing is sent again until the user starts over.
    expect(screen.queryByText(bulk)).not.toBeInTheDocument()
    await settle()
    expect(server.deletes).toEqual([1, 2, 3, 4, 5, 6])

    server.fates = {}
    fireEvent.click(barButton('Delete Selected'))
    press(bulk, 'Delete All')
    expect(await screen.findByText(`2 ${noun} deleted successfully`)).toBeInTheDocument()
    expect(screen.queryByText(/not deleted/)).not.toBeInTheDocument()
    expect(server.deletes).toEqual([1, 2, 3, 4, 5, 6, 3, 6])
  })

  it('waits for slow answers, ignores a second click, and does not pretend to cancel', async () => {
    server.hold = true
    server.fates = { 1: 'refused' }
    await openPage(page)
    tick('Part 1', 'Part 2')
    fireEvent.click(barButton('Delete Selected'))
    const confirm = dialog(bulk).getByRole('button', { name: 'Delete All' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)

    expect(await dialog(bulk).findByRole('button', { name: 'Deleting…' })).toBeDisabled()
    expect(dialog(bulk).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    press(bulk, 'Close')
    expect(screen.queryByText(bulk)).not.toBeInTheDocument()
    expect(barButton('Deselect All')).toBeDisabled() // It would look like a way to stop the batch.
    expect(tableRow('Part 2').getAllByRole('button').at(-1)).toBeDisabled()
    await reply(1) // One failure does not end the batch.
    await settle()
    expect(barButton('Deleting…')).toBeDisabled()
    expect(screen.queryByText(bulk)).not.toBeInTheDocument()

    await reply(2)
    expect(await screen.findByText(`1 ${noun} deleted successfully. 1 not deleted: Part 1. Still in use.`)).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Delete Selected' })).toBeEnabled()
    expect(server.deletes).toEqual([1, 2])
  })

  it('knows about a running batch when the page is left and opened again', async () => {
    server.hold = true
    server.fates = { 1: 'refused' }
    const { show } = await openPage(page)
    tick('Part 1', 'Part 2')
    fireEvent.click(barButton('Delete Selected'))
    press(bulk, 'Delete All')
    await waitFor(() => expect(server.deletes).toEqual([1, 2]))

    show(<></>)
    show(page)
    await screen.findByText('Part 2')
    expect(barButton('Deleting…')).toBeDisabled()
    tick('Part 2', 'Part 3')
    expect(barButton('Deleting…')).toBeDisabled()
    await reply(1)
    await reply(2)

    expect(await screen.findByText(`1 ${noun} deleted successfully. 1 not deleted: Part 1. Still in use.`)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Part 2')).not.toBeInTheDocument())
    expect(box('Part 3')).toBeChecked()
    expect(screen.getByText('1 item selected')).toBeInTheDocument()
    expect(server.deletes).toEqual([1, 2])
  })

  it('shows that a selection of one row is running, also when the page is opened again', async () => {
    server.hold = true
    const { show } = await openPage(page)
    tick('Part 1')
    fireEvent.click(barButton('Delete Selected'))
    press(bulk, 'Delete All')
    await dialog(bulk).findByRole('button', { name: 'Deleting…' })
    press(bulk, 'Close')
    expect(barButton('Deleting…')).toBeDisabled()
    expect(barButton('Deselect All')).toBeDisabled()

    show(<></>)
    show(page)
    await screen.findByText('Part 1')
    expect(barButton('Deleting…')).toBeDisabled()
    await reply(1)
    await waitFor(() => expect(screen.queryByText('Part 1')).not.toBeInTheDocument())
    expect(server.deletes).toEqual([1])
  })

  it('sends nothing offline, and nothing later either', async () => {
    await openPage(page)
    tick('Part 1', 'Part 2')
    act(() => onlineManager.setOnline(false))
    fireEvent.click(barButton('Delete Selected'))
    press(bulk, 'Delete All')
    expect(await screen.findByText('You are offline. Nothing was sent.')).toBeInTheDocument()

    act(() => onlineManager.setOnline(true))
    await settle()
    expect(server.deletes).toEqual([])
    expect(screen.getByText('2 items selected')).toBeInTheDocument()
    expect(screen.getByText('Part 1')).toBeInTheDocument()
  })

  it('does not keep a row selected after its own delete, even when it was already gone', async () => {
    await openPage(page)
    tick('Part 1', 'Part 2', 'Part 3')
    fireEvent.click(tableRow('Part 1').getAllByRole('button').at(-1)!)
    press(single, 'Delete')
    await waitFor(() => expect(screen.queryByText('Part 1')).not.toBeInTheDocument())
    expect(screen.getByText('2 items selected')).toBeInTheDocument()

    server.rows[url] = server.rows[url].filter((item) => item.id !== 2) // Deleted by someone else.
    fireEvent.click(tableRow('Part 2').getAllByRole('button').at(-1)!)
    press(single, 'Delete')
    await waitFor(() => expect(screen.queryByText('Part 2')).not.toBeInTheDocument())
    expect(screen.getByText('1 item selected')).toBeInTheDocument()
    expect(box('Part 3')).toBeChecked()
    expect(server.deletes).toEqual([1, 2])
  })

  it('names the rows it could not confirm until dismissed, and says when the list could not be read again', async () => {
    await openPage(page)
    tick('Part 1', 'Part 2')
    server.fates = { 1: 'not sent', 2: 'reply lost' }
    server.down = true
    fireEvent.click(barButton('Delete Selected'))
    press(bulk, 'Delete All')

    const notice = '2 not confirmed and may already be deleted: Part 1, Part 2. Check the list before deleting again.'
    expect(await screen.findByText(notice)).toBeInTheDocument()
    expect(await screen.findByText(/Could not refresh/)).toBeInTheDocument()
    expect(box('Part 1')).not.toBeChecked()
    expect(box('Part 2')).not.toBeChecked()

    // Another try offline sends nothing, and does not hide the names.
    act(() => onlineManager.setOnline(false))
    tick('Part 1')
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Selected' }))
    press(bulk, 'Delete All')
    expect(await screen.findByText('You are offline. Nothing was sent.')).toBeInTheDocument()
    expect(screen.getByText(notice)).toBeInTheDocument()
    expect(server.deletes).toEqual([1, 2])

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
  })
})

const trash = (name: string) => tableRow(name).getAllByRole('button').at(-1)!

describe.each(lists)('Deleting one row of $name', ({ url, page, single }) => {
  beforeEach(() => { server.rows = { [url]: rows(4) } })

  it('sends one request for two clicks, and no other delete until the answer', async () => {
    server.hold = true
    await openPage(page)
    tick('Part 2')
    fireEvent.click(trash('Part 1'))
    const confirm = dialog(single).getByRole('button', { name: 'Delete' })
    act(() => { // Both before the page can turn the button off.
      confirm.click()
      confirm.click()
    })
    await waitFor(() => expect(server.deletes).not.toHaveLength(0))
    expect(server.deletes).toEqual([1])
    expect(await dialog(single).findByRole('button', { name: 'Deleting…' })).toBeDisabled()

    press(single, 'Close')
    tick('Part 1')
    expect(barButton('Delete Selected')).toBeDisabled()
    expect(trash('Part 3')).toBeDisabled()
    await reply(1)
    expect(await screen.findByText('"Part 1" deleted successfully')).toBeInTheDocument()
    await waitFor(() => expect(barButton('Delete Selected')).toBeEnabled())
    expect(screen.getByText('1 item selected')).toBeInTheDocument()
    expect(box('Part 2')).toBeChecked()
    expect(server.deletes).toEqual([1])
  })

  it('names a refused row with the reason, and deletes it when asked again', async () => {
    server.fates = { 1: 'refused' }
    await openPage(page)
    fireEvent.click(trash('Part 1'))
    press(single, 'Delete')
    const notice = '1 not deleted: Part 1. Still in use.'
    expect(await screen.findByText(notice)).toBeInTheDocument()
    expect(screen.getByText('"Part 1" needs checking. See above the list.')).toBeInTheDocument()
    expect(screen.queryByText(single)).not.toBeInTheDocument()

    server.fates = {}
    await waitFor(() => expect(trash('Part 1')).toBeEnabled())
    fireEvent.click(trash('Part 1'))
    press(single, 'Delete')
    expect(await screen.findByText('"Part 1" deleted successfully')).toBeInTheDocument()
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
    expect(server.deletes).toEqual([1, 1])
  })

  it.each(['reply lost', 'fault'] as const)('does not call it failed, or offer it again, when the outcome is unknown: %s', async (fate) => {
    server.fates = { 1: fate }
    await openPage(page)
    fireEvent.click(trash('Part 1'))
    press(single, 'Delete')
    expect(await screen.findByText(
      '1 not confirmed and may already be deleted: Part 1. Check the list before deleting again.',
    )).toBeInTheDocument()
    expect(screen.queryByText(/failed/i)).not.toBeInTheDocument()
    expect(screen.queryByText(single)).not.toBeInTheDocument()
    await settle()
    expect(server.deletes).toEqual([1])
    expect(server.reads.filter((read) => read === url)).toHaveLength(2) // The list is read again.
  })

  it('says when someone else had already deleted it', async () => {
    await openPage(page)
    server.rows[url] = server.rows[url].filter((item) => item.id !== 1)
    fireEvent.click(trash('Part 1'))
    press(single, 'Delete')
    expect(await screen.findByText('"Part 1" already gone')).toBeInTheDocument()
  })

  it('sends nothing offline, and nothing later either', async () => {
    await openPage(page)
    act(() => onlineManager.setOnline(false))
    fireEvent.click(trash('Part 1'))
    press(single, 'Delete')
    expect(await screen.findByText('You are offline. Nothing was sent.')).toBeInTheDocument()

    act(() => onlineManager.setOnline(true))
    await settle()
    expect(server.deletes).toEqual([])
    expect(screen.getByText('Part 1')).toBeInTheDocument()
  })

  it('gives the result when the page is left and opened again', async () => {
    server.hold = true
    const { show } = await openPage(page)
    fireEvent.click(trash('Part 1'))
    press(single, 'Delete')
    await waitFor(() => expect(server.deletes).toEqual([1]))

    show(<></>)
    show(page)
    await screen.findByText('Part 1')
    expect(trash('Part 1')).toBeDisabled()
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument() // The bar is for selected rows.
    await reply(1)
    expect(await screen.findByText('"Part 1" deleted successfully')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Part 1')).not.toBeInTheDocument())
  })
})

it.each([
  ['pressed twice', '{Enter}{Enter}'],
  ['held down', '{Enter>5/}'],
])('sends one request when Enter is %s', async (_, keys) => {
  server.rows[inventory.url] = rows(2)
  server.hold = true
  const user = userEvent.setup()
  await openPage(inventory.page)
  fireEvent.click(trash('Part 1'))
  dialog(inventory.single).getByRole('button', { name: 'Delete' }).focus()
  await user.keyboard(keys)
  expect(server.deletes).toEqual([1])
})

it('deletes rows selected on different pages', async () => {
  server.rows[inventory.url] = rows(25)
  await openPage(inventory.page)
  tick('Part 1')
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await screen.findByText('Part 21')
  tick('Part 21')
  expect(screen.getByText('2 items selected, 1 not shown on this page')).toBeInTheDocument()
  fireEvent.click(barButton('Delete Selected'))
  expect(dialog(inventory.bulk).getByText(
    'Are you sure you want to delete 2 selected item(s)? 1 not shown on this page. This action cannot be undone.',
  )).toBeInTheDocument()
  press(inventory.bulk, 'Delete All')

  expect(await screen.findByText('2 item(s) deleted successfully')).toBeInTheDocument()
  expect(server.deletes).toEqual([1, 21])
})
