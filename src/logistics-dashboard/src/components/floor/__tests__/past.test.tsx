import { describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import type { StockMovement } from '../../../types'
import guest from '../../../sample/guest.json'
import { beginning, provenChanges, storyOf } from '../past'
import { BEGINS } from '../plan'
import { COPY, ORDERS, choose, crane, inStock, onFloor, ordered, part, pause, press, queries, show } from './onTheFloor'

const DAY = 86_400_000
const moved = (id: number, day: number, itemSku: string, type: StockMovement['type'], quantity: number) => ({ id, itemSku, itemName: itemSku, type, quantity, reason: '', movementReasonCode: null, timestamp: new Date(day * DAY).toISOString() }) as StockMovement
const item = (id: number, quantity: number) => ({ id, sku: `S${id}`, quantity, reorderLevel: 10 })

describe('What the records prove', () => {
  it('goes back from today', () => {
    expect(provenChanges([moved(1, 1, 'S1', 'IN', 40), moved(2, 2, 'S1', 'OUT', 44)], [item(1, 3)])).toMatchObject([{ from: 7, to: 47 }, { from: 47, to: 3 }])
  })
  it('ends at a count, because nobody wrote down what was there before it', () => {
    expect(provenChanges([moved(1, 1, 'S1', 'IN', 4), moved(2, 2, 'S1', 'ADJUSTMENT', 28), moved(3, 3, 'S1', 'OUT', 8)], [item(1, 20)])).toMatchObject([{ from: 28, to: 20 }])
  })
  it('goes on from an earlier count', () => {
    expect(provenChanges([moved(1, 1, 'S1', 'ADJUSTMENT', 7), moved(2, 2, 'S1', 'OUT', 1), moved(3, 3, 'S1', 'ADJUSTMENT', 2)], [item(1, 2)])).toMatchObject([{ from: 7, to: 6 }, { from: 6, to: 2 }])
  })
  it('takes a transfer for what it is, and leaves out what cannot have been', () => {
    expect(provenChanges([moved(1, 1, 'S1', 'IN', 40), moved(2, 2, 'S2', 'OUT', 5), moved(3, 2, 'S2', 'IN', 5)], [item(1, 12), item(2, 5)])).toEqual([])
  })
})

describe('The story', () => {
  /** Twenty stacks, all low, and each of them got something and lost more. */
  const items = Array.from({ length: 20 }, (_, i) => item(i + 1, 3))
  const many = items.flatMap(({ id, sku }) => [moved(id * 2, id, sku, 'IN', 10 + id), moved(id * 2 + 1, id + 0.5, sku, 'OUT', 9 + id)])

  it('is a few things about the lowest stacks, in the order they happened, up to today', () => {
    const story = storyOf(many, items)
    expect(story).toHaveLength(4)
    expect(new Set(story.map((c) => c.id)).size).toBe(2)
    expect([...story].sort((a, b) => a.at - b.at)).toEqual(story)
    const now = beginning(story)
    for (const { id, from, to } of story) { expect(now.get(id)).toBe(from); now.set(id, to) }
    expect([...now.values()]).toEqual([3, 3])
  })
  it('says why, where the record does', () => {
    const why = (type: StockMovement['type'], quantity: number, reason: string, now: number, before = 40) => storyOf([moved(1, 1, 'S1', 'ADJUSTMENT', before), { ...moved(2, 2, 'S1', type, quantity), reason }], [item(1, now)]).at(-1)?.text
    expect(why('OUT', 24, 'Order fulfillment #4522 - Atlas Construction', 6, 30)).toBe('24 go out for Atlas Construction.')
    expect(why('OUT', 1, 'Taken from the stack', 6, 7)).toBe('1 goes out.')
    expect(why('ADJUSTMENT', 2, 'Cycle count - 5 gaskets degraded in storage', 2, 7)).toBe('5 gaskets degraded in storage.')
    expect(why('ADJUSTMENT', 2, 'Cycle count - miscount corrected', 2, 7)).toBe('5 fewer than recorded.')
  })
  it('leaves out what was taken back, what is not low, and what the records do not say', () => {
    expect(storyOf([moved(1, 1, 'S1', 'OUT', 5), moved(2, 2, 'S1', 'OUT', 2), { ...moved(3, 3, 'S1', 'IN', 2), reason: 'Undone: movement 2' }], [item(1, 3)])).toMatchObject([{ from: 8, to: 3 }])
    expect(storyOf([moved(1, 1, 'S1', 'OUT', 5)], [item(1, 30)])).toEqual([])
    expect(storyOf([moved(1, 1, 'S1', 'ADJUSTMENT', 3)], [item(1, 3)])).toEqual([])
  })
  it('of a new floor begins with what the waiting screen shows', () => {
    const movements = guest.movements.map((m) => ({ ...m, itemSku: m.itemSKU })) as unknown as StockMovement[]
    const story = storyOf(movements, guest.items)
    expect(story.map((c) => c.text)).toEqual(['40 arrive.', '44 go out for Atlas Construction.', '5 gaskets degraded in storage.'])
    const start = beginning(story)
    expect(Object.fromEntries([...start].map(([id, quantity]) => [guest.items.find((i) => i.id === id)!.sku, quantity]))).toEqual(BEGINS)
  })
})

describe('Opening the dashboard', () => {
  const GASKET = 'Neoprene Gasket Sheet'
  const line = () => document.querySelector('[data-past]')?.textContent ?? ''
  /** By hand: a search by role takes seconds here, and the run goes on meanwhile. */
  const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('[data-past] button')].find((e) => e.textContent === name)!
  const writes: string[] = []
  const open = () => {
    sessionStorage.removeItem('logistics-floor-played')
    writes.length = 0
    client.defaults.adapter = (config) => { if (config.method !== 'get') writes.push(config.url!); return sampleAdapter(config) }
    show()
    return waitFor(() => expect(line()).toBe('PauseSkip'))
  }
  const low = () => document.querySelectorAll('[data-low]').length
  const says = () => document.querySelector('#floor-title')!.textContent
  const told = () => [...document.querySelectorAll('[class*="told"] b')].map((e) => e.textContent).join(' ')

  it('plays the last days by itself, once, ends on today, and has saved nothing', async () => {
    await open()
    expect(onFloor(GASKET)).toBe('7')
    expect(part(GASKET)).toHaveAccessibleName(/: 2 in stock/) // Whoever hears it hears today.
    expect(says()).toBe('A warehouse. How stock ran low.') // No number that the picture does not show.
    const heard: string[] = []
    const cranes = new Set<string>()
    const watch = new MutationObserver(() => { if (told() && heard.at(-1) !== told()) heard.push(told()); if (crane() && told()) cranes.add(told()) })
    watch.observe(document.body, { subtree: true, childList: true, characterData: true })
    await waitFor(() => expect(line()).toBe('Play again'), { timeout: 14_000 })
    watch.disconnect()
    expect(heard).toEqual([
      '40 arrive.', '44 go out for Atlas Construction.', '44 go out for Atlas Construction. 3 left.', '5 gaskets degraded in storage.', '5 gaskets degraded in storage. 2 left.',
    ])
    expect(cranes.size).toBe(1)
    expect(says()).toBe('4 of 32 products are running low.')
    expect(onFloor(GASKET)).toBe('2')
    expect(low()).toBe(4)
    expect(crane()).toBeNull()
    expect(writes).toEqual([])
    cleanup()
    show(true)
    await waitFor(() => expect(line()).toBe('Play again'))
    expect(onFloor(GASKET)).toBe('2')
    fireEvent.click(button('Play again'))
    expect(onFloor(GASKET)).toBe('7')
    fireEvent.click(button('Skip'))
    expect(onFloor(GASKET)).toBe('2')
  })

  it('leaves the names under the low stacks, and says how to pull until somebody has', async () => {
    show()
    const hint = 'Pull up to order, down to use some.'
    expect(await screen.findByText(hint)).toBeInTheDocument()
    expect([...document.querySelectorAll('[class*="_name_"]')].map((e) => e.textContent).sort()).toEqual(['Copper Wire Spool 2.5mm', 'N95 Respirator 20-Pack', GASKET, 'Solid State Relay 40A'])
    const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', y: number) => fireEvent[type](part(GASKET), { button: 0, buttons: 1, clientX: 10, clientY: 500 + y, pointerType: 'mouse', pointerId: 1 })
    at('pointerDown', 0)
    at('pointerMove', -200)
    expect(screen.queryByText(hint)).not.toBeInTheDocument()
    at('pointerUp', -200)
    await waitFor(() => expect(ordered()).toHaveLength(ORDERS + 1)) // The next test begins with a new floor.
    cleanup()
    show()
    await waitFor(() => expect(part(GASKET)).toBeInTheDocument())
    expect(screen.queryByText(hint)).not.toBeInTheDocument()
  })

  it('counts a delivery in the headline when it has landed, and not before', async () => {
    show()
    await choose(GASKET)
    await press(/^Order 18 to reach 20$/)
    const seen: string[] = []
    const watch = new MutationObserver(() => { const now = `${says()} ${onFloor(GASKET)}`; if (seen.at(-1) !== now) seen.push(now) })
    watch.observe(document.body, { subtree: true, childList: true, characterData: true })
    await press(/^Bring it in$/)
    await waitFor(() => expect(says()).toBe('3 of 32 products are running low.'))
    watch.disconnect()
    expect(seen).toEqual(['4 of 32 products are running low. 2', '3 of 32 products are running low. 20'])
  })

  it('stops for a hand, which then pulls from what is really there', async () => {
    await open()
    const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', y: number) => fireEvent[type](part(GASKET), { button: 0, buttons: 1, clientX: 10, clientY: 500 + y, pointerType: 'mouse', pointerId: 1 })
    at('pointerDown', 0)
    expect(line()).toBe('Play again')
    expect(onFloor(GASKET)).toBe('2')
    at('pointerMove', 400) // Far more than there is.
    at('pointerUp', 400)
    await waitFor(() => expect(inStock()).toBe('0'))
    await act(() => pause(400))
    expect(writes).toHaveLength(1)
    const copy = JSON.parse(localStorage.getItem(COPY)!)
    expect(copy.items.find((i: { name: string }) => i.name === GASKET).quantity).toBe(0)
    expect(copy.movements.filter((m: { id: number }) => m.id >= 1000)).toMatchObject([{ type: 'OUT', quantity: 2 }])
    expect(copy.orders).toHaveLength(ORDERS)
  })

  it('stops for a key, and for a stack that gets the focus', async () => {
    await open()
    fireEvent.keyDown(document.body, { key: 'a' })
    expect([line(), onFloor(GASKET)]).toEqual(['Play again', '2'])
    fireEvent.click(button('Play again'))
    expect(onFloor(GASKET)).toBe('7')
    act(() => part(GASKET).focus())
    expect([line(), onFloor(GASKET)]).toEqual(['Play again', '2'])
    await act(() => pause(1_500))
    expect(crane()).toBeNull() // Nothing of it goes on.
    await choose(GASKET)
    expect(inStock()).toBe('2')
  })

  it('stands still while it is paused, after what was moving has come to its end', async () => {
    await open()
    fireEvent.click(button('Pause'))
    await act(() => pause(3_500))
    expect(told()).toBe('')
    expect(onFloor(GASKET)).toBe('7')
    fireEvent.click(button('Go on'))
    await waitFor(() => expect(told()).toBe('40 arrive.'))
    fireEvent.click(button('Skip'))
    expect(onFloor(GASKET)).toBe('2')
  })

  it('has no part in a real delivery: nobody can play it meanwhile, and leaving it shows what is in stock', async () => {
    show()
    await choose(GASKET)
    await press(/^Order 18 to reach 20$/)
    await press(/^Bring it in$/)
    await waitFor(() => expect(crane()).toBeInTheDocument())
    const again = button('Play again')
    expect(again).toBeDisabled()
    fireEvent.click(again)
    expect(line()).toBe('Play again')
    await waitFor(() => expect(onFloor(GASKET)).toBe('20'))
    await waitFor(() => expect(button('Play again')).toBeEnabled())
    // Another tab brings something while it plays.
    fireEvent.click(button('Play again'))
    expect(line()).toBe('PauseSkip')
    const relay = JSON.parse(localStorage.getItem(COPY)!).items.find((i: { sku: string }) => i.sku === 'RLY-SSR-005')
    await sampleAdapter({ method: 'post', url: '/api/stockmovement', data: JSON.stringify({ inventoryItemId: relay.id, type: 'IN', quantity: 6 }) } as never)
    await act(() => queries.invalidateQueries())
    await act(() => pause(400))
    fireEvent.click(button('Skip'))
    expect(onFloor('Solid State Relay')).toBe('9')
  })

  it('shows today to someone who wants less motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    sessionStorage.removeItem('logistics-floor-played')
    show()
    await waitFor(() => expect(onFloor(GASKET)).toBe('2'))
    expect(document.querySelector('[data-past]')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('waits in a tab that nobody looks at, and ends when it goes to the background', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const turn = (away: boolean) => act(() => { hidden.mockReturnValue(away); document.dispatchEvent(new Event('visibilitychange')) })
    sessionStorage.removeItem('logistics-floor-played')
    show()
    await waitFor(() => expect(line()).toBe('Play again'))
    expect(onFloor(GASKET)).toBe('2')
    turn(false)
    expect(onFloor(GASKET)).toBe('7')
    turn(true)
    expect([line(), onFloor(GASKET)]).toEqual(['Play again', '2'])
    hidden.mockRestore()
  })
})
