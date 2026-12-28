import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, configure, render, screen, waitFor } from '@testing-library/react'

vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 15_000 })

/** The whole app on the copy in the browser, as somebody opens it. */
async function open(hash: string) {
  vi.resetModules()
  vi.stubEnv('VITE_SAMPLE', 'true')
  vi.stubEnv('VITE_DEMO', 'true')
  window.location.hash = hash
  const { default: App } = await import('../App')
  render(<App />)
}
const orders = () => (JSON.parse(localStorage.getItem('logistics-sample-copy')!).orders as { id: number; status: string }[])
const statusOf = (id: number) => orders().find((o) => o.id === id)!.status

const key = async (type: string, name: string, repeat = false) => {
  const event = new KeyboardEvent(type, { key: name, repeat, bubbles: true, cancelable: true })
  await act(async () => { document.activeElement!.dispatchEvent(event) })
  return !event.defaultPrevented
}
const press = () => act(async () => { (document.activeElement as HTMLElement).click() })
/** What a browser does with a key that stays down: it repeats it on whatever has the focus, and Enter presses that. */
async function hold(name: string, ms: number) {
  const until = Date.now() + ms
  if (await key('keydown', name) && name === 'Enter') await press()
  while (Date.now() < until) {
    await act(() => new Promise((next) => setTimeout(next, 33)))
    if (await key('keydown', name, true) && name === 'Enter' && document.activeElement?.matches('button')) await press()
  }
  if (await key('keyup', name) && name === ' ' && document.activeElement?.matches('button')) await press()
}

beforeEach(() => {
  localStorage.clear()
  Element.prototype.scrollIntoView ??= () => {}
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
})
afterEach(() => { cleanup(); vi.unstubAllEnvs(); window.location.hash = '' })

describe('a key that stays down is one press', () => {
  it.each([['Enter'], [' ']])('on the rail: "%s" approves the order and does not ship it', async (name) => {
    await open('#/purchase-orders')
    const approve = (await screen.findAllByRole('button', { name: 'Approve' }))[0]
    const id = Number(approve.closest<HTMLElement>('[data-order]')!.dataset.order)
    approve.focus()
    await hold(name, 1_500)
    await waitFor(() => expect(statusOf(id)).toBe('Approved'))
    await waitFor(() => expect(document.activeElement).toHaveAccessibleName('Ship')) // Ready for a press of its own.
    await act(() => new Promise((next) => setTimeout(next, 400)))
    expect(statusOf(id)).toBe('Approved')
    await hold('Enter', 50)
    await waitFor(() => expect(statusOf(id)).toBe('Shipped'))
  })

  it('on the card of the floor: it orders and does not receive', async () => {
    await open('#/')
    await screen.findByText('4 of 32 warehouse products are running low.') // Before that, the same stacks stand on the waiting screen.
    const gasket = await screen.findByRole('button', { name: /^Neoprene Gasket/ })
    act(() => gasket.click())
    const order = await screen.findByText('Order 18 to refill') // By its words: roles take seconds among so many drawn pieces.
    act(() => order.focus())
    const before = orders().length
    await hold('Enter', 1_500)
    expect(orders()).toHaveLength(before + 1)
    expect(orders().at(-1)!.status).toBe('Pending')
    await waitFor(() => expect(document.activeElement).toHaveTextContent('Receive the delivery'))
  })

  it('does not press a button by letting go of Space that went down on another', async () => {
    await open('#/purchase-orders')
    const [first, second] = await screen.findAllByRole('button', { name: 'Approve' })
    first.focus()
    await key('keydown', ' ')
    second.focus()
    expect(await key('keyup', ' ')).toBe(false)
  })
})
