import { describe, expect, it } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { AxiosError } from 'axios'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import { inStock, labels, part, pause, queries, show, stored, taken } from './onTheFloor'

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
    pull.by(34)
    pull.end()
    expect(await screen.findByText('Put 34 on Shipping Label Roll 4x6.')).toBeInTheDocument()
    await waitFor(() => expect(stored().quantity).toBe(46))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(stored().quantity).toBe(12))
    expect(document.activeElement).toBe(part('Units of Shipping Label Roll 4x6'))
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()
  })

  it('leaves the stock alone under a finger that swipes or rests for a moment, and pulls once it is held', async () => {
    const { pull } = await labels('touch')
    // A thumb on its way to scrolling, at once and after a rest.
    for (const rest of [0, 220]) {
      pull.start()
      if (rest) await act(() => pause(rest))
      pull.by(34)
      pull.end()
    }
    expect(await screen.findByText(/hold the black handle/)).toBeInTheDocument()
    pull.start()
    await act(() => pause(420))
    pull.aside(60)
    pull.end()
    await pause(300)
    expect(taken()).toEqual([])
    pull.start()
    await act(() => pause(420))
    pull.by(-3)
    pull.end()
    await waitFor(() => expect(taken()).toMatchObject([{ type: 'OUT', quantity: 3 }]))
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
      expect(inStock()).toBe('12')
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
