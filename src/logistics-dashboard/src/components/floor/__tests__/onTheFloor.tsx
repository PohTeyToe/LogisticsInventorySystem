import { afterEach, beforeEach, expect, vi } from 'vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { AxiosError } from 'axios'
import client from '../../../api/client'
import { forgetCopy, sampleAdapter } from '../../../sample/adapter'
import type { InventoryItem } from '../../../types'
import Floor from '../Floor'
import { SLOP } from '../stack'

// The whole way through takes a while on a busy machine.
vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 6_000 })

export const COPY = 'logistics-sample-copy'

export let queries: QueryClient
export const show = (again = false) => {
  if (!again) queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queries}><MemoryRouter><Floor /></MemoryRouter></QueryClientProvider>)
}
export const pause = (ms: number) => new Promise((next) => setTimeout(next, ms))
/** What the server has: the label roll that the floor starts at, or everything. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const stored = (all = false): any => { const copy = JSON.parse(localStorage.getItem(COPY)!); return all ? copy : copy.items.find((i: InventoryItem) => i.sku === 'LBL-SHP-024') }
/** What was moved in this test. */
export const movements = (sku: string) => {
  const { items, movements: all } = stored(true) as { items: InventoryItem[]; movements: { id: number; itemId: number; type: string; quantity: number }[] }
  return all.filter((m) => m.id >= 1000 && m.itemId === items.find((i) => i.sku === sku)!.id)
}
export const taken = () => movements('LBL-SHP-024')
export const ordered = () => stored(true).orders as { id: number; status: string; supplierId: number; items: { itemId: number; quantity: number }[] }[]
/** How many there are to begin with. */
export const ORDERS = 6

/** Shows the floor, chooses the label roll, and pulls it by its handle as a pointer does. One reorder level is as high as the yellow. */
export async function labels(pointerType = 'mouse', adapter = client.defaults.adapter) {
  client.defaults.adapter = adapter
  show()
  await choose()
  const handle = () => part('Units of Shipping Label Roll 4x6')
  const line = parseFloat(document.querySelector<HTMLElement>('[class*="ground"]')!.style.top) - parseFloat(document.querySelector<HTMLElement>('[class*="zone"]')!.style.top)
  /** A hand on a stack: the grip, or anywhere on the goods. */
  const hand = (element: () => HTMLElement, reorderLevel: number, pointerId = 1) => {
    const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', x: number, y: number) => fireEvent[type](element(), { button: 0, buttons: 1, clientX: 100 + x, clientY: 500 + y, pointerType, pointerId })
    const upTo = (units: number) => units && Math.sign(-units) * (SLOP + (Math.abs(units) * line) / reorderLevel) // The first pixels do nothing.
    return {
      start: () => at('pointerDown', 0, 0),
      by: (units: number) => at('pointerMove', 0, upTo(units)),
      to: (pixels: number) => at('pointerMove', 0, pixels),
      end: () => at('pointerUp', 0, 0),
      /** The page hears of it only when the pointer comes back without a button. */
      endUnseen: () => fireEvent.pointerMove(element(), { button: 0, buttons: 0, clientX: 100, clientY: 540, pointerType, pointerId }),
      click: () => fireEvent.click(element()),
    }
  }
  return {
    item: stored() as InventoryItem,
    handle: handle(),
    pull: hand(handle, 8),
    of: (name: string, reorderLevel: number, pointerId?: number) => hand(() => part(name), reorderLevel, pointerId),
  }
}
/** Holds back or refuses what is written, as a slow or a broken server does. */
export function server(answer: (post: number) => Promise<'saved' | 'refused' | 'lost'>) {
  const posts: Record<string, unknown>[] = []
  client.defaults.adapter = async (config) => {
    if (config.method === 'get') return sampleAdapter(config)
    posts.push(JSON.parse(config.data))
    const how = await answer(posts.length)
    if (how === 'refused') throw new AxiosError('Refused', undefined, config, {}, { status: 503, data: '', statusText: '', headers: {}, config })
    const reply = await sampleAdapter(config)
    if (how === 'lost') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
    return reply
  }
  return posts
}
/** The card comes with the stack that somebody chooses. */
export const choose = async (name = 'Shipping Label Roll') => {
  await waitFor(() => expect(part(name)).toBeInTheDocument())
  fireEvent.click(part(name))
}
/** As soon as it can be pressed. A new button waits until its words have been there. */
export const press = async (name: RegExp) => {
  await waitFor(() => expect(screen.getByRole('button', { name })).not.toHaveAttribute('aria-disabled', 'true'))
  fireEvent.click(screen.getByRole('button', { name }))
}
export const label = () => within(screen.getByRole('region', { name: 'Chosen product' }))
export const inStock = () => document.querySelector('[data-units]')?.textContent
// By attribute: looking for a role among hundreds of drawn pieces takes seconds here.
export const part = (name: string) => document.querySelector<HTMLElement>(`section [aria-label^="${name}"]`)!
export const stack = (name: string) => part(name).closest<HTMLElement>('[data-stack]')!
/** The dashed outline of what is ordered. */
export const outlined = (name: string) => stack(name).querySelector('[class*="ordered"]')
export const crane = () => document.querySelector('[data-crane]')
export const onFloor = (name: string) => document.querySelector(`[data-count="${stack(name).dataset.stack}"]`)!.textContent

beforeEach(() => {
  HTMLElement.prototype.setPointerCapture ??= () => {} // Not in jsdom.
  localStorage.clear()
  sessionStorage.clear()
  sessionStorage.setItem('logistics-floor-played', 'yes') // The run through the last days has tests of its own.
  forgetCopy()
  client.defaults.adapter = sampleAdapter
})
afterEach(cleanup)
