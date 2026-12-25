import { lazy, Suspense } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, cleanup, render, screen, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'

vi.mock('../../../api/client', () => ({
  default: { get: async () => ({ data: [] }) },
}))
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: null, logout: () => {} }) }))

import Header from '../Header'
import Layout from '../Layout'

let crossBreakpoint: (() => void) | undefined

beforeEach(() => {
  // jsdom may not implement modal dialogs. These copy the parts of the real ones used here: focus moves in on
  // open and back to the opener on close, then 'close' fires. The browser runs the same close for Escape.
  let opener: Element | null = null
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    opener = document.activeElement
    this.open = true
    this.querySelector<HTMLElement>('button, a')?.focus()
  }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return
    this.open = false
    if (opener instanceof HTMLElement) opener.focus()
    this.dispatchEvent(new Event('close'))
  }
  crossBreakpoint = undefined
  vi.stubGlobal('matchMedia', (query: string) => ({
    addEventListener: (type: string, listener: () => void) => {
      if (query === '(max-width: 1024px)' && type === 'change') crossBreakpoint = listener
    },
    removeEventListener: () => { crossBreakpoint = undefined },
  }))
})

// Like the real pages, this passes Header nothing about the menu.
function Page({ title }: { title: string }) {
  const navigate = useNavigate()
  return (
    <>
      <Header title={title} />
      <button onClick={() => navigate(-1)}>Browser back</button>
    </>
  )
}

const StillDownloading = lazy(() => new Promise<never>(() => {}))

function openMenu() {
  render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/reports', '/inventory']}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/reports" element={<Page title="Reports page" />} />
          <Route path="/inventory" element={<Suspense><Page title="Inventory page" /></Suspense>} />
          <Route path="/categories" element={<Suspense><StillDownloading /></Suspense>} />
        </Route>
      </Routes>
    </MemoryRouter></QueryClientProvider>,
  )
  // Like Safari, fireEvent does not focus the button it clicks.
  fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
  return screen.getByRole<HTMLDialogElement>('dialog', { name: 'Menu' })
}

const expectClosed = () => expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument()
const mainArea = () => document.getElementById('main-content')

describe('Mobile menu', () => {
  it('opens from a page that knows nothing about it and takes focus', () => {
    const menu = within(openMenu())
    expect(menu.getByRole('link', { name: 'Suppliers' })).toBeInTheDocument()
    expect(menu.getByRole('button', { name: 'Close menu' })).toHaveFocus()
  })

  it.each<[string, (menu: HTMLDialogElement) => void]>([
    ['its close button', (menu) => fireEvent.click(within(menu).getByRole('button', { name: 'Close menu' }))],
    ['the backdrop', (menu) => fireEvent.click(menu)],
    ['the browser, as Escape does', (menu) => act(() => menu.close())],
  ])('closed by %s, gives focus back to the menu button', (_how, close) => {
    close(openMenu())
    expectClosed()
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus()
  })

  it('stays open for a click inside it that is not on a link', () => {
    const menu = openMenu()
    fireEvent.click(within(menu).getByText('Procurement'))
    expect(menu).toBeInTheDocument()
  })

  it('closes when a link opens a page and puts focus on that page', async () => {
    const menu = openMenu()
    await userEvent.click(within(menu).getByRole('link', { name: 'Reports' }))
    expect(screen.getByRole('heading', { name: 'Reports page' })).toBeInTheDocument()
    expectClosed()
    expect(mainArea()).toHaveFocus()
  })

  it('closes at once when the page a link opens is still downloading', async () => {
    const menu = openMenu()
    await userEvent.click(within(menu).getByRole('link', { name: 'Categories' }))
    expect(screen.getByRole('heading', { name: 'Inventory page' })).toBeInTheDocument()
    expectClosed()
    expect(mainArea()).toHaveFocus()
  })

  it('closes when the page changes some other way', async () => {
    openMenu()
    fireEvent.click(screen.getByText('Browser back'))
    expect(await screen.findByText('Reports page')).toBeInTheDocument()
    expectClosed()
    expect(mainArea()).toHaveFocus()
  })

  it('closes when the window becomes wide enough for the sidebar', () => {
    openMenu()
    act(() => crossBreakpoint?.())
    expectClosed()
    expect(mainArea()).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Suppliers' })).toBeInTheDocument()
  })
})

describe('Header', () => {
  it('offers the search of Layout on every page, and no box that does nothing outside it', () => {
    openMenu().close()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(screen.getByPlaceholderText('Search pages and items...')).toBeInTheDocument()
    cleanup()

    render(<MemoryRouter><Header title="Alone" /></MemoryRouter>)
    expect(screen.getAllByRole('button').map((button) => button.title)).toEqual(['Settings'])
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})
