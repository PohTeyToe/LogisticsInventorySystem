import { describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import client from '../../../api/client'
import { sampleAdapter } from '../../../sample/adapter'
import type { StockMovement } from '../../../types'
import { CRANE } from '../crane'
import { pastOf, provenChanges } from '../past'
import { COPY, ORDERS, choose, crane, inStock, onFloor, part, pause, show } from './onTheFloor'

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

describe('The run', () => {
  const items = Array.from({ length: 30 }, (_, i) => item(i + 1, 30))
  const many = items.flatMap(({ id, sku }) => [moved(id * 2, id, sku, 'OUT', 20), moved(id * 2 + 1, id + 0.5, sku, 'IN', 25)])
  const past = pastOf(many, items, new Set(items.map((i) => i.id)), () => 5)!

  it('ends on today', () => {
    const at = new Map(items.map((i) => [i.id, past.start.get(i.id) ?? i.quantity]))
    for (const { id, to } of past.steps) if (id && to !== undefined) at.set(id, to)
    expect([...at.values()].every((quantity) => quantity === 30)).toBe(true)
  })
  it('has one stack that gives something away at a time, one crane, and few trips', () => {
    const cranes = past.steps.filter((step) => step.crane)
    expect(cranes.length).toBeLessThanOrEqual(3)
    cranes.slice(1).forEach((step, i) => expect(step.at - cranes[i].at).toBeGreaterThanOrEqual(CRANE.quick.all))
    const goes = past.steps.filter((step) => !step.crane && step.id).map((step) => step.at)
    expect(new Set(goes).size).toBe(goes.length)
    expect(past.ends).toBeLessThan(11_000)
  })
  it('is not there when there is hardly anything to show', () => {
    expect(pastOf(many.slice(0, 2), items, new Set([1]), () => 5)).toBeUndefined()
    expect(pastOf(many, items, new Set(), () => 5)).toBeUndefined()
  })
})

describe('Opening the dashboard', () => {
  const GASKET = 'Neoprene Gasket Sheet'
  const line = () => document.querySelector('[data-past]')?.textContent ?? ''
  const writes: string[] = []
  const open = () => {
    sessionStorage.removeItem('logistics-floor-played')
    writes.length = 0
    client.defaults.adapter = (config) => { if (config.method !== 'get') writes.push(config.url!); return sampleAdapter(config) }
    show()
    return waitFor(() => expect(line()).toMatch(/^How it got here: .*Skip$/))
  }
  const low = () => document.querySelectorAll('[data-low]').length

  it('plays the last days by itself, once, ends on today, and has saved nothing', async () => {
    await open()
    expect(onFloor(GASKET)).toBe('7')
    expect(part(GASKET)).toHaveAccessibleName(/: 2 in stock/) // Whoever hears it hears today.
    expect(screen.getByRole('heading', { name: '4 of 32 warehouse products are running low.' })).toBeInTheDocument()
    await waitFor(() => expect(crane()).toBeInTheDocument())
    await waitFor(() => expect(line()).toBe('Play again'), { timeout: 12_000 })
    expect(onFloor(GASKET)).toBe('2')
    expect(low()).toBe(4)
    expect(crane()).toBeNull()
    expect(writes).toEqual([])
    cleanup()
    show(true)
    await waitFor(() => expect(line()).toBe('Play again'))
    expect(onFloor(GASKET)).toBe('2')
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }))
    expect(onFloor(GASKET)).toBe('7')
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onFloor(GASKET)).toBe('2')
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
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }))
    expect(onFloor(GASKET)).toBe('7')
    act(() => part(GASKET).focus())
    expect([line(), onFloor(GASKET)]).toEqual(['Play again', '2'])
    await act(() => pause(1_500))
    expect(crane()).toBeNull() // Nothing of it goes on.
    await choose(GASKET)
    expect(inStock()).toBe('2')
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
