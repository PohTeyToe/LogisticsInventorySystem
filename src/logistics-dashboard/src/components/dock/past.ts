import type { Stock } from './stock'

const day = 86400000
const monthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export const dayName = (at: number) => monthDay.format(at)
export const utc = (s: string) => Date.parse(/Z|[+-]\d\d:\d\d$/.test(s) ? s : s + 'Z')

export interface Entry {
  sku: string
  at: number
  pos: number
  reason: string
  delta: number | null
  set?: number
  before: number | null
  after: number | null
}

/** A count fixes the amount AFTER it. Only an earlier count or an explicit discrepancy can prove what came before. */
export function past({ items, movements, today }: Stock) {
  const start = today - 14 * day
  const events: Entry[] = []
  const bySku = new Map<string, Entry[]>()
  const undone = new Set(
    movements.flatMap((m) => {
      const rev = /^Undone: movement (\d+)$/.exec(m.reason ?? '')
      return rev ? [m.id, Number(rev[1])] : []
    }),
  )
  for (const i of items) {
    const own: Entry[] = []
    const moves = movements
      .filter((m) => m.itemSku === i.sku && !undone.has(m.id) && utc(m.timestamp) >= start)
      .sort((a, b) => utc(a.timestamp) - utc(b.timestamp) || a.id - b.id)
    for (const m of moves) {
      const at = utc(m.timestamp)
      let e = own.at(-1)
      if (!e || e.at !== at || m.type === 'ADJUSTMENT' || e.set != null) {
        e = {
          sku: i.sku,
          at,
          pos: Math.min(0.999, (at - start) / (today - start)),
          reason: m.reason || '',
          delta: 0,
          before: null,
          after: null,
        }
        own.push(e)
      }
      if (m.type === 'ADJUSTMENT') {
        e.set = m.quantity
        const more = /(\d+) more than recorded/.exec(e.reason)
        const lost = /(\d+) (?:damaged rolls|spools damaged|gaskets degraded)/.exec(e.reason)
        e.delta = more ? Number(more[1]) : lost ? -Number(lost[1]) : null
      } else e.delta = (e.delta ?? 0) + (m.type === 'IN' ? m.quantity : -m.quantity)
    }
    let q: number | null = i.quantity
    for (let j = own.length - 1; j >= 0; j--) {
      const e = own[j]
      e.after = e.set ?? q
      if (e.set != null && e.delta === null) {
        const prior = own
          .slice(0, j)
          .reverse()
          .find((x) => x.set != null)
        if (prior)
          e.delta =
            e.set - own.slice(own.indexOf(prior) + 1, j).reduce((n, x) => n + (x.delta ?? 0), prior.set!)
      }
      q = e.after === null || e.delta === null ? null : e.after - e.delta
      e.before = q !== null && q < 0 ? null : q
    }
    events.push(...own)
    bySku.set(i.sku, own)
  }
  events.sort((a, b) => a.at - b.at)
  const count = (sku: string, position: number, now: number) => {
    const next = bySku.get(sku)?.find((e) => e.pos > position)
    return next ? next.before : now
  }
  return { start, events, count }
}
export type Past = ReturnType<typeof past>
