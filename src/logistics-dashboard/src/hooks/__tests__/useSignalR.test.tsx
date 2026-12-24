import { describe, it, expect, vi } from 'vitest'
import { useEffect } from 'react'
import { act, render } from '@testing-library/react'

const hub = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))

vi.mock('@microsoft/signalr', () => ({
  HubConnectionState: { Disconnected: 'Disconnected' },
  LogLevel: { Warning: 3 },
  HubConnectionBuilder: class {
    withUrl() { return this }
    withAutomaticReconnect() { return this }
    configureLogging() { return this }
    build() {
      return {
        state: 'Disconnected',
        on: (event: string, handler: unknown) => { hub.handlers.set(event, handler) },
        off: (event: string) => { hub.handlers.delete(event) },
        onreconnecting: () => {},
        onreconnected: () => {},
        onclose: () => {},
        start: async () => {},
        stop: async () => {},
      }
    }
  },
}))

import { useSignalR, type UseSignalRReturn } from '../useSignalR'

const refresh = () => {}

function Page({ on }: Pick<UseSignalRReturn, 'on'>) {
  useEffect(() => on('InventoryUpdated', refresh), [on])
  return null
}

function App({ showPage }: { showPage: boolean }) {
  const { on } = useSignalR()
  return showPage ? <Page on={on} /> : null
}

describe('useSignalR', () => {
  // A child's effect runs before its parent's, so the page subscribes before the connection exists.
  it('delivers events to a page rendered together with the connection', async () => {
    const { rerender } = render(<App showPage />)
    await act(async () => {})
    expect(hub.handlers.get('InventoryUpdated')).toBe(refresh)

    rerender(<App showPage={false} />)
    expect(hub.handlers.size).toBe(0)
  })
})
