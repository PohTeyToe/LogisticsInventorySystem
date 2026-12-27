import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import client from '../../../api/client'
import { forgetCopy, sampleAdapter } from '../../../sample/adapter'
import Inventory from '../../../pages/Inventory'
import Warehouses from '../../../pages/Warehouses'
import StockMovements from '../../../pages/StockMovements'
import PurchaseOrders from '../../../pages/PurchaseOrders'
import NumberField from '../NumberField'

vi.setConfig({ testTimeout: 30_000 })
const writes: { url: string; body: Record<string, unknown> }[] = []

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true } // Not in jsdom.
  localStorage.clear()
  forgetCopy()
  writes.length = 0
  client.defaults.adapter = (config) => {
    if (config.method !== 'get') writes.push({ url: config.url!, body: JSON.parse(config.data) })
    return sampleAdapter(config)
  }
})
const open = (page: React.ReactElement, at = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{page}</MemoryRouter></QueryClientProvider>,
)
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })
const dialog = async (opener: RegExp) => { fireEvent.click(await screen.findByRole('button', { name: opener })); return within(document.querySelector('dialog')!) }

describe('a typed number is saved as it was typed, or not at all', () => {
  it.each([['1.5'], ['1,5'], ['-3'], ['1e3'], ['12 5'], ['0x10'], [''], ['2147483648']])('refuses "%s" as a count', (text) => {
    const Field = () => { const [value, set] = useState(4); return <><NumberField label="Units" value={value} onChange={set} /><output>{String(value)}</output></> }
    render(<Field />)
    type(screen.getByLabelText('Units'), text)
    expect(screen.getByLabelText('Units')).toHaveValue(text) // What was typed stays there to be corrected.
    expect(screen.getByLabelText('Units')).toBeInvalid()
    expect(screen.getByRole('alert')).toHaveTextContent(text === '2147483648' ? 'Enter 2,147,483,647 or less.' : 'Enter a whole number, 0 or more.')
    if (text !== '2147483648') expect(document.querySelector('output')).toHaveTextContent('NaN')
  })

  it('a count in the list: 1.5 does not become 15', async () => {
    open(<Inventory />, '/?search=LBL-SHP-024')
    fireEvent.click(await screen.findByRole('button', { name: /^Change quantity of Shipping Label Roll/ }))
    const field = screen.getByRole('textbox', { name: /^Quantity of Shipping Label Roll/ })
    type(field, '1.5')
    expect(field).toHaveValue('1.5')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number, 0 or more.')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.submit(field.closest('form')!)
    type(field, '15')
    fireEvent.submit(field.closest('form')!)
    fireEvent.submit(field.closest('form')!) // Twice, before the page says that it is saving.
    await waitFor(() => expect(screen.queryByRole('textbox', { name: /^Quantity of/ })).not.toBeInTheDocument())
    expect(writes).toEqual([{ url: expect.any(String), body: { quantity: 15, expectedQuantity: 12 } }])
  })

  it('a new product', async () => {
    open(<Inventory />)
    await screen.findByText(/Shipping Label Roll/)
    const form = await dialog(/^Add Item$/)
    type(form.getByLabelText('SKU'), 'NEW-1')
    type(form.getByLabelText('Name'), 'New')
    for (const [label, wrong, right] of [['Quantity', '1.5', '7'], ['Unit Price', '1,50', '1.50'], ['Reorder Level', '', '3']]) {
      type(form.getByLabelText(label), wrong)
      fireEvent.click(form.getByRole('button', { name: 'Create' }))
      expect(form.getByText('Not saved. Check the numbers that are marked.')).toBeInTheDocument()
      type(form.getByLabelText(label), right)
    }
    expect(writes).toEqual([])
    fireEvent.click(form.getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0].body).toMatchObject({ quantity: 7, unitPrice: 1.5, reorderLevel: 3 })
  })

  it('a warehouse, a movement and an order', async () => {
    const first = open(<Warehouses />)
    const warehouse = await dialog(/Add Warehouse/)
    type(warehouse.getByLabelText('Name'), 'New')
    type(warehouse.getByLabelText('Capacity'), '99.5')
    fireEvent.click(warehouse.getByRole('button', { name: 'Create' }))
    expect(warehouse.getByText('Not saved. Check the capacity.')).toBeInTheDocument()
    first.unmount()

    const second = open(<StockMovements />)
    const movement = await dialog(/Record Movement/)
    const item = await movement.findByRole<HTMLOptionElement>('option', { name: /LBL-SHP-024/ })
    type(movement.getByLabelText('Inventory Item'), item.value)
    type(movement.getByLabelText('Quantity'), '2.5')
    fireEvent.click(movement.getAllByRole('button', { name: 'Record Movement' }).at(-1)!)
    expect(movement.getByText('Not recorded. Enter a whole number, 1 or more.')).toBeInTheDocument()
    second.unmount()

    open(<PurchaseOrders />)
    const order = await dialog(/Create PO/)
    type(order.getByLabelText('Supplier'), (await order.findByRole<HTMLOptionElement>('option', { name: 'PackRight Solutions' })).value)
    type(order.getByLabelText('Item'), order.getByRole<HTMLOptionElement>('option', { name: /LBL-SHP-024/ }).value)
    type(order.getByLabelText('Quantity'), '8.5')
    fireEvent.click(order.getByRole('button', { name: 'Create Order' }))
    expect(order.getByText('Every line needs a whole number of units and a price above zero.')).toBeInTheDocument()
    expect(writes).toEqual([])
  })
})
