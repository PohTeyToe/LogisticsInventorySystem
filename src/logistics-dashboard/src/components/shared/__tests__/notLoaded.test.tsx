import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { PageNotLoaded } from '../../../lib/pageNotLoaded'
import ErrorBoundary from '../ErrorBoundary'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('loads the app again for a page that did not arrive, once there is a connection', async () => {
  const reload = vi.fn()
  vi.stubGlobal('location', { href: 'http://localhost/suppliers', reload })
  const ask = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
  vi.stubGlobal('fetch', ask)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const Page = () => { throw new PageNotLoaded() }
  render(<ErrorBoundary><Page /></ErrorBoundary>)

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText(/There is still no connection/)).toBeInTheDocument()
  expect(reload).not.toHaveBeenCalled()

  ask.mockResolvedValue({ status: 200 })
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
})
