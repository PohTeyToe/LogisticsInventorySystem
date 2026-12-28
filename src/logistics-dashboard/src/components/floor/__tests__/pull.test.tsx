import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { AxiosError } from 'axios'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import { ORDERS, choose, inStock, label, labels, movements, onFloor, ordered, part, pause, queries, show, stored, taken } from './onTheFloor'

describe('Pulling a stack', () => {
  it('can be pulled with the keys, and saves what was taken', async () => {
    show()
    await waitFor(() => expect(part('Units of Shipping Label Roll 4x6')).toBeInTheDocument())
    const handle = part('Units of Shipping Label Roll 4x6')
    for (let i = 0; i < 5; i++) fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(handle).toHaveAttribute('role', 'slider')
    expect(handle).toHaveAttribute('aria-valuenow', '7')
    // One movement for all presses in a row, unless this machine is slower than the pause after them.
    await waitFor(() => expect(taken().reduce((sum, m) => sum + m.quantity, 0)).toBe(5))
    expect(taken().every((m) => m.type === 'OUT')).toBe(true)
  })

  it('gives a pull up on Escape, with the keys and with the mouse', async () => {
    const { handle, pull } = await labels()
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    expect(handle).toHaveAttribute('aria-valuenow', '11')
    fireEvent.keyDown(handle, { key: 'Escape' })
    expect(handle).toHaveAttribute('aria-valuenow', '12')
    pull.start()
    pull.by(-5)
    expect(handle).toHaveAttribute('aria-valuenow', '7')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    pull.end()
    expect(handle).toHaveAttribute('aria-valuenow', '12')
    await pause(900)
    expect(taken()).toEqual([])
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

  it('takes a drag back with one press', async () => {
    const { pull } = await labels()
    pull.start()
    pull.by(-7)
    pull.end()
    expect(await screen.findByText('Took 7 off Shipping Label Roll 4x6.')).toBeInTheDocument()
    await waitFor(() => expect(stored().quantity).toBe(5))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(stored().quantity).toBe(12))
    expect(document.activeElement).toBe(part('Units of Shipping Label Roll 4x6'))
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('answers the first touch of any stack, without choosing it before', async () => {
    const { of } = await labels('touch')
    const kit = of('First Aid Kit', 3)
    kit.start()
    kit.by(-2)
    expect(onFloor('First Aid Kit')).toBe('5')
    await act(() => pause(320)) // Not a flick.
    kit.end()
    await waitFor(() => expect(movements('SAF-KIT-044')).toMatchObject([{ type: 'OUT', quantity: 2 }]))
    expect(label().getByRole('heading', { name: 'First Aid Kit 100-Person' })).toBeInTheDocument()
    expect(inStock()).toBe('5')
  })

  it('gives the page the quick swipes, and a finger that goes sideways', async () => {
    const { pull } = await labels('touch')
    const scrolled = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    pull.start()
    pull.by(34)
    pull.end(34)
    expect(scrolled).toHaveBeenCalledOnce()
    pull.start()
    pull.aside(60)
    pull.cancel() // The browser moves the floor from here on.
    await pause(300)
    expect(taken()).toEqual([])
    expect(ordered()).toHaveLength(ORDERS)
    scrolled.mockRestore()
  })

  it('orders what is pulled up over the top, and cancels it with one press', async () => {
    const { pull } = await labels()
    pull.start()
    pull.by(20)
    expect(taken()).toEqual([])
    pull.end()
    expect(await screen.findByText('Ordered 20 Shipping Label Roll 4x6.')).toBeInTheDocument()
    await waitFor(() => expect(ordered()).toHaveLength(ORDERS + 1))
    const order = () => ordered().find((o) => o.items.some((line) => line.itemId === stored().id && line.quantity === 20))!
    expect(order().status).toBe('Pending')
    expect(await screen.findByRole('button', { name: 'Approve the order' })).toBeInTheDocument()
    await waitFor(() => expect(part('Shipping Label Roll')).toHaveAccessibleName(/12 in stock, reorder at 8, 20 on order$/))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(order().status).toBe('Cancelled'))
    await waitFor(() => expect(part('Shipping Label Roll')).toHaveAccessibleName(/12 in stock, reorder at 8$/))
    expect(stored().quantity).toBe(12)
  })

  it('asks who delivers when nobody has brought such goods before, and goes on from there', async () => {
    const { pull } = await labels()
    client.defaults.adapter = async (config) => {
      const answer = await sampleAdapter(config)
      if (config.method === 'get' && /supplier/i.test(config.url!)) answer.data = (answer.data as { name: string }[]).map((s) => ({ ...s, name: `New ${s.name}` }))
      return answer
    }
    pull.start()
    pull.by(20)
    pull.end()
    const slip = within(await screen.findByRole('form', { name: 'Order for Shipping Label Roll 4x6' }))
    expect(slip.getByRole('textbox', { name: 'Units to order' })).toHaveValue('20')
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    expect(ordered()).toHaveLength(ORDERS)
    fireEvent.change(slip.getByRole('combobox'), { target: { value: (slip.getAllByRole('option')[1] as HTMLOptionElement).value } })
    fireEvent.click(slip.getByRole('button', { name: 'Order 20' }))
    expect(await screen.findByRole('button', { name: 'Approve the order' })).toBeInTheDocument()
    expect(ordered()).toHaveLength(ORDERS + 1)
  })

  it('takes the dashed tower down again when the order is refused, and says so', async () => {
    const { pull } = await labels()
    client.defaults.adapter = async (config) => {
      if (config.method === 'post') throw new AxiosError('Refused', undefined, config, {}, { status: 503, data: '', statusText: '', headers: {}, config })
      return sampleAdapter(config)
    }
    pull.start()
    pull.by(20)
    pull.end()
    expect(await screen.findByText(/Check the purchase orders before you try again|Not ordered/)).toBeInTheDocument()
    await waitFor(() => expect(part('Shipping Label Roll')).toHaveAccessibleName(/12 in stock, reorder at 8$/))
    expect(ordered()).toHaveLength(ORDERS)
  })

  describe('Undo before the answer', () => {
    /** Pulls three off and presses Undo while the first request is under way. `answer` then says how that went. */
    async function undoEarly() {
      const { pull } = await labels()
      const posts: { type: string; quantity: number }[] = []
      let answer: (how: 'saved' | 'refused' | 'lost') => void = () => {}
      client.defaults.adapter = async (config) => {
        if (config.method !== 'post') return sampleAdapter(config)
        posts.push(JSON.parse(config.data))
        if (posts.length > 1) return sampleAdapter(config)
        const how = await new Promise<string>((go) => { answer = go })
        if (how === 'refused') throw new AxiosError('Refused', undefined, config, {}, { status: 503, data: '', statusText: '', headers: {}, config })
        const reply = await sampleAdapter(config)
        if (how === 'lost') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
        return reply
      }
      pull.start()
      pull.by(-3)
      pull.end()
      fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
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

    it('brings in nothing when the first change was not saved, and says so', async () => {
      const { posts, answer } = await undoEarly()
      await answer('refused')
      expect(await screen.findByText(/^Nothing to undo\. /)).toBeInTheDocument()
      expect(posts).toHaveLength(1)
      expect(stored().quantity).toBe(12)
      await waitFor(() => expect(inStock()).toBe('12')) // The pieces come back.
    })

    it('leaves it to the visitor when the answer is lost', async () => {
      const { posts, answer } = await undoEarly()
      await answer('lost')
      expect(await screen.findByText(/^Nothing to undo\. Could not confirm .* Check the count/)).toBeInTheDocument()
      expect(posts).toHaveLength(1)
      expect(stored().quantity).toBe(9)
      await waitFor(() => expect(inStock()).toBe('9'))
    })
  })

  it('offers no Undo for a change that was refused, and says why', async () => {
    const { item, pull } = await labels()
    await sampleAdapter({ method: 'post', url: '/api/stockmovement', data: JSON.stringify({ inventoryItemId: item.id, type: 'OUT', quantity: 10 }) } as never) // Someone else, unseen.
    pull.start()
    pull.by(-4)
    pull.end()
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument())
    expect(screen.getAllByText('Insufficient stock. Available: 2, Requested: 4').length).toBeGreaterThan(0)
    expect(stored().quantity).toBe(2)
  })

  it('counts a movement once when a read during it already has it', async () => {
    await labels()
    await choose()
    // Saved at once, but the reply takes its time.
    let reply = () => {}
    client.defaults.adapter = async (config) => {
      const answer = await sampleAdapter(config)
      if (config.method === 'post') await new Promise<void>((go) => { reply = go })
      return answer
    }
    fireEvent.click(part('Take 1'))
    await waitFor(() => expect(stored().quantity).toBe(11))
    const seen: (string | null)[] = []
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
