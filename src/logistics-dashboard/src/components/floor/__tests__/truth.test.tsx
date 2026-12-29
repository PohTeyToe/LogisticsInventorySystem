import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import { ORDERS, choose, crane, inStock, label, labels, onFloor, ordered, part, pause, press, queries, server, stored, taken } from './onTheFloor'

const ROLL = 'Shipping Label Roll 4x6'
const line = () => document.querySelector('[aria-label="Chosen product"] p[aria-live]')?.firstChild?.textContent
const receive = () => screen.queryByRole('button', { name: /^Bring/ })
/** Another tab, which this page hears of. */
const elsewhere = async (type: 'IN' | 'OUT', quantity: number) => {
  await sampleAdapter({ method: 'post', url: '/api/stockmovement', data: JSON.stringify({ inventoryItemId: stored().id, type, quantity }) } as never)
  await act(() => queries.invalidateQueries())
}
const step = (id: number, status: string) => sampleAdapter({ method: 'put', url: `/api/purchaseorder/${id}/status`, data: JSON.stringify({ status }) } as never)

describe('Only what the hand has seen is saved', () => {
  const ways = [
    ['a pointer', (grip: HTMLElement, pull: Awaited<ReturnType<typeof labels>>['pull'], units: number) => { void grip; pull.start(); pull.by(units) }, (_: HTMLElement, pull: Awaited<ReturnType<typeof labels>>['pull']) => pull.end()],
    ['the keys', (grip: HTMLElement, _: unknown, units: number) => { for (let i = 0; i < Math.abs(units); i++) fireEvent.keyDown(grip, { key: units < 0 ? 'ArrowDown' : 'ArrowUp' }) }, (grip: HTMLElement) => fireEvent.keyDown(grip, { key: 'Enter' })],
  ] as const

  for (const [who, hold, letGo] of ways) {
    it(`and nothing when another tab takes ten and puts them back under ${who}`, async () => {
      const { handle, pull } = await labels()
      hold(handle, pull, -9)
      expect(onFloor(ROLL)).toBe('3')
      await elsewhere('OUT', 10)
      await waitFor(() => expect(onFloor(ROLL)).toBe('2')) // The true number, at once.
      expect(handle).toHaveAttribute('aria-valuenow', '2')
      expect(screen.queryByText('−9')).not.toBeInTheDocument()
      await elsewhere('IN', 10)
      await waitFor(() => expect(onFloor(ROLL)).toBe('12'))
      letGo(handle, pull)
      await act(() => pause(500))
      expect(stored().quantity).toBe(12)
      expect(taken()).toHaveLength(2) // Both from the other tab.
      expect(inStock()).toBe('12')
    })

    it(`and no order either, when the stock changed under ${who}`, async () => {
      const { handle, pull } = await labels()
      hold(handle, pull, 6)
      await elsewhere('IN', 5)
      await waitFor(() => expect(inStock()).toBe('17'))
      letGo(handle, pull)
      await act(() => pause(500))
      expect(ordered()).toHaveLength(ORDERS)
    })

    it(`and the same number that was shown, by ${who} that takes hold again`, async () => {
      const { handle, pull } = await labels()
      hold(handle, pull, -9)
      await elsewhere('OUT', 4)
      await waitFor(() => expect(onFloor(ROLL)).toBe('8'))
      hold(handle, pull, -3)
      expect(onFloor(ROLL)).toBe('5')
      expect(screen.getByText('−3')).toBeInTheDocument()
      letGo(handle, pull)
      await waitFor(() => expect(stored().quantity).toBe(5))
      expect(taken().at(-1)).toMatchObject({ type: 'OUT', quantity: 3 })
    })
  }
})

describe('Each button is for one order', () => {
  /** Two orders for the label roll: three, and then nine. */
  async function two() {
    const { pull } = await labels()
    for (const units of [3, 9]) {
      pull.start()
      pull.by(units)
      pull.end()
      await waitFor(() => expect(line()).toBe(`Ordered ${units}.`))
    }
    const [three, nine] = ordered().slice(-2)
    await waitFor(() => expect(receive()).toHaveAttribute('data-order', String(nine.id)))
    return { three, nine, pull }
  }
  const status = (id: number) => ordered().find((o) => o.id === id)!.status

  it('so a second click in the same place receives nothing', async () => {
    const { three, nine } = await two()
    await press(/^Bring it in$/)
    const seen = new Set<string | null>()
    const watch = new MutationObserver(() => { const button = receive(); if (button) { seen.add(button.getAttribute('data-order')); fireEvent.click(button) } })
    watch.observe(document.body, { subtree: true, childList: true, attributes: true })
    await waitFor(() => expect(status(nine.id)).toBe('Delivered'))
    await waitFor(() => expect(inStock()).toBe('21'))
    expect(line()).toBe('9 delivered.')
    expect(receive()).not.toBeInTheDocument()
    watch.disconnect()
    expect([...seen]).toEqual([String(nine.id)])
    expect(status(three.id)).toBe('Pending')
    // Then the other one, with its own words, and only a moment later a button that can be pressed.
    await waitFor(() => expect(line()).toBe('3 on order.'), { timeout: 8_000 })
    expect(receive()).toHaveAttribute('data-order', String(three.id))
    fireEvent.click(receive()!)
    expect(status(three.id)).toBe('Pending')
    await press(/^Bring it in$/)
    await waitFor(() => expect(status(three.id)).toBe('Delivered'))
    await waitFor(() => expect(inStock()).toBe('24'))
  })

  it('and Enter has nothing to press again after it', async () => {
    await two()
    await waitFor(() => expect(receive()).not.toHaveAttribute('aria-disabled', 'true'))
    act(() => receive()!.focus())
    fireEvent.click(receive()!) // What Enter does.
    await waitFor(() => expect(line()).toBe('9 delivered.'))
    expect(document.activeElement?.tagName).toBe('H3')
  })

  it('also for an order that is only being placed, where a double click would receive it', async () => {
    await labels()
    await choose('Copper Wire Spool')
    const order = await screen.findByRole('button', { name: /^Order \d+ to reach \d+$/ })
    fireEvent.click(order)
    await waitFor(() => expect(receive()).toHaveAttribute('data-order'))
    fireEvent.click(receive()!)
    await act(() => pause(200))
    expect(ordered().at(-1)!.status).toBe('Pending')
  })

  it('and stays for an open order when some of the stack was used', async () => {
    const { pull, nine } = await two()
    pull.start()
    pull.by(-2)
    pull.end()
    await waitFor(() => expect(line()).toBe('Took 2.'))
    expect(label().getByText('3 of 12 on order.')).toBeInTheDocument()
    expect(receive()).not.toHaveAttribute('data-order', String(nine.id))
    await press(/^Bring it in$/)
    await waitFor(() => expect(inStock()).toBe('13'))
    expect(status(nine.id)).toBe('Pending')
  })
})

describe('The server is asked before anything is said', () => {
  async function order() {
    const { pull } = await labels()
    pull.start()
    pull.by(10)
    pull.end()
    await waitFor(() => expect(line()).toBe('Ordered 10.'))
    return ordered().at(-1)!.id
  }
  const once = () => expect(taken().filter((m) => m.type === 'IN')).toMatchObject([{ quantity: 10 }])

  it('when the answer to the last step is lost: the goods are there, and the card says so', async () => {
    await order()
    server(async (post) => (post === 3 ? 'lost' : 'saved'))
    await press(/^Bring it in$/)
    await waitFor(() => expect(line()).toBe('10 delivered.'))
    await waitFor(() => expect(inStock()).toBe('22'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(receive()).not.toBeInTheDocument()
    once()
  })

  it.each([['at every step', ['Approved', 'Shipped', 'Delivered']], ['at the last one', ['Delivered']]])('when two tabs receive at once, and the other one is faster %s', async (_, theirs) => {
    const id = await order()
    client.defaults.adapter = async (config) => {
      if (config.method === 'put') { const { status } = JSON.parse(config.data); if (theirs.includes(status)) await step(id, status).catch(() => {}) }
      return sampleAdapter(config)
    }
    await press(/^Bring it in$/)
    await waitFor(() => expect(line()).toBe('10 delivered.'))
    await waitFor(() => expect(inStock()).toBe('22'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    once()
  })

  it('and when it does not answer that either, nothing is claimed', async () => {
    await order()
    let gone = false
    client.defaults.adapter = async (config) => {
      if (config.method === 'put') gone = true
      if (gone && /purchaseorder/i.test(config.url!)) throw new Error('Network Error')
      return sampleAdapter(config)
    }
    await press(/^Bring it in$/)
    expect(await screen.findByRole('alert')).toHaveTextContent(`${ROLL}: No answer from the server. Check the purchase orders before you try again.`)
    expect(screen.queryByText(/so far|still pending/)).not.toBeInTheDocument()
    gone = false
    client.defaults.adapter = sampleAdapter
    await press(/^Try again$/)
    await waitFor(() => expect(line()).toBe('10 delivered.'))
    await waitFor(() => expect(inStock()).toBe('22'))
    once()
  })

  it('when an order was cancelled somewhere else, and nothing comes', async () => {
    const id = await order()
    await step(id, 'Cancelled')
    await press(/^Bring it in$/)
    expect(await screen.findByRole('alert')).toHaveTextContent('The order was cancelled somewhere else, so nothing comes.')
    expect(stored().quantity).toBe(12)
    expect(crane()).toBeNull()
  })

  it.each([
    ['lost', 'Ordered 10.', 2],
    ['refused', 'Ordered 10.', 2],
  ] as const)('sends an order again with the same number when it is %s, and has one order', async (how, words, sent) => {
    const { pull } = await labels()
    const posts = server(async (post) => (post === 1 ? how : 'saved'))
    pull.start()
    pull.by(10)
    pull.end()
    await waitFor(() => expect(line()).toBe(words))
    expect(posts).toHaveLength(sent)
    expect(new Set(posts.map((post) => post.requestId)).size).toBe(1)
    expect(ordered()).toHaveLength(ORDERS + 1)
  })

  it.each(['lost', 'refused'] as const)('sends a pull again with the same number when it is %s, and takes it once', async (how) => {
    const { pull } = await labels()
    const posts = server(async (post) => (post === 1 ? how : 'saved'))
    pull.start()
    pull.by(-3)
    pull.end()
    await waitFor(() => expect(line()).toBe('Took 3.'))
    expect(posts).toHaveLength(2)
    expect(posts[1]).toEqual(posts[0])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(inStock()).toBe('9'))
    expect(stored().quantity).toBe(9)
    expect(taken()).toHaveLength(1)
  })

  it('and claims nothing when there is no answer the second time either', async () => {
    const { pull } = await labels()
    server(async () => 'lost')
    pull.start()
    pull.by(-3)
    pull.end()
    expect(await screen.findByRole('alert')).toHaveTextContent(`${ROLL}: No answer from the server, so nobody knows whether 3 were taken. Check the stock movements.`)
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    await waitFor(() => expect(inStock()).toBe('9')) // Read again.
  })

  it('refuses a pull at a count that this page has not heard of', async () => {
    const { pull } = await labels()
    await sampleAdapter({ method: 'post', url: '/api/stockmovement', data: JSON.stringify({ inventoryItemId: stored().id, type: 'OUT', quantity: 1 }) } as never) // Unheard.
    pull.start()
    pull.by(-3)
    pull.end()
    expect(await screen.findByRole('alert')).toHaveTextContent('The stock has changed to 11 meanwhile, so nothing was saved.')
    await waitFor(() => expect(inStock()).toBe('11'))
    expect(taken()).toHaveLength(1)
  })
})

describe('Two tabs that do the same', () => {
  const api = (method: string, url: string, body: object) => sampleAdapter({ method, url, data: JSON.stringify(body) } as never).then((r) => r.data as { id: number })

  it('each undo their own pull, when the first request of one never arrived', async () => {
    const { pull } = await labels()
    const id = stored().id
    let other = 0
    let sent = 0
    client.defaults.adapter = async (config) => {
      if (config.method === 'post' && ++sent === 1) {
        // Broken off on the way. Meanwhile the other tab takes three.
        other = (await api('post', '/api/stockmovement', { inventoryItemId: id, type: 'OUT', quantity: 3, reason: 'Taken from the stack', requestId: 'the-other-tab' })).id
        throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
      }
      return sampleAdapter(config)
    }
    pull.start()
    pull.by(-3)
    pull.end()
    // This tab saw twelve. There are nine now, so the server refuses it instead of taking three more unseen.
    expect(await screen.findByRole('alert')).toHaveTextContent('The stock has changed to 9 meanwhile, so nothing was saved.')
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
    await press(/^OK$/)
    // On the way back to twelve the count passes nine as well. The name has what was read from the server.
    await waitFor(() => expect(part(ROLL)).toHaveAccessibleName(/: 9 in stock/))
    await waitFor(() => expect(onFloor(ROLL)).toBe('9'))
    pull.start()
    pull.by(-3)
    pull.end()
    await waitFor(() => expect(line()).toBe('Took 3.'))
    await press(/^Undo$/)
    await waitFor(() => expect(stored().quantity).toBe(9))
    await api('post', `/api/stockmovement/${other}/reverse`, { requestId: 'undo-of-the-other' })
    await expect(api('post', `/api/stockmovement/${other}/reverse`, { requestId: 'and-again-please' })).rejects.toMatchObject({ response: { status: 409 } })
    expect(stored().quantity).toBe(12)
  })

  it('each cancel their own order', async () => {
    const { pull } = await labels()
    const id = stored().id
    let other = 0
    let sent = 0
    client.defaults.adapter = async (config) => {
      if (config.method === 'post' && ++sent === 1) {
        other = (await api('post', '/api/purchaseorder', { supplierId: JSON.parse(config.data).supplierId, items: [{ inventoryItemId: id, quantity: 7, unitPrice: 1 }], requestId: 'the-other-tab' })).id
        throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
      }
      return sampleAdapter(config)
    }
    pull.start()
    pull.by(7)
    pull.end()
    await waitFor(() => expect(line()).toBe('Ordered 7.'))
    expect(ordered()).toHaveLength(ORDERS + 2)
    await press(/^Undo$/)
    await waitFor(() => expect(ordered().filter((o) => o.id !== other).at(-1)!.status).toBe('Cancelled'))
    expect(ordered().find((o) => o.id === other)!.status).toBe('Pending')
  })
})

describe('Undo ends on the whole number', () => {
  async function undo() {
    const { pull, of } = await labels()
    pull.start()
    pull.by(-9)
    pull.end()
    await waitFor(() => expect(line()).toBe('Took 9.'))
    await press(/^Undo$/)
    return { pull, of }
  }
  /** The first of the boxes is back, and the others are not. */
  const halfway = () => waitFor(() => expect(Number(onFloor(ROLL))).toBeGreaterThan(3), { interval: 5 })

  it('within half a second', async () => {
    await undo()
    await halfway()
    await act(() => pause(480))
    expect([onFloor(ROLL), inStock()]).toEqual(['12', '12'])
  })

  it('in a tab that goes to the background', async () => {
    await undo()
    await halfway()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect([onFloor(ROLL), inStock()]).toEqual(['12', '12'])
    hidden.mockRestore()
  })

  it('when the next hand comes in between', async () => {
    const { of } = await undo()
    await halfway()
    const kit = of('First Aid Kit', 3)
    kit.start()
    kit.by(-1)
    kit.end()
    await waitFor(() => expect(onFloor(ROLL)).toBe('12'))
    expect(stored().quantity).toBe(12)
  })

  it('on a device that comes to it only now and then', async () => {
    await undo()
    await halfway()
    const end = performance.now() + 700
    while (performance.now() < end); // Nothing runs meanwhile.
    await act(() => pause(30))
    expect([onFloor(ROLL), inStock()]).toEqual(['12', '12'])
  })
})
