import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { AxiosError, type AxiosResponse } from 'axios'

// Synthetic in-memory API with one row. Every write that gets through is stored, and then its reply is replaced by `writeError`.
const server = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  reads: 0,
  writes: 0,
  writeError: undefined as unknown,
}))

vi.mock('../../api/client', () => {
  const write = async (_url: string, body: unknown) => {
    server.writes++
    if (!onlineManager.isOnline()) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
    const { name } = body as { name: string }
    server.rows = [...server.rows, { ...server.rows[0], id: 8, name }]
    if (server.writeError) throw server.writeError
    return { data: {} }
  }
  const get = async (url: string) => {
    // The goods that the page shows with its list. Only reads of the list matter here.
    if (url === '/api/inventory') return { data: { items: [], totalCount: 0, page: 1, pageSize: 100, totalPages: 0 } }
    if (url === '/api/purchaseorder') return { data: [] }
    server.reads++
    return { data: server.rows }
  }
  return { default: { get, post: write, put: write } }
})

import Warehouses from '../Warehouses'
import Categories from '../Categories'

const failure = (status: number, data: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, { status, data } as AxiosResponse)
const lost = new AxiosError('Network Error', AxiosError.ERR_NETWORK)

const form = () => within(screen.getByRole('dialog'))
const nameField = () => form().getAllByRole('textbox')[0]
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })

beforeEach(() => {
  server.reads = 0
  server.writes = 0
  server.writeError = undefined
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

afterEach(() => {
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe.each([
  { noun: 'warehouse', page: <Warehouses />, add: 'Add Warehouse', row: { address: 'North', capacity: 100, isActive: true, itemCount: 0, utilizationPercentage: 0 } },
  { noun: 'category', page: <Categories />, add: 'Add Category', row: { description: 'Small', itemCount: 0 } },
])('A $noun that is not confirmed as saved', ({ noun, page, add, row }) => {
  const UNCONFIRMED = `Could not confirm whether the ${noun} was saved. It may have been, so check the ${noun} list.`

  async function openPage() {
    server.rows = [{ id: 7, name: 'Loaded', ...row }]
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>)
    await screen.findByText('Loaded')
  }

  const save = (kind: string) => {
    fireEvent.click(kind === 'new'
      ? screen.getByRole('button', { name: add })
      : within(screen.getByText('Loaded').closest('tr')!).getAllByRole('button').at(-2)!)
    fireEvent.change(nameField(), { target: { value: 'Draft' } })
    fireEvent.click(form().getByRole('button', { name: kind === 'new' ? 'Create' : 'Update' }))
  }

  it('a new one is tried at once without a connection, says so, and is not sent later', async () => {
    await openPage()
    act(() => onlineManager.setOnline(false))
    save('new')
    expect((await form().findByRole('alert')).textContent).toBe(UNCONFIRMED)
    fireEvent.click(form().getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: add })).toBeEnabled()

    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(server.reads).toBe(2)) // Only the list is read again.
    await settle()
    expect(server.writes).toBe(1)
    expect(screen.queryByText('Draft')).not.toBeInTheDocument()
  })

  describe.each(['new', 'edited'])('%s', (kind) => {
    it.each([
      ['a server error', failure(500, 'Synthetic text of the server')],
      ['a lost reply', lost],
      ['an unexpected fault of an older API', failure(400, { error: { message: 'Synthetic' } })],
    ])('says that it may have been saved, keeps the draft and reads the list again: %s', async (_what, error) => {
      await openPage()
      server.writeError = error
      save(kind)

      expect((await form().findByRole('alert')).textContent).toBe(UNCONFIRMED)
      expect(nameField()).toHaveValue('Draft')
      expect(await screen.findByText('Draft')).toBeInTheDocument() // The list shows that it was saved.
      expect(server.reads).toBe(2)
      expect(server.writes).toBe(1)
    })

    it.each([
      ['a reason', failure(400, 'Synthetic refusal'), 'Synthetic refusal'],
      ['no reason', failure(400, ''), `Not saved. Check the ${noun} details, then try again.`],
      ['an expired sign-in', failure(401, undefined), 'Not saved. Your sign-in had expired. Try again.'],
      ['the rate limit', failure(429, ''), 'Not accepted. Too many requests. Wait before trying again.'],
    ])('a refusal says that it was not saved, and reads nothing: %s', async (_what, error, message) => {
      await openPage()
      server.writeError = error
      save(kind)

      expect((await form().findByRole('alert')).textContent).toBe(message)
      expect(nameField()).toHaveValue('Draft')
      await settle()
      expect(server.reads).toBe(1)
    })
  })
})
