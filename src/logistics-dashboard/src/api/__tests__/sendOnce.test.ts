import { describe, expect, it, vi } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'
import { sendOnce } from '../sendOnce'

const lost = new AxiosError('Network Error', AxiosError.ERR_NETWORK)
const refused = (status: number) => new AxiosError('Refused', undefined, undefined, undefined, { status, data: 'No.' } as AxiosResponse)

describe('A numbered write', () => {
  it('has a number of its own', async () => {
    const numbers = await Promise.all([sendOnce(async (id) => id), sendOnce(async (id) => id)])
    expect(new Set(numbers).size).toBe(2)
    expect(numbers[0]).toMatch(/^[0-9a-f]{32}$/)
  })

  it('goes out once more, with the same number, when no answer comes', async () => {
    const send = vi.fn(async (id: string) => { if (send.mock.calls.length === 1) throw lost; return id })
    const id = await sendOnce(send)
    expect(send.mock.calls).toEqual([[id], [id]])
  })

  it('is not repeated when the server has refused it', async () => {
    const send = vi.fn(async () => { throw refused(400) })
    await expect(sendOnce(send)).rejects.toMatchObject({ response: { status: 400 } })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a refusal, which says that the first one did not arrive either', refused(400), 400],
    ['too many requests, which says nothing about the first one', refused(429), undefined],
    ['no sign-in, which says nothing about it', refused(401), undefined],
    ['no answer again', lost, undefined],
  ])('ends with what is known: %s', async (_, second, status) => {
    const send = vi.fn(async () => { throw send.mock.calls.length === 1 ? lost : second })
    const error = await sendOnce(send).then(() => undefined, (e: AxiosError) => e)
    expect(error!.response?.status).toBe(status)
  })
})
