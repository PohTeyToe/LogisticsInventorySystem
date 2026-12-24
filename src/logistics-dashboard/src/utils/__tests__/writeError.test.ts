import { describe, it, expect } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'
import { describeWriteError } from '../writeError'

const REFUSED = 'Not recorded. Check the item, quantity and notes, then try again.'
const UNCONFIRMED = 'Could not confirm the movement. Check the movement history before trying again.'

const reply = (status: number, data: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, { status, data } as AxiosResponse)

describe('describeWriteError', () => {
  it.each(['', undefined, { error: 'Synthetic' }])('does not blame the entry for a 429 without a plain reason: %j', (data) => {
    expect(describeWriteError(reply(429, data), REFUSED, UNCONFIRMED)).toBe('Not accepted. Too many requests. Wait before trying again.')
  })

  it.each([
    [400, 'Insufficient stock. Available: 5, Requested: 6'],
    [409, 'Changed by someone else'],
    [429, 'Synthetic limit reason'],
  ])('shows the reason given with a %i', (status, reason) => {
    expect(describeWriteError(reply(status, reason), REFUSED, UNCONFIRMED)).toBe(reason)
  })

  it.each([[400, ''], [400, {}], [400, { error: 'Synthetic' }], [404, ''], [409, undefined]])(
    'keeps the advice for a %i without a plain reason', (status, data) => {
      expect(describeWriteError(reply(status, data), REFUSED, UNCONFIRMED)).toBe(REFUSED)
    },
  )

  it.each([
    ['a 500', reply(500, '')],
    ['a 503 with text', reply(503, 'Too many requests')],
    ['an unexpected fault', reply(400, { error: { message: 'Synthetic' } })],
    ['a missing response', new AxiosError('Network Error', AxiosError.ERR_NETWORK)],
    ['another error', new Error('Synthetic')],
  ])('says that the write is unconfirmed after %s', (_kind, error) => {
    expect(describeWriteError(error, REFUSED, UNCONFIRMED)).toBe(UNCONFIRMED)
  })
})
