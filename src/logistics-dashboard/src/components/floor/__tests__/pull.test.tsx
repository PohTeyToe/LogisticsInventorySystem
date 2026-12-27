import { describe, expect, it } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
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

  it('leaves the stock alone when a finger swipes over the handle, and pulls once it has rested there', async () => {
    const { pull } = await labels('touch')
    pull.start()
    pull.by(34)
    pull.end()
    expect(await screen.findByText(/hold the black handle/)).toBeInTheDocument()
    pull.start()
    await act(() => pause(200))
    pull.aside(60)
    pull.end()
    await pause(300)
    expect(taken()).toEqual([])
    pull.start()
    await act(() => pause(200))
    pull.by(-3)
    pull.end()
    await waitFor(() => expect(taken()).toMatchObject([{ type: 'OUT', quantity: 3 }]))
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
