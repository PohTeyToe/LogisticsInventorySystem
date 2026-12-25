import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

const pages = vi.hoisted(() => ({ settings: 0, items: 0, itemsFail: false }))

vi.mock('../../../contexts/SignalRContext', () => ({ SignalRProvider: ({ children }: { children: ReactNode }) => children }))
vi.mock('../../../api/client', () => ({ default: { get: async () => ({ data: [] }) }, getTenantId: () => '1' }))
vi.mock('../../../pages/Settings', () => ({ default: () => { pages.settings++; throw new Error('Synthetic fault') } }))
vi.mock('../../../pages/Inventory', () => ({
  default: () => {
    pages.items++
    if (pages.itemsFail) throw new Error('Synthetic fault')
    return 'Items page'
  },
}))
vi.mock('../../../pages/Categories', () => ({ default: () => <input aria-label="Draft" /> }))

import App from '../../../App'

const FAILED = 'Something went wrong'
const open = (page: string) => fireEvent.click(screen.getByRole('link', { name: page }))

beforeEach(async () => {
  Object.assign(pages, { settings: 0, items: 0, itemsFail: false })
  vi.spyOn(console, 'error').mockImplementation(() => {}) // React and the boundary log the fault.
  const stored = new Map([['auth_token', 'session-a'], ['auth_user', JSON.stringify({ email: 'a@example.test', tenantId: 1 })]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value) },
    removeItem: (key: string) => { stored.delete(key) },
  })
  window.history.pushState(null, '', '/settings')
  render(<App />)
  await screen.findByText(FAILED)
})

describe('After a page has failed', () => {
  it('the next page opens, and the failed one says so again on a later visit', async () => {
    open('Items')
    expect(await screen.findByText('Items page')).toBeInTheDocument()
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument()

    const tries = pages.settings
    open('Settings')
    expect(await screen.findByText(FAILED)).toBeInTheDocument()
    expect(pages.settings).toBeGreaterThan(tries)
  })

  it('a next page that fails too says so, and is not tried without end', async () => {
    pages.itemsFail = true
    open('Items')
    expect(await screen.findByText(FAILED)).toBeInTheDocument()
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(pages.items).toBeGreaterThan(0)
    expect(pages.items).toBeLessThan(10)
    expect(screen.getByText(FAILED)).toBeInTheDocument()
  })

  it('a page keeps what was typed when only the end of the address changes', async () => {
    open('Categories')
    const draft = await screen.findByLabelText('Draft')
    fireEvent.change(draft, { target: { value: 'Bolts' } })
    act(() => {
      window.history.pushState(null, '', '/categories?sort=name')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    expect(screen.getByLabelText('Draft')).toHaveValue('Bolts')
  })
})
