import { beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import { COPY, choose, inStock, label, labels, onFloor, ordered, part, pause, press, queries, show, stack, stored } from './onTheFloor'

describe('The stock on the floor', () => {
  it('begins with the grip on the scarcest stack, which stands first', async () => {
    show()
    expect(await screen.findByText('4 stacks of 32')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByRole('slider')).toHaveLength(1))
    expect(screen.getByRole('slider')).toHaveAccessibleName('Units of Neoprene Gasket Sheet')
    expect(document.querySelector('[data-units]')).not.toBeInTheDocument() // Nobody has chosen anything.
    const x = (name: string) => parseFloat(/translateX\((.+)px\)/.exec(stack(name).style.transform)![1])
    const row = ['Neoprene Gasket', 'Solid State Relay', 'N95', 'Copper Wire', 'Shipping Label', 'M8 Hex Nut'].map(x)
    expect(row).toEqual([...row].sort((a, b) => a - b))
  })

  it('goes from the low stack to the refilled one: order, receive, out of the yellow', async () => {
    show()
    await choose('Neoprene Gasket Sheet')
    expect(screen.getByText('8 below the reorder level.')).toBeInTheDocument()
    await press(/^Order 18 to refill$/) // Enough for twice the reorder level.
    expect(await screen.findByText(/Two have an order on the way/)).toBeInTheDocument()
    await waitFor(() => expect(label().getAllByRole('button').filter((button) => !button.matches('[data-undo]')).map((button) => button.textContent)).toEqual(['Receive the delivery']))
    await press(/^Receive the delivery$/)
    await screen.findByText('3 stacks of 32')
    await waitFor(() => expect(inStock()).toBe('20'))
    expect(onFloor('Neoprene Gasket')).toBe('20')
    expect(ordered().at(-1)!.status).toBe('Delivered')
  })

  it('places one order for two taps, also while the list of orders is slow', async () => {
    show()
    await choose('Neoprene Gasket Sheet')
    const order = await screen.findByRole('button', { name: 'Order 18 to refill' })
    const before = ordered().length
    client.defaults.adapter = async (config) => {
      if (config.method === 'get') await pause(2_000)
      return sampleAdapter(config)
    }
    order.click()
    order.click() // Before the page is drawn again.
    await waitFor(() => expect(ordered()).toHaveLength(before + 1))
    // The next step is there without waiting for the list.
    expect(await screen.findByRole('button', { name: 'Receive the delivery' })).toBeInTheDocument()
    await pause(300)
    expect(ordered()).toHaveLength(before + 1)
  })

  it('keeps the focus on the next step, up to the delivery', async () => {
    show()
    await choose('Neoprene Gasket Sheet')
    ;(await screen.findByRole('button', { name: 'Order 18 to refill' })).focus()
    fireEvent.click(document.activeElement!)
    await waitFor(() => expect(document.activeElement).toHaveTextContent('Receive the delivery'))
    await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-disabled', 'false'))
    fireEvent.click(document.activeElement!)
    expect(await screen.findByText('18 delivered.')).toBeInTheDocument()
    expect(document.activeElement).toHaveTextContent('Neoprene Gasket Sheet') // Where another Enter does nothing.
  })

  it('reads again once after many changes, because the API counts every request', async () => {
    const reads: string[] = []
    client.defaults.adapter = (config) => { if (config.method === 'get') reads.push(config.url!); return sampleAdapter(config) }
    const { pull } = await labels()
    reads.length = 0
    for (let i = 0; i < 8; i++) {
      pull.start()
      pull.by(-1)
      pull.end()
      await waitFor(() => expect(part('Units of Shipping')).toHaveAttribute('aria-disabled', 'false'))
    }
    expect(stored().quantity).toBe(4)
    await waitFor(() => expect(reads).toContain('/api/inventory'))
    await pause(1_000)
    expect(reads.filter((url) => url === '/api/inventory')).toHaveLength(1)
  })

  it('says why a stack could not be loaded, and tries again', async () => {
    client.defaults.adapter = async (config) => { if (/inventory/.test(config.url!)) throw new Error('Down'); return sampleAdapter(config) }
    show()
    expect(await screen.findByText(/The stock could not be loaded/)).toBeInTheDocument()
    client.defaults.adapter = sampleAdapter
    await press(/^Try again$/)
    expect(await screen.findByText('4 stacks of 32')).toBeInTheDocument()
  })
})

it('says that the counts may be old when they cannot be read again, and stops saying so', async () => {
  show()
  await screen.findByText('4 stacks of 32')
  expect(screen.queryByText(/out of date/)).not.toBeInTheDocument()
  client.defaults.adapter = async () => { throw new Error('Down') }
  await act(() => queries.invalidateQueries())
  expect(await screen.findByText('These counts may be out of date.')).toBeInTheDocument()
  expect(screen.getByText('4 stacks of 32')).toBeInTheDocument()
  client.defaults.adapter = sampleAdapter
  await act(() => queries.invalidateQueries())
  await waitFor(() => expect(screen.queryByText(/out of date/)).not.toBeInTheDocument())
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
