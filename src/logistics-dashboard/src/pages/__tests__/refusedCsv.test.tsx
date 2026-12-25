import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import client from '../../api/client'
import CsvImport from '../CsvImport'

// The real client with a synthetic reply, as the API sends it when it accepts no row.
const REASON = 'Missing required column: UnitPrice'
const TOO_LONG = 'The file has more than 2,000 rows. Split it into smaller files.'
let refused: string | undefined
const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
  if (refused) {
    throw new AxiosError('Request failed with status code 400', undefined, config, undefined,
      { status: 400, statusText: '', headers: {}, config, data: refused })
  }
  const data = { SuccessCount: 0, ErrorCount: 1, Errors: [{ Row: 1, Field: 'File', Message: REASON }] }
  const response = { status: 422, statusText: '', headers: {}, config, data }
  if (config.validateStatus?.(422)) return response
  throw new AxiosError('Request failed with status code 422', undefined, config, undefined, response)
})
client.defaults.adapter = adapter

beforeEach(() => {
  refused = undefined
  adapter.mockClear()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function choose(file: File) {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter><CsvImport /></MemoryRouter></QueryClientProvider>,
  )
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } })
}

it.each([/^Validate/, /^Import/])('says why a CSV file was refused: %s', async (button) => {
  choose(new File(['SKU,Name,Quantity\n'], 'stock.csv'))
  fireEvent.click(screen.getByRole('button', { name: button }))
  expect(await screen.findByText(new RegExp(REASON))).toBeInTheDocument()
})

it.each([/^Validate/, /^Import/])('says that a CSV file has too many rows: %s', async (button) => {
  refused = TOO_LONG
  choose(new File(['SKU,Name,Quantity\n'], 'stock.csv'))
  fireEvent.click(screen.getByRole('button', { name: button }))
  expect(await screen.findByRole('alert')).toHaveTextContent(TOO_LONG)
})

it('refuses a CSV file that is too large without sending it', () => {
  choose(new File(['x'.repeat(1_000_001)], 'stock.csv'))
  expect(screen.getByRole('alert')).toHaveTextContent('stock.csv is larger than 1 MB. Split it into smaller files.')
  expect(screen.queryByRole('button', { name: /^(Validate|Import)/ })).not.toBeInTheDocument()
  expect(adapter).not.toHaveBeenCalled()
})
