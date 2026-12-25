import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'
import client from '../client'
import { getTotalValue } from '../reports'
import { reportKeys } from '../../hooks/queries/useReportQueries'
import { createQueryClient } from '../../lib/queryClient'

const queryClient = createQueryClient()

// Synthetic API: answers with each status in turn, then keeps repeating the last one. 0 means that no answer arrives.
const REPLY_MS = 10
let statuses: number[]
let sent: string[]
let thrown: AxiosError | undefined
let rejections: unknown[]

client.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
  const status = statuses[Math.min(sent.length, statuses.length - 1)]
  sent.push(`${config.method} ${config.url}`)
  await new Promise((resolve) => setTimeout(resolve, REPLY_MS))
  const response = { status, statusText: '', headers: {}, config, data: { TotalValue: 5 } }
  if (status === 200) return response
  thrown = new AxiosError(`Synthetic ${status}`, undefined, config, undefined, status ? response : undefined)
  throw thrown
}

const send = (config: AxiosRequestConfig) => {
  client.request(config).catch((error) => { rejections.push(error) })
}

function expectOriginalError() {
  expect(rejections).toHaveLength(1)
  expect(rejections[0]).toBe(thrown)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: vi.fn() })
  sent = []
  thrown = undefined
  rejections = []
})

afterEach(() => {
  queryClient.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each(['get', 'post', 'put', 'patch', 'delete'])('sends a rate limited %s once and passes on the error at once', async (method) => {
  statuses = [429]
  send({ method, url: '/api/inventory/1' })

  await vi.advanceTimersByTimeAsync(REPLY_MS)
  expectOriginalError()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(sent).toEqual([`${method} /api/inventory/1`])
})

describe('a rate limited query through the app query client', () => {
  const read = 'get /api/report/total-value'
  const openPage = () => {
    const observer = new QueryObserver(queryClient, { queryKey: reportKeys.totalValue(), queryFn: getTotalValue })
    return { observer, leavePage: observer.subscribe(() => {}) }
  }

  it('shows the answer to its retry', async () => {
    statuses = [429, 200]
    const { observer } = openPage()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent).toEqual([read, read])
    expect(observer.getCurrentResult().data).toEqual({ totalValue: 5 })
  })

  it('fails after one retry', async () => {
    statuses = [429]
    const { observer } = openPage()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent).toEqual([read, read])
    expect(observer.getCurrentResult().error).toBe(thrown)
  })

  it('does not retry once the page is left', async () => {
    statuses = [429]
    const { leavePage } = openPage()

    await vi.advanceTimersByTimeAsync(500)
    leavePage()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sent).toEqual([read])
  })
})

it('reports a read aborted before its answer as canceled', async () => {
  statuses = [429]
  const controller = new AbortController()
  send({ url: '/api/inventory', signal: controller.signal })

  await vi.advanceTimersByTimeAsync(REPLY_MS / 2)
  controller.abort()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(sent).toHaveLength(1)
  expect(rejections).toEqual([expect.objectContaining({ code: AxiosError.ERR_CANCELED })])
})

it('still clears the token and opens the sign-in page on a 401', async () => {
  vi.stubGlobal('location', { href: '' })
  statuses = [401]
  send({ url: '/api/inventory' })

  await vi.advanceTimersByTimeAsync(60_000)
  expect(sent).toHaveLength(1)
  expect(localStorage.removeItem).toHaveBeenCalledWith('auth_token')
  expect(window.location.href).toBe('/login?ended')
  expectOriginalError()
})

it.each([400, 409, 500, 503, 0])('passes on a failed read once (status %i)', async (status) => {
  statuses = [status]
  send({ url: '/api/inventory' })

  await vi.advanceTimersByTimeAsync(60_000)
  expect(sent).toHaveLength(1)
  expectOriginalError()
})
