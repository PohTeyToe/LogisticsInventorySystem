import { beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import client from '../../api/client'
import { forgetCopy, sampleAdapter } from '../../sample/adapter'
import LowTickets from '../../components/dashboard/LowTickets'
import Inventory from '../Inventory'
import PurchaseOrders from '../PurchaseOrders'
import Suppliers from '../Suppliers'
import Warehouses from '../Warehouses'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 6_000 })

const writes: { url: string; body: Record<string, unknown> }[] = []
const Address = () => <output>{useLocation().search}</output>
const open = (page: React.ReactElement, at = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}><Routes><Route path="*" element={<>{page}<Address /></>} /></Routes></MemoryRouter>
  </QueryClientProvider>,
)
const drawer = () => within(screen.getByRole('dialog'))
/** Someone else changes the stock, past this page. */
const elsewhere = (body: object) => sampleAdapter({ method: 'post', url: '/api/stockmovement', data: JSON.stringify(body) } as never)

beforeEach(() => {
  localStorage.clear()
  forgetCopy()
  writes.length = 0
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true } // Not in jsdom.
  client.defaults.adapter = (config) => {
    if (config.method !== 'get') writes.push({ url: config.url!, body: JSON.parse(config.data) })
    return sampleAdapter(config)
  }
})

describe('a count that is typed into the list', () => {
  it('is refused when the stock has moved meanwhile, and saved after a second look', async () => {
    open(<Inventory />, '/?search=LBL-SHP-024')
    const opener = await screen.findByRole('button', { name: /^Change quantity of Shipping Label Roll 4x6, now 12/ })
    const { data } = await client.get('/api/inventory', { params: { search: 'LBL-SHP-024' } })
    fireEvent.click(opener)
    const field = screen.getByRole('textbox', { name: /^Quantity of/ })
    await elsewhere({ inventoryItemId: data.items[0].id, type: 'OUT', quantity: 5 })
    fireEvent.change(field, { target: { value: '15' } })
    fireEvent.submit(field.closest('form')!)

    expect(await screen.findByText('Not saved. The stock moved from 12 to 7 meanwhile. Check your count, then save again.')).toBeInTheDocument()
    const count = async () => (await client.get(`/api/inventory/${data.items[0].id}`)).data.quantity
    expect(await count()).toBe(7)
    expect(field).toHaveValue('15')
    fireEvent.submit(field.closest('form')!)
    await waitFor(async () => expect(await count()).toBe(15))
    expect(writes.map(({ body }) => body)).toEqual([{ quantity: 15, expectedQuantity: 12 }, { quantity: 15, expectedQuantity: 7 }])
  })
})

describe('a warehouse', () => {
  it('says how full it is, and gives the numbers when there is more than fits', async () => {
    const [first] = (await client.get('/api/warehouse')).data
    await client.put(`/api/warehouse/${first.id}`, { name: first.name, address: first.address, capacity: 100 })
    const items = (await client.get('/api/inventory', { params: { pageSize: 100 } })).data.items as { warehouseName: string; quantity: number }[]
    const units = items.filter((i) => i.warehouseName === first.name).reduce((sum, i) => sum + i.quantity, 0)
    open(<Warehouses />)
    const row = (name: string) => screen.getByRole('radio', { name }).closest('tr')!
    await waitFor(() => expect(row('Overflow Storage B')).toHaveTextContent('73% full'))
    expect(row('Cold Storage Unit')).toHaveTextContent(/[^\d]4% full/)
    expect(row('Hazmat Bay')).toHaveTextContent('61% full')
    expect(row('Main Distribution Center')).toHaveTextContent('Over capacity')
    await waitFor(() => expect(row('Main Distribution Center')).toHaveTextContent(`${units.toLocaleString()} units, room for 100`))
    expect(document.body).not.toHaveTextContent(`${units}%`)
  })

  it('sends a stack on once, and then has the focus on the way back', async () => {
    open(<Warehouses />)
    const form = await screen.findByRole('form', { name: 'Move the chosen product' })
    const button = within(form).getByRole('button', { name: 'Move' })
    button.focus()
    fireEvent.submit(form)
    fireEvent.submit(form)
    await waitFor(() => expect(document.activeElement).toHaveTextContent('Move it back'))
    expect(writes.filter(({ url }) => url.endsWith('transfer'))).toHaveLength(1)
    fireEvent.click(document.activeElement!)
    await waitFor(() => expect(screen.getByText(/moved to Main Distribution Center/)).toBeInTheDocument())
    expect(document.activeElement).toHaveTextContent('Move it back')
  })
})

describe('what to order', () => {
  it('is as many on the list of the dashboard as on the slip of the product', async () => {
    const alerts = (await client.get('/api/report/low-stock')).data
    const list = open(<LowTickets alerts={alerts} />)
    const gasket = screen.getByText('Neoprene Gasket Sheet').closest('li')!
    fireEvent.click(within(gasket).getByRole('button', { name: /Create PO/ }))
    expect(document.querySelector('output')).toHaveTextContent('quantity=18')
    list.unmount()

    open(<Inventory />)
    fireEvent.click(await screen.findByText('Neoprene Gasket Sheet'))
    expect(await drawer().findByRole('button', { name: 'Order 18' })).toBeInTheDocument()
  })
})

describe('the drawers', () => {
  it('of a product: its name once, what is on order, and the whole way to the delivery', async () => {
    open(<Inventory />)
    fireEvent.click(await screen.findByText('Neoprene Gasket Sheet'))
    expect(drawer().getAllByText('Neoprene Gasket Sheet')).toHaveLength(1)
    expect(await drawer().findByText('Nothing is on order. It is time to reorder.')).toBeInTheDocument()
    const order = await drawer().findByRole('button', { name: 'Order 18' })
    await waitFor(() => expect(order).toHaveAttribute('aria-disabled', 'false'))
    fireEvent.click(order)
    for (const step of ['Approve the order', 'Mark as shipped', 'Receive the delivery']) fireEvent.click(await drawer().findByRole('button', { name: step }))
    expect(await drawer().findByText('+18 delivered')).toBeInTheDocument()
    await waitFor(() => expect(drawer().getByText('Current Qty').nextElementSibling).toHaveTextContent(/^20$/))
  })

  it('of a product with enough: Reorder writes the slip', async () => {
    open(<Inventory />, '/?search=SAF-EXT-043')
    fireEvent.click(await screen.findByText(/Fire Extinguisher/))
    fireEvent.click(await drawer().findByRole('button', { name: 'Reorder' }))
    expect(drawer().getByRole('form', { name: /^Order for Fire Extinguisher/ })).toBeInTheDocument()
  })

  it('of an order: its number once, and its next step', async () => {
    open(<PurchaseOrders />)
    const row = (await screen.findAllByRole('button', { name: 'Approve' }))[0].closest<HTMLElement>('[role="row"]')!
    const link = within(row).getByRole('link')
    const number = link.textContent!
    fireEvent.click(link)
    const next = await drawer().findByRole('button', { name: 'Approve' })
    expect(drawer().getAllByText(number)).toHaveLength(1)
    next.focus()
    fireEvent.click(next)
    fireEvent.click(next)
    expect(await drawer().findByRole('button', { name: 'Ship' })).toBeInTheDocument()
    expect(drawer().getByText('Status').nextElementSibling).toHaveTextContent('Approved')
    expect(writes).toHaveLength(1)
    // The slip has gone on to the next stop, and the focus goes there when the drawer closes.
    await waitFor(() => expect(drawer().getByRole('button', { name: 'Ship' })).toHaveAttribute('aria-busy', 'false'))
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(document.activeElement!.closest('[data-order]')).toHaveTextContent(number))
  })
})

describe('the focus', () => {
  it('goes along with an order that is moved on', async () => {
    open(<PurchaseOrders />)
    const button = (await screen.findAllByRole('button', { name: 'Approve' }))[0]
    const id = button.closest<HTMLElement>('[data-order]')!.dataset.order
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName('Ship'))
    expect(document.activeElement!.closest<HTMLElement>('[data-order]')!.dataset.order).toBe(id)
  })

  it('goes back to the button that opened a form when the form has saved', async () => {
    open(<Inventory />)
    await screen.findByText('Neoprene Gasket Sheet')
    const opener = screen.getByRole('button', { name: 'Add Item' })
    opener.focus()
    fireEvent.click(opener)
    const form = within(document.querySelector('dialog')!)
    fireEvent.change(form.getByLabelText('SKU'), { target: { value: 'NEW-1' } })
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'New' } })
    const save = form.getByRole('button', { name: 'Create' })
    save.focus()
    fireEvent.click(save)
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add Item' })))
  })
})

it('saves a supplier without an e-mail address or a phone number, which the API refuses when they are empty', async () => {
  open(<Suppliers />)
  fireEvent.click(await screen.findByRole('button', { name: /Add Supplier/ }))
  const form = within(document.querySelector('dialog')!)
  fireEvent.change(form.getByLabelText('Name'), { target: { value: 'By word of mouth' } })
  fireEvent.click(form.getByRole('button', { name: 'Create' }))
  expect(await screen.findByText('Supplier created successfully')).toBeInTheDocument()
})
