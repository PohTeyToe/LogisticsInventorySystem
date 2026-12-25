import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import client from '../client'

const RENEWAL = 'post /api/auth/refresh'
let stored: Map<string, string>
let sent: string[]
let renewalStatus: number
let duringRenewal: () => void
let page: { href: string }

client.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
  const request = `${config.method} ${config.url}`
  const token = String(config.headers.Authorization)
  sent.push(request)
  if (request === RENEWAL) duringRenewal()
  const status = request === RENEWAL ? renewalStatus : token === 'Bearer new' ? 200 : 401
  const response = { status, statusText: '', headers: {}, config, data: request === RENEWAL ? { token: 'new', refreshToken: 'next' } : {} }
  if (status === 200) return response
  throw new AxiosError(`Synthetic ${status}`, undefined, config, undefined, status ? response : undefined)
}

beforeEach(() => {
  stored = new Map([['auth_token', 'old'], ['auth_refresh_token', 'first'], ['auth_user', '{}']])
  sent = []
  renewalStatus = 200
  duringRenewal = () => {}
  page = { href: '/inventory' }
  vi.stubGlobal('location', page)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
})
afterEach(() => { vi.unstubAllGlobals() })

it('renews an expired sign-in once for several reads, and sends each again', async () => {
  await Promise.all(['/a', '/b'].map((url) => client.get(url)))
  expect(sent).toEqual(['get /a', 'get /b', RENEWAL, 'get /a', 'get /b'])
  expect([stored.get('auth_token'), stored.get('auth_refresh_token'), page.href]).toEqual(['new', 'next', '/inventory'])
})

it('renews for a write, and leaves the write to the user', async () => {
  await expect(client.post('/a')).rejects.toThrow('401')
  await client.post('/a')
  expect(sent).toEqual(['post /a', RENEWAL, 'post /a'])
})

it('opens the sign-in page when the renewal is refused, and keeps the sign-in when it gets no answer', async () => {
  renewalStatus = 0
  await expect(client.get('/a')).rejects.toThrow('401')
  expect([stored.size, page.href]).toEqual([3, '/inventory'])
  renewalStatus = 401
  await expect(client.get('/a')).rejects.toThrow('401')
  expect([stored.size, page.href]).toEqual([0, '/login?ended'])
})

it('does not bring back a sign-in that ended during the renewal', async () => {
  duringRenewal = () => stored.clear() // Signed out before the reply.
  await expect(client.get('/a')).rejects.toThrow('401')
  expect([stored.size, page.href]).toEqual([0, '/inventory'])
})

it('leaves the page and the sign-in alone for a wrong password', async () => {
  await expect(client.post('/api/auth/login', {})).rejects.toThrow('401')
  expect([sent, stored.size, page.href]).toEqual([['post /api/auth/login'], 3, '/inventory'])
})

it('starts a new visit for a guest, who has nothing to renew', async () => {
  const reload = vi.fn()
  Object.assign(page, { reload })
  stored = new Map([['auth_token', 'old'], ['auth_user', '{"guest":true}'], ['tenantId', '7']])
  await expect(client.get('/a')).rejects.toThrow('401')
  expect([sent, stored.size, page.href]).toEqual([['get /a'], 0, '/inventory'])
  expect(reload).toHaveBeenCalledOnce()
})

it('never sends a guest to the sign-in page, however many requests are refused, or when another tab was first', async () => {
  const reload = vi.fn()
  Object.assign(page, { reload })
  stored = new Map([['auth_token', 'old'], ['auth_user', '{"guest":true}'], ['tenantId', '7']])
  const late = client.get('/late')
  await expect(client.get('/a')).rejects.toThrow('401')
  await expect(late).rejects.toThrow('401')
  await expect(client.get('/b')).rejects.toThrow('401') // Sent without a sign-in, before the page has loaded again.
  expect([stored.size, page.href]).toEqual([0, '/inventory'])

  // As in a second tab: its request was under way when the first tab cleared the sign-in.
  stored = new Map([['auth_token', 'old'], ['auth_user', '{"guest":true}']])
  const underWay = client.get('/c')
  await Promise.resolve()
  stored.clear()
  await expect(underWay).rejects.toThrow('401')
  expect(page.href).toBe('/inventory')
})
