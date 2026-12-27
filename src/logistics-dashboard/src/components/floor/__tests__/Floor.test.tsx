import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

const COPY = 'logistics-sample-copy'

const show = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><Floor /></MemoryRouter>
  </QueryClientProvider>,
)
const press = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const label = () => within(screen.getByRole('region', { name: 'Chosen product' }))
const inStock = () => label().getByText('In stock').nextElementSibling!.textContent
// By attribute: looking for a role among hundreds of drawn pieces takes seconds here.
const part = (name: string) => document.querySelector<HTMLElement>(`section [aria-label^="${name}"]`)!
const stack = (name: string) => part(name).closest<HTMLElement>('[data-stack]')!
const onFloor = (name: string) => stack(name).querySelector('[class*="count"]')!.textContent

beforeEach(() => {
  localStorage.clear()
  forgetCopy()
  landed.clear()
  client.defaults.adapter = sampleAdapter
})
afterEach(cleanup)

describe('Keep every stack out of the yellow', () => {
  it('goes from taking units to the refilled stack, and counts the same everywhere', async () => {
    show()
    expect(await screen.findByText('4 stacks of 32')).toBeInTheDocument()

    await press(/^Take 4 down to the yellow/)
    expect(await screen.findByText('5 stacks of 32')).toBeInTheDocument()
    expect(part('Shipping Label Roll')).toHaveAccessibleName('Shipping Label Roll 4x6: 8 in stock, reorder at 8, needs reordering')

    // The slip is filled in: who delivers such goods, and enough for twice the reorder level.
    const slip = await screen.findByRole('form', { name: 'Order for Shipping Label Roll 4x6' })
    await waitFor(() => expect(within(slip).getByRole('combobox')).toHaveDisplayValue('PackRight Solutions'))
    expect(slip).toHaveTextContent('$119.92')
    expect(label().getByText('Value').nextElementSibling).toHaveTextContent('$119.92')
    await press(/^Order 8/)

    expect(await screen.findByText(/Two have an order on the way/)).toBeInTheDocument()
    expect(stack('Shipping Label Roll').querySelector('[class*="incoming"]')).toBeInTheDocument()
    await press(/^Approve the order/)
    await press(/^Mark as shipped/)
    await press(/^Receive the delivery/)

    await screen.findByText('4 stacks of 32')
    // While the pieces land one by one.
    for (let i = 0; i < 8; i++) {
      expect(inStock()).toBe(onFloor('Shipping Label Roll'))
      await new Promise((next) => setTimeout(next, 120))
    }
    await waitFor(() => expect(inStock()).toBe('16'))
    expect(onFloor('Shipping Label Roll')).toBe('16')
    expect(stack('Shipping Label Roll').querySelector('[class*="incoming"]')).not.toBeInTheDocument()
  })

  it('can be pulled with the keys, and saves what was taken', async () => {
    show()
    await waitFor(() => expect(part('Units of Shipping Label Roll 4x6')).toBeInTheDocument())
    const handle = part('Units of Shipping Label Roll 4x6')
    for (let i = 0; i < 5; i++) fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(handle).toHaveAttribute('role', 'slider')
    expect(handle).toHaveAttribute('aria-valuenow', '7')
    await waitFor(() => {
      // One movement for all presses in a row, unless this machine is slower than the pause after them.
      const { movements } = JSON.parse(localStorage.getItem(COPY)!) as { movements: { id: number; itemSKU: string; type: string; quantity: number }[] }
      const taken = movements.filter((m) => m.id >= 1000)
      expect(taken.every((m) => m.itemSKU === 'LBL-SHP-024' && m.type === 'OUT')).toBe(true)
      expect(taken.reduce((sum, m) => sum + m.quantity, 0)).toBe(5)
    })
  })

  it('reads again once after many presses, because the API counts every request', async () => {
    const reads: string[] = []
    client.defaults.adapter = (config) => { if (config.method === 'get') reads.push(config.url!); return sampleAdapter(config) }
    show()
    await screen.findByText('4 stacks of 32')
    await waitFor(() => expect(part('Take 1')).toBeInTheDocument())
    reads.length = 0
    for (let i = 0; i < 8; i++) fireEvent.click(part('Take 1'))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(COPY)!).items.find((i: InventoryItem) => i.sku === 'LBL-SHP-024').quantity).toBe(4))
    await new Promise((next) => setTimeout(next, 1500))
    expect(reads.filter((url) => url === '/api/inventory')).toHaveLength(1)
  })

  it('puts the units back when the server refuses to take them', async () => {
    show()
    await screen.findByText('4 stacks of 32')
    // Someone else took most of them.
    const copy = JSON.parse(localStorage.getItem(COPY)!)
    copy.items.find((i: InventoryItem) => i.sku === 'LBL-SHP-024').quantity = 1
    localStorage.setItem(COPY, JSON.stringify(copy))
    await press(/^Take 4 down to the yellow/)
    expect(await screen.findByRole('alert')).toHaveTextContent('Insufficient stock. Available: 1, Requested: 4')
    await waitFor(() => expect(inStock()).toBe('1'))
  })
})

describe('A floor with 300 products', () => {
  beforeEach(async () => {
    show()
    await screen.findByText('4 stacks of 32')
    cleanup()
    const copy = JSON.parse(localStorage.getItem(COPY)!)
    const [sample] = copy.items
    for (let i = 0; copy.items.length < 300; i++) {
      copy.items.push({ ...sample, id: 5000 + i, sku: `MAD-UP-${i}`, name: `Made up ${i}`, quantity: 60 + i, reorderLevel: 10, warehouseName: i % 2 ? 'Hazmat Bay' : 'Cold Storage Unit' })
    }
    localStorage.setItem(COPY, JSON.stringify(copy))
  })

  it('draws the ones that matter and keeps the rest in one block that opens', async () => {
    show()
    expect(await screen.findByText('4 stacks of 300')).toBeInTheDocument()
    const drawn = document.querySelectorAll('[data-stack]').length
    expect(drawn).toBeLessThan(45)
    expect(part('Neoprene Gasket Sheet')).toBeInTheDocument()

    await press(new RegExp(`^${300 - drawn} more`))
    const list = within(screen.getByRole('dialog', { name: /more products, well above the yellow/ }))
    fireEvent.change(list.getByRole('textbox'), { target: { value: 'MAD-UP-200' } })
    fireEvent.click(list.getByRole('button', { name: /Made up 200/ }))
    expect(part('Made up 200: 260 in stock')).toHaveAttribute('aria-pressed', 'true')
  })

  it('narrows to a warehouse and to a name', async () => {
    show()
    await screen.findByText('4 stacks of 300')
    fireEvent.change(screen.getByRole('combobox', { name: 'Warehouse on the floor' }), { target: { value: 'Overflow Storage B' } })
    expect(document.querySelectorAll('[data-stack]')).toHaveLength(10)
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a product on the floor' }), { target: { value: 'nothing like it' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show all products' }))
    expect(document.querySelectorAll('[data-stack]').length).toBeGreaterThan(20)
  })
})
