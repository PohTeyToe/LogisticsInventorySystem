import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AxiosError, type AxiosResponse } from 'axios'

vi.mock('../../../lib/demo', async (original) => ({ ...await original<object>(), DEMO: true, NEW_COPY_KEY: 'new-copy' }))
vi.mock('../../../api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

import client from '../../../api/client'
import { AuthProvider } from '../../../contexts/AuthContext'
import { useAuth } from '../../../hooks/useAuth'
import DemoGate from '../DemoGate'
import Login from '../../../pages/Login'

const get = vi.mocked(client.get)
const post = vi.mocked(client.post)
const refused = (status?: number) =>
  new AxiosError('Synthetic', undefined, undefined, undefined, status ? ({ status } as AxiosResponse) : undefined)

function App() {
  const { user, logout } = useAuth()
  return <button onClick={logout}>{user?.fullName ?? 'nobody'}</button>
}
const open = (path = '/') => render(
  <MemoryRouter initialEntries={[path]}><AuthProvider><DemoGate><App /></DemoGate></AuthProvider></MemoryRouter>,
)
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  get.mockReset().mockResolvedValue({ data: {} })
  post.mockReset().mockResolvedValue({ data: { token: 'guest-token', tenantId: 7 } })
})
afterEach(() => { vi.useRealTimers() })

it('a superseded wake-up check cannot open a second guest copy', async () => {
  render(<StrictMode><MemoryRouter><AuthProvider><DemoGate><App /></DemoGate></AuthProvider></MemoryRouter></StrictMode>)
  await pass(0)
  expect(post).toHaveBeenCalledExactlyOnceWith('/api/auth/guest')
})

it('opens for a visitor as a guest, with the tenant of the guest', async () => {
  open()
  await pass(0)
  expect(screen.getByText('Guest')).toBeInTheDocument()
  expect(post.mock.calls).toEqual([['/api/auth/guest']])
  expect([localStorage.getItem('auth_token'), localStorage.getItem('tenantId')]).toEqual(['guest-token', '7'])
})

it('says that the server is waking up, and opens when it answers', async () => {
  get.mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused(502))
  open()
  await pass(1000)
  expect(screen.queryByText(/Waking up/)).not.toBeInTheDocument()
  await pass(1500)
  expect(screen.getByText('Waking up the demo server')).toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()
  await pass(4000)
  expect(screen.getByText('Guest')).toBeInTheDocument()
  expect(post).toHaveBeenCalledOnce()
})

it('stops after three minutes, and tries again when asked', async () => {
  get.mockRejectedValue(refused())
  open()
  await pass(190_000)
  expect(screen.getByRole('alert')).toHaveTextContent('not answering')
  get.mockResolvedValue({ data: {} })
  fireEvent.click(screen.getByText('Try again'))
  await pass(0)
  expect(screen.getByText('Guest')).toBeInTheDocument()
})

it('says that the visit limit is reached, also on the sign-in page, and tries again when asked', async () => {
  post.mockRejectedValue(refused(429))
  const { unmount } = open()
  await pass(0)
  expect(screen.getByRole('alert')).toHaveTextContent('too many visits from this network. Please try again in ten minutes.')
  expect(screen.getByRole('alert')).not.toHaveTextContent('not answering')
  post.mockResolvedValue({ data: { token: 'guest-token', tenantId: 7 } })
  fireEvent.click(screen.getByText('Try again'))
  await pass(0)
  expect(screen.getByText('Guest')).toBeInTheDocument()
  unmount()

  localStorage.clear()
  post.mockRejectedValue(refused(429))
  render(<MemoryRouter initialEntries={['/login?ended']}><AuthProvider><Login /></AuthProvider></MemoryRouter>)
  expect(screen.getByRole('status')).toHaveTextContent('Your sign-in has run out.')
  fireEvent.click(screen.getByText('Look around as a guest'))
  await pass(0)
  expect(screen.getByText(/too many visits from this network/)).toBeInTheDocument()
})

it('keeps a stored sign-in, and waits while the client replaces one that is refused', async () => {
  localStorage.setItem('auth_token', 'mine')
  localStorage.setItem('auth_user', JSON.stringify({ email: 'a@example.test', fullName: 'Ann', tenantId: 1 }))
  const { unmount } = open()
  await pass(0)
  expect(screen.getByText('Ann')).toBeInTheDocument()
  unmount()

  get.mockRejectedValue(refused(401))
  open()
  await pass(10_000)
  expect(screen.queryByText('Ann')).not.toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()

  // The renewal got no answer at first, so the sign-in was kept. It works later, and the page opens.
  get.mockResolvedValue({ data: {} })
  await pass(5_000)
  expect(screen.getByText('Ann')).toBeInTheDocument()
})

const store = (token: string, user: object) => {
  localStorage.setItem('auth_token', token)
  localStorage.setItem('auth_user', JSON.stringify(user))
}

it('joins the copy of another tab that was faster', async () => {
  const theirs = { email: '', fullName: 'Guest of the other tab', tenantId: 9, guest: true }
  post.mockImplementation(async () => {
    store('their-token', theirs)
    return { data: { token: 'guest-token', tenantId: 7 } }
  })
  open()
  await pass(0)
  expect(screen.getByText('Guest of the other tab')).toBeInTheDocument()
  expect(localStorage.getItem('auth_token')).toBe('their-token')
})

it('loads again with a word about it when another tab started a new copy, even one with the same number', async () => {
  const reload = vi.fn()
  vi.stubGlobal('location', { reload })
  sessionStorage.clear()
  open()
  await pass(0)
  const user = localStorage.getItem('auth_user')
  const say = (newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', { key: 'auth_user', newValue }))

  say(null) // The other tab found out that the copy has ended. The new one follows.
  expect(reload).not.toHaveBeenCalled()
  say(user)
  expect(reload).toHaveBeenCalledOnce()
  expect(sessionStorage.getItem('new-copy')).not.toBeNull()
  vi.unstubAllGlobals()
})

it('starts no guest on the sign-in page', async () => {
  open('/login')
  await pass(0)
  expect(screen.getByText('nobody')).toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()
})

it('leaves someone who signs out signed out', async () => {
  open()
  await pass(0)
  fireEvent.click(screen.getByText('Guest'))
  await pass(0)
  expect(screen.getByText('nobody')).toBeInTheDocument()
  expect(post).toHaveBeenCalledOnce()
  expect(localStorage.getItem('tenantId')).toBeNull()
})
