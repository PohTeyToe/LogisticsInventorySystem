import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { AxiosError, type AxiosResponse } from 'axios'

// Synthetic in-memory API. Each write waits for `reply`, if set, and then fails offline or with `writeError`, if set.
// `writes` holds every attempt, `saved` only those that got through.
const server = vi.hoisted(() => ({
  rows: [] as object[],
  reads: 0,
  writes: [] as { url: string; body: unknown }[],
  saved: [] as string[],
  reply: undefined as Promise<void> | undefined,
  writeError: undefined as unknown,
}))

vi.mock('../../api/client', () => {
  const write = async (url: string, body: unknown) => {
    server.writes.push({ url, body })
    await server.reply
    if (!onlineManager.isOnline()) throw new AxiosError('Network Error', AxiosError.ERR_NETWORK)
    if (server.writeError) throw server.writeError
    server.saved.push(url)
    return { data: {} }
  }
  return {
    default: {
      get: async (url: string) => {
        if (url !== '/api/supplier') return { data: [] } // The orders that are on their way.
        server.reads += 1
        return { data: server.rows }
      },
      post: write,
      put: write,
    },
  }
})

import Suppliers from '../Suppliers'

const supplier = (id: number, name: string) => ({ id, name, contactEmail: 'acme@example.test', phone: '1', address: 'North', activeOrderCount: 0 })
const failure = (status: number, data: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, { status, data } as AxiosResponse)

const REFUSED = 'Synthetic refusal'
const UNCONFIRMED = 'Could not confirm whether the supplier was saved. It may have been, so check the supplier list.'

const form = () => within(screen.getByRole('dialog'))
const nameField = () => form().getByPlaceholderText('Supplier name')
const type = (name: string) => fireEvent.change(nameField(), { target: { value: name } })
const press = (name: string) => fireEvent.click(form().getByRole('button', { name }))
const addButton = () => screen.getByRole('button', { name: 'Add Supplier' })
const editButton = () => within(screen.getByRole('row', { name: /Acme/ })).getAllByRole('button')[1] // Between Performance and Delete.

async function openPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><Suppliers /></MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Acme')
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })

/** Holds the replies to all writes until the returned function is called. */
function holdReplies() {
  let answer = () => {}
  server.reply = new Promise((resolve) => { answer = resolve })
  return () => answer()
}

beforeEach(() => {
  server.rows = [supplier(3, 'Acme')]
  server.reads = 0
  server.writes = []
  server.saved = []
  server.reply = undefined
  server.writeError = undefined
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  // jsdom may not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
})

afterEach(() => {
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('A supplier that is not saved', () => {
  it.each([
    ['a refusal with a reason', failure(400, REFUSED), REFUSED],
    ['a reason with markup, as plain text', failure(400, '<b>Name</b> is taken'), '<b>Name</b> is taken'],
    ['a refusal without one', failure(400, ''), 'Not saved. Check the supplier details, then try again.'],
    ['an expired sign-in', failure(401, undefined), 'Not saved. Your sign-in had expired. Try again.'],
    ['the rate limit', failure(429, ''), 'Not accepted. Too many requests. Wait before trying again.'],
    ['an unexpected fault', failure(400, { error: { message: 'Synthetic' } }), UNCONFIRMED],
    ['a server error, without its details', failure(500, 'Synthetic stack trace'), UNCONFIRMED],
    ['a lost reply', new AxiosError('Network Error', AxiosError.ERR_NETWORK), UNCONFIRMED],
  ])('says so inside the form, keeps the draft and is not sent again: %s', async (_kind, error, message) => {
    await openPage()
    server.writeError = error
    fireEvent.click(addButton())
    type('Draft')
    press('Create')

    expect((await form().findByRole('alert')).textContent).toBe(message)
    expect(nameField()).toHaveValue('Draft')
    expect(form().getByRole('button', { name: 'Create' })).toBeEnabled()
    expect(server.writes).toHaveLength(1)
    // The list is read again only when the supplier may be in it.
    await waitFor(() => expect(server.reads).toBe(message === UNCONFIRMED ? 2 : 1))
  })

  it('says so for an edit too', async () => {
    await openPage()
    server.writeError = failure(400, REFUSED)
    fireEvent.click(editButton())
    type('Renamed')
    press('Update')

    expect(await form().findByRole('alert')).toHaveTextContent(REFUSED)
    expect(nameField()).toHaveValue('Renamed')
    expect(server.writes).toEqual([
      { url: '/api/supplier/3', body: { name: 'Renamed', contactEmail: 'acme@example.test', phone: '1', address: 'North' } },
    ])
  })

  it('asks for the name inside the form, and sends nothing', async () => {
    await openPage()
    fireEvent.click(addButton())
    press('Create')

    expect(form().getByRole('alert')).toHaveTextContent('Please fill in all required fields')
    expect(server.writes).toEqual([])
  })

  it('can be sent again by hand, which clears the message', async () => {
    await openPage()
    server.writeError = failure(400, REFUSED)
    fireEvent.click(addButton())
    type('Draft')
    press('Create')
    await form().findByText(REFUSED)
    server.writeError = undefined
    const answer = holdReplies()
    press('Create')

    expect(form().queryByRole('alert')).not.toBeInTheDocument()
    answer()
    await screen.findByText('Supplier created successfully')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(server.writes).toHaveLength(2)
  })

  it('leaves no message for the next form', async () => {
    await openPage()
    server.writeError = failure(400, REFUSED)
    fireEvent.click(addButton())
    type('Draft')
    press('Create')
    await form().findByText(REFUSED)
    press('Cancel')
    fireEvent.click(addButton())

    expect(form().queryByRole('alert')).not.toBeInTheDocument()
    expect(nameField()).toHaveValue('')
  })

  it('does not put the request, with its token, in the console', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await openPage()
    const error = failure(400, REFUSED)
    server.writeError = error
    fireEvent.click(addButton())
    type('Draft')
    press('Create')

    await form().findByText(REFUSED)
    expect(log.mock.calls.flat()).not.toContain(error)
  })
})

describe('While a supplier is being saved', () => {
  it('a second press sends nothing, and the draft cannot change', async () => {
    await openPage()
    const answer = holdReplies()
    fireEvent.click(addButton())
    type('Draft')
    const button = form().getByRole('button', { name: 'Create' })
    fireEvent.click(button)
    fireEvent.click(button)

    expect(button).toBeDisabled()
    expect(nameField()).toBeDisabled()
    answer()
    await screen.findByText('Supplier created successfully')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(server.writes).toHaveLength(1)
  })

  // Otherwise the late reply could close the newer form, or show its error there.
  it.each([
    ['refused', failure(400, REFUSED), REFUSED],
    ['saved', undefined, 'Supplier created successfully'],
  ])('no other form opens after Cancel, until the first one is %s', async (_result, error, message) => {
    await openPage()
    server.writeError = error
    const answer = holdReplies()
    fireEvent.click(addButton())
    type('Earlier')
    press('Create')
    press('Cancel')

    expect(screen.getByRole('status')).toHaveTextContent('Saving the supplier...')
    expect(addButton()).toBeDisabled()
    expect(editButton()).toBeDisabled()
    answer()
    expect(await screen.findByText(message)).toBeInTheDocument() // As a toast, with no form in front of it.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(addButton())
    expect(nameField()).toHaveValue('')
    expect(form().queryByRole('alert')).not.toBeInTheDocument()
    expect(server.writes).toHaveLength(1)
  })
})

describe('A supplier saved offline', () => {
  const forms: [string, () => HTMLElement, string][] = [
    ['a new one', addButton, 'Create'],
    ['an edit', editButton, 'Update'],
  ]

  it.each(forms)('is tried at once, and not sent after reconnecting: %s', async (_kind, openButton, saveButton) => {
    await openPage()
    act(() => onlineManager.setOnline(false))
    fireEvent.click(openButton())
    type('Offline draft')
    press(saveButton)
    expect((await form().findByRole('alert')).textContent).toBe(UNCONFIRMED)

    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(server.reads).toBeGreaterThan(1)) // Only the list is read again.
    await settle()
    expect(server.saved).toEqual([])
    expect(server.writes).toHaveLength(1)
    expect(nameField()).toHaveValue('Offline draft')
    expect(form().getByRole('button', { name: saveButton })).toBeEnabled()
  })

  it.each(forms)('is not sent after Cancel and reconnecting: %s', async (_kind, openButton, saveButton) => {
    await openPage()
    act(() => onlineManager.setOnline(false))
    fireEvent.click(openButton())
    type('Cancelled draft')
    press(saveButton)
    press('Cancel')
    await settle()

    act(() => onlineManager.setOnline(true))
    await settle()
    expect(server.saved).toEqual([])
    expect(server.writes).toHaveLength(1)
    expect(screen.queryByText(/successfully/)).not.toBeInTheDocument()
    expect(addButton()).toBeEnabled()
  })
})
