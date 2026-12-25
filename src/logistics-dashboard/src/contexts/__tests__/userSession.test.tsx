import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { useQuery } from '@tanstack/react-query'
import { AuthContext, type AuthContextType } from '../authContextDef'
import UserSession from '../UserSession'

vi.mock('../SignalRContext', () => ({ SignalRProvider: ({ children }: { children: React.ReactNode }) => children }))

function List({ owner }: { owner: string }) {
  const { data } = useQuery({ queryKey: ['inventory'], queryFn: async () => `items of ${owner}` })
  return <p>{data ?? 'loading'}</p>
}

const tab = (owner: string) => (
  <AuthContext.Provider value={{ user: { email: owner } } as AuthContextType}>
    <UserSession><List owner={owner} /></UserSession>
  </AuthContext.Provider>
)

it('does not show the next user what the last one had loaded', async () => {
  const { rerender } = render(tab('a@example.test'))
  await screen.findByText('items of a@example.test')
  rerender(tab('b@example.test'))
  expect(screen.getByText('loading')).toBeInTheDocument()
  expect(await screen.findByText('items of b@example.test')).toBeInTheDocument()
})
