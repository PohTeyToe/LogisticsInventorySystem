import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

/** The app reads once, while it loads, whether it shows the live server or the browser copy. So every tab gets its own modules. */
const IN_BROWSER = 'logistics-in-browser'
const post = vi.fn()

async function openTab() {
  vi.resetModules()
  vi.doMock('../../api/client', () => ({ default: { post } }))
  const { AuthProvider } = await import('../AuthContext')
  const { useAuth } = await import('../../hooks/useAuth')
  function Who() {
    const { user, startGuest, register } = useAuth()
    return (
      <>
        <p>{user?.fullName ?? 'nobody'}</p>
        <button onClick={() => void startGuest()}>guest</button>
        <button onClick={() => void register('ann@example.test', 'secret', 'Ann')}>register</button>
      </>
    )
  }
  return render(<AuthProvider><Who /></AuthProvider>)
}
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
const at = (pathname: string) => { const reload = vi.fn(); vi.stubGlobal('location', { pathname, reload }); return reload }
/** What the browser tells this tab when another one has written. */
const elsewhere = (key: string, newValue: string | null) => act(async () => {
  if (newValue === null) localStorage.removeItem(key)
  else localStorage.setItem(key, newValue)
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
})

beforeEach(() => {
  localStorage.clear()
  vi.stubEnv('VITE_DEMO', 'true')
  post.mockReset().mockImplementation(async (url: string) => ({
    data: url.endsWith('guest') ? { token: 'guest-token', tenantId: 7 } : { token: 'ann-token', refreshToken: 'r', email: 'ann@example.test', fullName: 'Ann', tenantId: 8 },
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.doUnmock('../../api/client') })

describe('one tab on the live server, another on the browser copy', () => {
  it('never puts the name of an account on the sample data', async () => {
    localStorage.setItem(IN_BROWSER, 'yes')
    const reload = at('/')
    const tab = await openTab()
    await click('guest')
    // Someone signs in to the live server in a tab that was open before.
    await elsewhere('auth_token', 'ann-token')
    await elsewhere('auth_user', JSON.stringify({ email: 'ann@example.test', fullName: 'Ann', tenantId: 8 }))
    expect(screen.getByText('Guest')).toBeInTheDocument()
    tab.unmount()
    await openTab()
    expect(screen.getByText('Guest')).toBeInTheDocument()
    expect(localStorage.getItem('auth_token')).toBe('ann-token')
    expect(reload).not.toHaveBeenCalled()
  })

  it('follows another tab to the browser copy, and back', async () => {
    const reload = at('/inventory')
    const tab = await openTab()
    await click('guest')
    await elsewhere(IN_BROWSER, 'yes')
    expect(reload).toHaveBeenCalledTimes(1)
    tab.unmount()
    await openTab()
    await elsewhere(IN_BROWSER, null)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('leaves a half-filled registration alone, and stays on the live server once it is sent', async () => {
    const reload = at('/register')
    await openTab()
    await elsewhere(IN_BROWSER, 'yes')
    expect(reload).not.toHaveBeenCalled()
    await click('register')
    expect(screen.getByText('Ann')).toBeInTheDocument()
    expect(localStorage.getItem(IN_BROWSER)).toBeNull()
  })
})
