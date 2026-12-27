import { afterEach, beforeEach, expect, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import client from '../../../api/client'
import { forgetCopy, sampleAdapter } from '../../../sample/adapter'
import type { InventoryItem } from '../../../types'
import Floor from '../Floor'
import { landed } from '../stack'

// The whole way through takes a while on a busy machine.
vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 6_000 })

export const COPY = 'logistics-sample-copy'

export let queries: QueryClient
export const show = () => {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queries}><MemoryRouter><Floor /></MemoryRouter></QueryClientProvider>)
}
export const pause = (ms: number) => new Promise((next) => setTimeout(next, ms))
/** What the server has: the label roll that the floor starts at, or everything. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const stored = (all = false): any => { const copy = JSON.parse(localStorage.getItem(COPY)!); return all ? copy : copy.items.find((i: InventoryItem) => i.sku === 'LBL-SHP-024') }
export const taken = () => (stored(true).movements as { id: number; itemId: number; type: string; quantity: number }[]).filter((m) => m.id >= 1000 && m.itemId === stored().id)

/** Shows the floor, and pulls the label roll by its handle as a pointer does. One reorder level is as high as the yellow. */
export async function labels(pointerType = 'mouse') {
  show()
  await waitFor(() => expect(part('Units of Shipping Label Roll 4x6')).toBeInTheDocument())
  const handle = () => part('Units of Shipping Label Roll 4x6')
  const line = parseFloat(document.querySelector<HTMLElement>('[class*="ground"]')!.style.top) - parseFloat(document.querySelector<HTMLElement>('[class*="zone"]')!.style.top)
  const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number) => fireEvent[type](handle(), { button: 0, clientX: 100 + x, clientY: 500 + y, pointerType, pointerId: 1 })
  return {
    item: stored() as InventoryItem,
    handle: handle(),
    pull: {
      start: () => at('pointerDown', 0, 0),
      by: (units: number) => at('pointerMove', 0, (-units * line) / 8),
      aside: (pixels: number) => at('pointerMove', pixels, 10),
      end: () => at('pointerUp', 0, 0),
    },
  }
}
export const press = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
export const label = () => within(screen.getByRole('region', { name: 'Chosen product' }))
export const inStock = () => label().getByText('In stock').nextElementSibling!.textContent
// By attribute: looking for a role among hundreds of drawn pieces takes seconds here.
export const part = (name: string) => document.querySelector<HTMLElement>(`section [aria-label^="${name}"]`)!
export const stack = (name: string) => part(name).closest<HTMLElement>('[data-stack]')!
export const onFloor = (name: string) => stack(name).querySelector('[class*="count"]')!.textContent

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture ??= () => {} // Not in jsdom.
  localStorage.clear()
  forgetCopy()
  landed.clear()
  client.defaults.adapter = sampleAdapter
})
afterEach(cleanup)
