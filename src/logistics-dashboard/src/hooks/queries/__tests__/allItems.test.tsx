import { expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const replies = vi.hoisted(() => [] as (() => void)[])
vi.mock('../../../api/client', () => ({
  default: {
    get: () => new Promise((resolve) => {
      replies.push(() => resolve({ data: { items: [{ id: 1 }], totalCount: 1, page: 1, pageSize: 100, totalPages: 1 } }))
    }),
  },
}))

import { useAllInventoryItems } from '../useInventoryQueries'

function Building({ name }: { name: string }) {
  const { data } = useAllInventoryItems()
  return <p>{name}: {data ? `${data.rows.length} loaded` : 'loading'}</p>
}

// The read of the first one stops when it closes. The second one must not wait for it forever.
it('loads the stock when another building is opened during the first read', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const show = (name: string) => <QueryClientProvider client={client}><Building key={name} name={name} /></QueryClientProvider>
  const { rerender } = render(show('North'))
  rerender(show('South'))
  for (let i = 0; i < 3; i++) await act(async () => { replies.splice(0).forEach((reply) => reply()); await new Promise((next) => setTimeout(next, 10)) })
  expect(await screen.findByText('South: 1 loaded')).toBeInTheDocument()
})
