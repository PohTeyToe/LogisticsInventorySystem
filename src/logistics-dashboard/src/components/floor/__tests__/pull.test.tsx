import { describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import type { Supplier } from '../../../types'
import { ORDERS, choose, crane, inStock, label, labels, movements, onFloor, ordered, outlined, part, pause, press, queries, server, show, stored, taken } from './onTheFloor'

const ROLL = 'Shipping Label Roll 4x6'
/** What the card says has just happened, without the word on the button. */
const line = () => document.querySelector('[aria-label="Chosen product"] p[aria-live]')?.firstChild?.textContent

describe('Pulling a stack', () => {
  describe('with the keys', () => {
    it('saves nothing until Enter, and then everything as one movement', async () => {
      const { handle } = await labels()
      for (let i = 0; i < 5; i++) fireEvent.keyDown(handle, { key: 'ArrowDown' })
      expect(handle).toHaveAttribute('aria-valuenow', '7')
      expect(handle).toHaveAttribute('aria-valuetext', 'Take 5, 7 left. Enter saves.')
      await act(() => pause(1_100))
      expect(taken()).toEqual([])
      expect(handle).toHaveAttribute('aria-valuenow', '7')
      fireEvent.keyDown(handle, { key: 'Enter' })
      await waitFor(() => expect(taken()).toMatchObject([{ type: 'OUT', quantity: 5 }]))
    })

    it('says the count when the stack itself has the focus, where a screen reader hears no slider', async () => {
      await labels()
      const kit = part('First Aid Kit')
      fireEvent.keyDown(kit, { key: 'ArrowDown' })
      fireEvent.keyDown(kit, { key: 'ArrowDown' })
      expect(await screen.findByText('Take 2, 5 left. Enter saves.')).toHaveAttribute('aria-live')
      fireEvent.keyDown(kit, { key: 'ArrowUp' })
      fireEvent.keyDown(kit, { key: 'ArrowUp' })
      fireEvent.keyDown(kit, { key: 'ArrowUp' })
      expect(await screen.findByText('7 in stock, order 1 more. Enter saves.')).toBeInTheDocument()
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(await screen.findByText('7 in stock.')).toHaveAttribute('aria-live')
      expect(screen.queryByText(/Enter saves/)).not.toBeInTheDocument()
      expect(ordered()).toHaveLength(ORDERS)
    })

    it.each([
      ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
      ['leaving the stack', (handle: HTMLElement) => fireEvent.blur(handle, { relatedTarget: document.body })],
      ['a step to the next stack', () => fireEvent.keyDown(part(ROLL), { key: 'ArrowRight' })],
    ])('drops it on %s', async (_, leave) => {
      const { handle } = await labels()
      fireEvent.keyDown(handle, { key: 'ArrowUp' })
      expect(handle).toHaveAttribute('aria-valuenow', '13')
      leave(handle)
      expect(onFloor(ROLL)).toBe('12')
      await act(() => pause(900))
      expect(taken()).toEqual([])
      expect(ordered()).toHaveLength(ORDERS)
    })
  })

  it('says what letting go would do, as soon as the direction is clear', async () => {
    const { pull } = await labels()
    pull.start()
    pull.to(5)
    expect(line()).toBe('Reorder at 8.')
    pull.by(-1)
    expect(line()).toBe('Let go to use them.')
    pull.by(2)
    expect(line()).toBe('Let go to order them.')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(line()).toBe('Reorder at 8.')
  })

  it('gives a pull up on Escape', async () => {
    const { handle, pull } = await labels()
    pull.start()
    pull.by(-5)
    expect(handle).toHaveAttribute('aria-valuenow', '7')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    pull.end()
    expect(handle).toHaveAttribute('aria-valuenow', '12')
    await pause(500)
    expect(taken()).toEqual([])
  })

  it('has done nothing when the hand comes back to where it began, also where a pixel is many units', async () => {
    const { of } = await labels()
    const washers = of('M8 Flat Washer', 1000)
    washers.start()
    washers.to(39)
    expect(Number(onFloor('M8 Flat Washer')!.replace(',', ''))).toBeLessThan(4_200)
    washers.to(-39)
    washers.to(4)
    washers.to(0)
    expect(onFloor('M8 Flat Washer')).toBe('4,500')
    washers.end()
    await act(() => pause(400))
    expect(movements('STL-WSH-012')).toEqual([])
    expect(ordered()).toHaveLength(ORDERS)
  })

  it('saves nothing when nobody saw where the stack was let go', async () => {
    const { pull } = await labels()
    pull.start()
    pull.by(-5)
    pull.endUnseen()
    await act(() => pause(400))
    expect(onFloor(ROLL)).toBe('12')
    expect(taken()).toEqual([])
  })

  it('leaves the goods alone under a finger, and pulls them by the grip', async () => {
    const { of, pull } = await labels('touch')
    for (const name of ['First Aid Kit', ROLL]) {
      const goods = of(name, 3)
      goods.start()
      goods.by(-3)
      goods.by(6)
      goods.end()
    }
    await act(() => pause(400))
    expect(movements('SAF-KIT-044')).toEqual([])
    expect(ordered()).toHaveLength(ORDERS)
    pull.start()
    pull.by(-3)
    pull.end()
    await waitFor(() => expect(taken()).toMatchObject([{ type: 'OUT', quantity: 3 }]))
  })

  it('answers the mouse on any stack, without choosing it before', async () => {
    const { of } = await labels()
    const kit = of('First Aid Kit', 3)
    kit.start()
    kit.by(-2)
    expect(onFloor('First Aid Kit')).toBe('5')
    kit.end()
    await waitFor(() => expect(movements('SAF-KIT-044')).toMatchObject([{ type: 'OUT', quantity: 2 }]))
    expect(label().getByRole('heading', { name: 'First Aid Kit 100-Person' })).toBeInTheDocument()
    expect(inStock()).toBe('5')
  })

  it('has one hand on the floor at a time', async () => {
    const { of, pull } = await labels('touch')
    const other = of('Units of Shipping', 8, 2)
    pull.start()
    pull.by(-2)
    other.start()
    other.by(-6)
    expect(onFloor(ROLL)).toBe('10')
    other.end()
    expect(taken()).toEqual([])
    pull.end()
    await waitFor(() => expect(taken()).toMatchObject([{ type: 'OUT', quantity: 2 }]))
    await act(() => pause(300))
    expect(taken()).toHaveLength(1)
  })

  it('takes no more than there is when somebody else empties the stack under the hand', async () => {
    const { item, handle, pull } = await labels()
    pull.start()
    pull.by(-12)
    expect(onFloor(ROLL)).toBe('0')
    await client.post('/api/stockmovement', { inventoryItemId: item.id, type: 'OUT', quantity: 12 })
    await act(() => queries.invalidateQueries())
    await act(() => pause(300))
    expect(onFloor(ROLL)).toBe('0')
    pull.end()
    await act(() => pause(700))
    expect(onFloor(ROLL)).toBe('0')
    expect(inStock()).toBe('0')
    expect(handle).toHaveAttribute('aria-valuenow', '0')
    expect(taken()).toHaveLength(1)
  })

  it('records the units that were pulled, also when the count changed under the pull', async () => {
    const { item, handle, pull } = await labels()
    pull.start()
    pull.by(-2)
    expect(handle).toHaveAttribute('aria-valuenow', '10')
    // One more arrives in another tab.
    await client.post('/api/stockmovement', { inventoryItemId: item.id, type: 'IN', quantity: 1 })
    await act(() => queries.invalidateQueries())
    await waitFor(() => expect(handle).toHaveAttribute('aria-valuenow', '11'))
    pull.end()
    await waitFor(() => expect(stored().quantity).toBe(11))
    expect(taken()).toMatchObject([{ type: 'IN', quantity: 1 }, { type: 'OUT', quantity: 2 }])
    expect(inStock()).toBe('11')
  })

  it('takes a drag back with one press, and needs no crane for that', async () => {
    const { pull } = await labels()
    pull.start()
    pull.by(-7)
    pull.end()
    await waitFor(() => expect(line()).toBe('Took 7.'))
    expect(stored().quantity).toBe(5)
    await press(/^Undo$/)
    await waitFor(() => expect(stored().quantity).toBe(12))
    await waitFor(() => expect(inStock()).toBe('12'))
    expect(onFloor(ROLL)).toBe('12')
    expect(crane()).toBeNull()
    expect(document.activeElement).toBe(part(`Units of ${ROLL}`))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument())
  })

  it('orders what is pulled up over the top, and cancels it with one press', async () => {
    const { pull } = await labels()
    expect(outlined(ROLL)).toBeNull()
    pull.start()
    pull.by(20)
    expect(taken()).toEqual([])
    pull.end()
    expect(outlined(ROLL)).toBeInTheDocument() // From the hand to the order without a gap.
    await waitFor(() => expect(line()).toBe('Ordered 20.'))
    await waitFor(() => expect(ordered()).toHaveLength(ORDERS + 1))
    const order = () => ordered().find((o) => o.items.some((line) => line.itemId === stored().id && line.quantity === 20))!
    expect(order().status).toBe('Pending')
    await waitFor(() => expect(part(ROLL)).toHaveAccessibleName(/12 in stock, reorder at 8, 20 on order$/))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(order().status).toBe('Cancelled'))
    await waitFor(() => expect(part(ROLL)).toHaveAccessibleName(/12 in stock, reorder at 8$/))
    expect(outlined(ROLL)).toBeNull()
    expect(stored().quantity).toBe(12)
  })

  it('leaves the outline on the stack, beside others, after a reload, and until the crane has set the goods down', async () => {
    const { pull } = await labels()
    pull.start()
    pull.by(19)
    pull.end()
    await waitFor(() => expect(line()).toBe('Ordered 19.'))
    await choose('First Aid Kit')
    expect(outlined(ROLL)).toBeInTheDocument()
    expect(document.querySelectorAll('[class*="ordered"]')).toHaveLength(1) // Not the orders of somebody else.
    cleanup()
    show() // With nothing in memory.
    await choose()
    await waitFor(() => expect(outlined(ROLL)).toBeInTheDocument())
    await press(/^Receive the delivery$/)
    await waitFor(() => expect(crane()).toBeInTheDocument())
    expect(outlined(ROLL)).toBeInTheDocument()
    expect(screen.getByText('19 coming down.')).toBeInTheDocument()
    expect(onFloor(ROLL)).toBe('12')
    await waitFor(() => expect(onFloor(ROLL)).toBe('31'))
    expect(inStock()).toBe('31')
    expect(outlined(ROLL)).toBeNull()
    expect(screen.getByText('19 delivered.')).toBeInTheDocument()
    await waitFor(() => expect(crane()).toBeNull())
  })

  describe('receiving the delivery', () => {
    /** Orders ten, and lets the server answer each of the steps after that. */
    async function order(answer: (step: number) => 'saved' | 'refused' | 'lost') {
      const { pull } = await labels()
      pull.start()
      pull.by(10)
      pull.end()
      await waitFor(() => expect(line()).toBe('Ordered 10.'))
      return server(async (step) => answer(step))
    }
    const status = () => ordered().at(-1)!.status

    it('takes all the steps that are left, one after the other and once', async () => {
      const steps = await order(() => 'saved')
      const button = await screen.findByRole('button', { name: 'Receive the delivery' })
      button.click()
      button.click()
      await waitFor(() => expect(status()).toBe('Delivered'))
      expect(steps.map((step) => step.status)).toEqual(['Approved', 'Shipped', 'Delivered'])
      await waitFor(() => expect(inStock()).toBe('22'))
    })

    it.each([
      ['refused', ['Approved', 'Shipped', 'Shipped', 'Delivered']],
      ['lost', ['Approved', 'Shipped', 'Delivered']], // It was done, only nobody heard of it.
    ] as const)('says how far it came when a step is %s, and goes on from there', async (how, sent) => {
      const steps = await order((step) => (step === 2 ? how : 'saved'))
      await press(/^Receive the delivery$/)
      expect(await screen.findByRole('alert')).toHaveTextContent(`${ROLL}: The order is approved so far. No answer from the server.`)
      expect(inStock()).toBe('12')
      expect(outlined(ROLL)).toBeInTheDocument()
      await press(/^Try again$/)
      await waitFor(() => expect(status()).toBe('Delivered'))
      expect(steps.map((step) => step.status)).toEqual(sent)
      await waitFor(() => expect(inStock()).toBe('22'))
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  it('orders from the supplier that was chosen on the card', async () => {
    const { of } = await labels()
    await choose('Copper Wire Spool')
    const list = () => label().getByLabelText('Supplier for the next order')
    const chosen = (stored(true).suppliers as Supplier[]).find((s) => s.name === 'Pacific Metals Co.')!
    await waitFor(() => expect(list()).toHaveDisplayValue('Acme Industrial Supply'))
    fireEvent.change(list(), { target: { value: String(chosen.id) } })
    const wire = of('Copper Wire Spool', 12)
    wire.start()
    wire.by(12)
    wire.end()
    wire.click()
    await waitFor(() => expect(ordered()).toHaveLength(ORDERS + 1))
    expect(ordered().at(-1)).toMatchObject({ supplierId: chosen.id, items: [{ quantity: 12 }] })
  })

  it('asks who delivers when nobody has brought such goods before, and keeps the amount', async () => {
    const { pull, of } = await labels('mouse', async (config) => {
      const answer = await sampleAdapter(config)
      if (config.method === 'get' && /supplier/i.test(config.url!)) answer.data = (answer.data as { name: string }[]).map((s) => ({ ...s, name: `New ${s.name}` }))
      return answer
    })
    pull.start()
    pull.by(20)
    pull.end()
    of(ROLL, 8).click() // As a browser does after a drag.
    const list = await screen.findByLabelText('Who delivers it?')
    of(ROLL, 8).click()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    expect(ordered()).toHaveLength(ORDERS)
    fireEvent.change(list, { target: { value: (within(list).getAllByRole('option')[1] as HTMLOptionElement).value } })
    await press(/^Order 20$/)
    expect(await screen.findByRole('button', { name: 'Receive the delivery' })).toBeInTheDocument()
    expect(ordered()).toHaveLength(ORDERS + 1)
    expect(ordered().at(-1)).toMatchObject({ items: [{ quantity: 20 }] })
  })

  it('says how much is on order in all, when there are several orders for one product', async () => {
    const { pull } = await labels()
    for (const units of [5, 9]) {
      pull.start()
      pull.by(units)
      pull.end()
      await waitFor(() => expect(line()).toBe(`Ordered ${units}.`))
    }
    await waitFor(() => expect(part(ROLL)).toHaveAccessibleName(/14 on order$/))
    await choose('First Aid Kit')
    await choose()
    expect(label().getByText('All 2 orders')).toHaveAttribute('href', '/purchase-orders')
    await press(/^Receive the delivery$/)
    await waitFor(() => expect(inStock()).toBe('21'))
    await waitFor(() => expect(part(ROLL)).toHaveAccessibleName(/5 on order$/))
    await waitFor(() => expect(screen.queryByText('9 delivered.')).not.toBeInTheDocument(), { timeout: 8_000 })
    expect(await screen.findByText('5 on order.')).toBeInTheDocument()
  })

  describe('what the line says', () => {
    it('is what happens while it is saved, and what happened only when it was', async () => {
      const { pull } = await labels()
      let save = () => {}
      server(() => new Promise((go) => { save = () => go('saved') }))
      pull.start()
      pull.by(7)
      pull.end()
      expect(line()).toBe('Ordering 7.')
      await act(() => pause(300))
      expect(line()).toBe('Ordering 7.')
      // The button is already the one for what comes next, and waits.
      expect(label().getByRole('button', { name: 'Receive the delivery' })).toHaveAttribute('aria-disabled', 'true')
      expect(label().queryByText(/^Order \d+ more$/)).not.toBeInTheDocument()
      const leaving = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(leaving)
      expect(leaving.defaultPrevented).toBe(true) // The browser asks before it loses the order.
      await act(async () => save())
      await waitFor(() => expect(line()).toBe('Ordered 7.'))
      const later = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(later)
      expect(later.defaultPrevented).toBe(false)
    })

    it('keeps a failure until somebody has seen it, whatever is pulled after it', async () => {
      const { pull, of } = await labels()
      server(async (post) => (post === 1 ? 'refused' : 'saved'))
      pull.start()
      pull.by(20)
      pull.end()
      expect(await screen.findByRole('alert')).toHaveTextContent(`20 ${ROLL}: No answer from the server.`)
      await waitFor(() => expect(part(ROLL)).toHaveAccessibleName(/12 in stock, reorder at 8$/))
      expect(ordered()).toHaveLength(ORDERS)
      const kit = of('First Aid Kit', 3)
      kit.start()
      kit.by(-2)
      kit.end()
      await waitFor(() => expect(movements('SAF-KIT-044')).toHaveLength(1))
      expect(screen.getByRole('alert')).toHaveTextContent('No answer from the server.')
      await press(/^OK$/)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(line()).toBe('Took 2.')
    })
  })

  it('takes back a pull also after another one, and after a look at another page', async () => {
    const { pull, of } = await labels()
    pull.start()
    pull.by(-3)
    pull.end()
    const kit = of('First Aid Kit', 3)
    kit.start()
    kit.by(-2)
    kit.end()
    await waitFor(() => expect(line()).toBe('Took 2.'))
    cleanup()
    show(true)
    expect(await screen.findByRole('heading', { name: 'First Aid Kit 100-Person' })).toBeInTheDocument()
    await press(/^Undo$/)
    await waitFor(() => expect(movements('SAF-KIT-044')).toHaveLength(2))
    await choose()
    expect(line()).toBe('Took 3.')
    await press(/^Undo$/)
    await waitFor(() => expect(stored().quantity).toBe(12))
    await waitFor(() => expect(line()).toBe('Reorder at 8.'))
  })

  describe('Undo before the answer', () => {
    /** Pulls three off and presses Undo while the first request is under way. `answer` then says how that went. */
    async function undoEarly() {
      const { pull } = await labels()
      let answer: (how: 'saved' | 'refused' | 'lost') => void = () => {}
      const posts = server((post) => (post > 1 ? Promise.resolve('saved') : new Promise((go) => { answer = go })))
      pull.start()
      pull.by(-3)
      pull.end()
      await press(/^Undo$/)
      await act(() => pause(400))
      expect(posts).toMatchObject([{ type: 'OUT', quantity: 3 }]) // Nothing goes back before it is known that something left.
      return { posts, answer: (how: 'saved' | 'refused' | 'lost') => act(async () => { answer(how); await pause(500) }) }
    }

    it('brings back what left, once it has', async () => {
      const { posts, answer } = await undoEarly()
      await answer('saved')
      await waitFor(() => expect(stored().quantity).toBe(12))
      expect(posts).toMatchObject([{ type: 'OUT', quantity: 3 }, { type: 'IN', quantity: 3 }])
      await waitFor(() => expect(inStock()).toBe('12'))
    })

    it.each([
      ['brings in nothing when the first change was not saved', 'refused', /^Nothing to undo\. /, 12],
      ['leaves it to the visitor when the answer is lost', 'lost', /^Nothing to undo\. .*Could not confirm .* Check the count/, 9],
    ] as const)('%s', async (_, how, words, left) => {
      const { posts, answer } = await undoEarly()
      await answer(how)
      expect(await screen.findByText(words)).toBeInTheDocument()
      expect(posts).toHaveLength(1)
      expect(stored().quantity).toBe(left)
      await waitFor(() => expect(inStock()).toBe(String(left)))
    })
  })

  describe('when the answer to Undo never comes', () => {
    /** Takes three of twelve and presses Undo. The server puts them back, or does not, and says nothing. */
    async function undone(how: 'lost' | 'refused') {
      const { pull } = await labels()
      const posts = server(async (post) => (post === 2 ? how : 'saved'))
      pull.start()
      pull.by(-3)
      pull.end()
      await waitFor(() => expect(line()).toBe('Took 3.'))
      await press(/^Undo$/)
      await waitFor(() => expect(posts).toHaveLength(2))
      return posts
    }

    it('asks the server, and offers nothing that could put them back twice', async () => {
      const posts = await undone('lost')
      await waitFor(() => expect(inStock()).toBe('12'))
      await act(() => pause(600))
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument() // It is as it was asked for.
      expect(posts).toHaveLength(2)
      expect(stored().quantity).toBe(12)
    })

    it('says so when nothing was put back, with the true count', async () => {
      await undone('refused') // With a 503, which can come after the save as well.
      expect(await screen.findByRole('alert')).toHaveTextContent(`${ROLL}: The server did not answer, and nothing was put back. 9 in stock.`)
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
      await press(/^OK$/)
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
      expect(inStock()).toBe('9')
      expect(stored().quantity).toBe(9)
    })
  })

  it('keeps words, Undo and button to one order, also when another window has received it and placed a new one', async () => {
    const { pull, item } = await labels()
    pull.start()
    pull.by(16)
    pull.end()
    await waitFor(() => expect(line()).toBe('Ordered 16.'))
    const first = ordered().at(-1)!
    for (const status of ['Approved', 'Shipped', 'Delivered']) await client.put(`/api/purchaseorder/${first.id}/status`, { status })
    await client.post('/api/purchaseorder', { supplierId: first.supplierId, items: [{ inventoryItemId: item.id, quantity: 8, unitPrice: 1 }] })
    await act(() => queries.invalidateQueries())
    expect(await screen.findByText('8 on order.')).toBeInTheDocument()
    expect(screen.queryByText('Ordered 16.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    await press(/^Receive the delivery$/)
    await waitFor(() => expect(ordered().at(-1)!.status).toBe('Delivered'))
    expect(stored().quantity).toBe(36)
  })

  it('does nothing to another order when the one on the card was received somewhere else a moment ago', async () => {
    const { pull, item } = await labels()
    pull.start()
    pull.by(16)
    pull.end()
    await waitFor(() => expect(line()).toBe('Ordered 16.'))
    const first = ordered().at(-1)!
    for (const status of ['Approved', 'Shipped', 'Delivered']) await client.put(`/api/purchaseorder/${first.id}/status`, { status })
    await client.post('/api/purchaseorder', { supplierId: first.supplierId, items: [{ inventoryItemId: item.id, quantity: 8, unitPrice: 1 }] })
    await press(/^Receive the delivery$/) // This window has not heard of any of that.
    expect(await screen.findByText('8 on order.')).toBeInTheDocument()
    expect(ordered().at(-1)!.status).toBe('Pending')
    await waitFor(() => expect(inStock()).toBe('28'))
  })

  it('says what else comes with an order, outlines it, and brings it there too', async () => {
    show()
    await choose('Aluminum Sheet')
    expect(await screen.findByText('15 on order.')).toBeInTheDocument()
    expect(screen.getByText('Also brings 12 Steel Round Bar 25mm.')).toBeInTheDocument()
    for (const name of ['Aluminum Sheet', 'Steel Round Bar']) expect(outlined(name)).toBeInTheDocument()
    expect(document.querySelectorAll('[class*="ordered"]')).toHaveLength(2)
    await press(/^Receive the delivery$/)
    await waitFor(() => expect(crane()).toBeInTheDocument())
    expect(document.querySelectorAll('[data-crane]')).toHaveLength(1)
    await waitFor(() => expect(onFloor('Aluminum Sheet')).toBe('50'))
    expect(onFloor('Steel Round Bar')).toBe('18') // One after the other.
    await waitFor(() => expect(onFloor('Steel Round Bar')).toBe('30'))
  })

  it('cannot be pulled while it is being saved, and shows that', async () => {
    const { handle, pull, of } = await labels()
    let save = () => {}
    const posts = server((post) => (post > 1 ? Promise.resolve('saved') : new Promise((go) => { save = () => go('saved') })))
    pull.start()
    pull.by(-3)
    pull.end()
    expect(handle).toHaveAttribute('aria-disabled', 'true')
    for (const hand of [pull, of(ROLL, 8)]) {
      hand.start()
      hand.by(-4)
      expect(onFloor(ROLL)).toBe('9')
      hand.end()
    }
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    fireEvent.keyDown(handle, { key: 'Enter' })
    expect(onFloor(ROLL)).toBe('9')
    const kit = of('First Aid Kit', 3) // The others are free.
    kit.start()
    kit.by(-1)
    kit.end()
    await waitFor(() => expect(movements('SAF-KIT-044')).toHaveLength(1))
    await choose()
    await act(async () => save())
    await waitFor(() => expect(part(`Units of ${ROLL}`)).toHaveAttribute('aria-disabled', 'false'))
    pull.start()
    pull.by(-4)
    pull.end()
    await waitFor(() => expect(taken()).toHaveLength(2))
    expect(posts).toHaveLength(3)
    expect(stored().quantity).toBe(5)
  })

  it('offers no Undo for a change that was refused, and says why', async () => {
    const { item, pull } = await labels()
    await sampleAdapter({ method: 'post', url: '/api/stockmovement', data: JSON.stringify({ inventoryItemId: item.id, type: 'OUT', quantity: 10 }) } as never) // Someone else, unseen.
    pull.start()
    pull.by(-4)
    pull.end()
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('Insufficient stock. Available: 2, Requested: 4')
    expect(stored().quantity).toBe(2)
  })

  it('counts a movement once when a read during it already has it', async () => {
    const { pull } = await labels()
    // Saved at once, but the reply takes its time.
    let reply = () => {}
    client.defaults.adapter = async (config) => {
      const answer = await sampleAdapter(config)
      if (config.method === 'post') await new Promise<void>((go) => { reply = go })
      return answer
    }
    pull.start()
    pull.by(-1)
    pull.end()
    await waitFor(() => expect(stored().quantity).toBe(11))
    const seen: (string | null | undefined)[] = []
    const watch = new MutationObserver(() => seen.push(inStock()))
    watch.observe(document.body, { subtree: true, childList: true, characterData: true })
    // Another tab moves something, so this one reads again.
    void queries.invalidateQueries({ queryKey: ['inventory'] })
    await act(() => pause(500))
    expect(inStock()).toBe('11')
    await act(async () => { reply(); await pause(300) })
    watch.disconnect()
    expect(inStock()).toBe('11')
    expect(new Set(seen)).toEqual(new Set(seen.length ? ['11'] : []))
  })
})
