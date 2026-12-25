import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import client from '../../api/client'
import CsvImport from '../CsvImport'

// The real client with a synthetic reply, as the API sends it when it accepts no row.
const REASON = 'Missing required column: UnitPrice'
client.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
  const data = { SuccessCount: 0, ErrorCount: 1, Errors: [{ Row: 1, Field: 'File', Message: REASON }] }
  const response = { status: 422, statusText: '', headers: {}, config, data }
  if (config.validateStatus?.(422)) return response
  throw new AxiosError('Request failed with status code 422', undefined, config, undefined, response)
}

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([/^Validate/, /^Import/])('says why a CSV file was refused: %s', async (button) => {
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}><MemoryRouter><CsvImport /></MemoryRouter></QueryClientProvider>,
  )
  const file = new File(['SKU,Name,Quantity\n'], 'stock.csv', { type: 'text/csv' })
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: button }))
  expect(await screen.findByText(new RegExp(REASON))).toBeInTheDocument()
})
