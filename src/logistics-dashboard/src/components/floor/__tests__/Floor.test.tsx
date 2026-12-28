import { beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import type { InventoryItem } from '../../../types'
import { COPY, choose, inStock, label, onFloor, part, pause, press, show, stack, stored } from './onTheFloor'

describe('Keep every stack out of the yellow', () => {
  it('goes from taking units to the refilled stack, and counts the same everywhere', async () => {
    show()
    expect(await screen.findByText('4 stacks of 32')).toBeInTheDocument()

    await choose()
    await press(/^Take 4 to the yellow/)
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

  it('places one order for two taps, also while the list of orders is slow', async () => {
    show()
    await choose()
    await press(/^Take 4 to the yellow/)
    const order = await screen.findByRole('button', { name: 'Order 8' })
    await waitFor(() => expect(label().getByRole('combobox')).toHaveDisplayValue('PackRight Solutions'))
    const orders = () => stored(true).orders.length as number
    const before = orders()
    client.defaults.adapter = async (config) => {
      if (config.method === 'get') await pause(2_000)
      return sampleAdapter(config)
    }
    order.click()
    order.click() // Before the page is drawn again.
    await waitFor(() => expect(orders()).toBe(before + 1))
    // The next step is there without waiting for the list, and has the focus of the button before it.
    order.click()
    expect(await screen.findByRole('button', { name: 'Approve the order' })).toBeInTheDocument()
    await pause(300)
    expect(orders()).toBe(before + 1)
  })

  it('keeps the focus on the next step, from taking units to the delivery', async () => {
    show()
    const go = async (name: RegExp) => { const button = await screen.findByRole('button', { name }); button.focus(); fireEvent.click(button) }
    await choose()
    await go(/^Take 4 to the yellow/)
    expect(document.activeElement).toHaveTextContent('Order 8')
    await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-disabled', 'false'))
    fireEvent.click(document.activeElement!)
    for (const next of ['Approve the order', 'Mark as shipped', 'Receive the delivery']) {
      await waitFor(() => expect(document.activeElement).toHaveTextContent(next))
      fireEvent.click(document.activeElement!)
    }
    expect(await screen.findByText('+8 delivered', { selector: 'p b' })).toBeInTheDocument()
    await waitFor(() => expect(document.activeElement).toHaveTextContent('+8 delivered'))
  })

  it('reads again once after many presses, because the API counts every request', async () => {
    const reads: string[] = []
    client.defaults.adapter = (config) => { if (config.method === 'get') reads.push(config.url!); return sampleAdapter(config) }
    show()
    await screen.findByText('4 stacks of 32')
    await choose()
    await waitFor(() => expect(part('Take 1')).toBeInTheDocument())
    reads.length = 0
    for (let i = 0; i < 8; i++) fireEvent.click(part('Take 1'))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(COPY)!).items.find((i: InventoryItem) => i.sku === 'LBL-SHP-024').quantity).toBe(4))
    await waitFor(() => expect(reads).toContain('/api/inventory'))
    await pause(1_000)
    expect(reads.filter((url) => url === '/api/inventory')).toHaveLength(1)
  })

  it('puts the units back when the server refuses to take them', async () => {
    show()
    await screen.findByText('4 stacks of 32')
    // Someone else took most of them.
    const copy = JSON.parse(localStorage.getItem(COPY)!)
    copy.items.find((i: InventoryItem) => i.sku === 'LBL-SHP-024').quantity = 1
    localStorage.setItem(COPY, JSON.stringify(copy))
    await choose()
    await press(/^Take 4 to the yellow/)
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
      copy.items.push({ ...sample, id: 5000 + i, sku: `MAD-UP-${i}`, name: `Made up ${i}`, quantity: 60 + i, reorderLevel: 10, warehouseId: copy.warehouses.find((w: { name: string }) => w.name === (i % 2 ? 'Hazmat Bay' : 'Cold Storage Unit')).id })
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
