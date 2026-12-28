import { amount, low, type Good, type Load, type Manifest } from './stock'
import { dayName, type Past } from './past'

export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(n, max))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function ramp(from: number, to: number, time: number) {
  const t = clamp((time - from) / (to - from))
  return t * t * (3 - 2 * t)
}
export type Caption = { title: string; note: string; tag?: string }
export type Shot = Caption & {
  kind: 'today' | 'twice' | 'then' | 'take' | 'truck'
  t: number
  spotlight?: Good
  position?: number
  transfer?: number
  quantities?: Map<string, number | null>
}
export const contents = (load: Load) =>
  load.lines.map(({ i, n }) => n + ' ' + i.name.toLowerCase()).join(', ')

export function answer(m: Manifest, load = m.loads[0]): Caption {
  const sending = m.loads.some((o) => o.id < 0)
  const title = m.belt.length
    ? m.belt.length +
      ' low. ' +
      (m.missing.length ? 'Order ' + m.missing.length + '.' : sending ? 'Sending…' : 'Covered.')
    : 'All stocked.'
  return {
    title,
    note: load ? contents(load) + (load.id < 0 ? ' queued.' : ' on order.') : 'No deliveries due.',
  }
}

// Each parcel lands before its new count appears. Long manifests travel in overlapping waves.
export const departure = (n: number, j: number) => 0.12 + j * Math.min(0.38, 1.6 / Math.max(1, n - 1))
export const landing = (n: number, j: number) => departure(n, j) + 0.72
export const unloaded = (load: Load) => landing(load.lines.length, load.lines.length - 1) + 0.27

/** Reuse a snapshot while the playhead moves between entries. */
function playback(m: Manifest, past: Past) {
  const stops = [0, ...new Set(past.events.map((e) => e.pos)), 1]
  let last = -1
  let quantities = new Map<string, number | null>()
  return (pos: number) => {
    let index = stops.length - 1
    while (index > 0 && stops[index] > pos) index--
    if (index !== last) {
      quantities = new Map(m.goods.map((g) => [g.sku, past.count(g.sku, pos, g.quantity)]))
      last = index
    }
    return quantities
  }
}

/** Build the cast once per stock change. Frames have no path to a write. */
export function reel(m: Manifest, past: Past) {
  const load = m.loads[0]
  const masks = load?.lines.find(
    ({ i, n }) => i.key === 'PPE-RSP' && low(i) && n + i.quantity > i.reorderLevel,
  )
  const fall = past.events.find(
    (e) => m.index.get(e.sku)?.key === 'RLY' && e.delta && e.delta < 0 && e.before != null && e.after != null,
  )
  const arrival =
    fall &&
    past.events.find(
      (e) =>
        e.sku === fall.sku &&
        e.at < fall.at &&
        e.delta &&
        e.delta > 0 &&
        e.after === fall.before &&
        e.before != null,
    )
  const spare = m.goods.find((i) => i.key === 'LBL' && !low(i)) ?? m.goods.find((i) => !low(i) && !i.incoming)
  const restock = m.missing.slice(0, 3)
  const rounds: { duration: number; play: (t: number) => Shot }[] = []
  const today = answer(m)
  rounds.push({
    duration: 4.8,
    play: (t) => ({
      kind: 'today',
      t,
      ...today,
      note: t < 1.65 && m.belt.length ? 'The dashed line marks low stock.' : today.note,
    }),
  })
  if (masks && m.missing.length) {
    const cost = masks.n * masks.i.unitPrice
    // The first delivery is already on the shelves. The crane carries ONLY the duplicate.
    const received = new Map(load.lines.map(({ i, n }) => [i.sku, i.quantity + n]))
    rounds.push({
      duration: 6.8,
      play: (t) => ({
        kind: 'twice',
        t,
        tag: 'What if',
        spotlight: masks.i,
        quantities: received,
        title:
          t < 1.9
            ? 'Order all ' + m.belt.length + '?'
            : t < 4
              ? 'Masks twice!'
              : '$' + cost.toLocaleString('en-US') + ' extra.',
        note:
          t < 1.9
            ? masks.n + ' masks due. Another ' + masks.n + '?'
            : t < 4
              ? 'No room for the second load.'
              : masks.n + ' extra boxes land on the dock.',
      }),
    })
  }
  if (fall && arrival) {
    const i = m.index.get(fall.sku)!
    const arrived = dayName(arrival.at),
      left = dayName(fall.at)
    const before = Math.max(0, arrival.pos - 0.00001)
    const countAt = playback(m, past)
    rounds.push({
      duration: 10.6,
      play: (t) => {
        const position =
          t < 2.3
            ? mix(1, before, ramp(0.6, 2.3, t))
            : t < 4.25
              ? before
              : t < 6.35
                ? mix(arrival.pos, fall.pos - 0.00001, ramp(5, 6.25, t))
                : mix(fall.pos, 1, ramp(8.12, 10.6, t))
        return {
          kind: 'then',
          t,
          spotlight: i,
          position,
          quantities: countAt(position),
          transfer: t < 5.45 ? arrival.delta! : fall.delta!,
          tag: t < 2.3 ? 'Two weeks ago' : t < 6.35 ? arrived : t < 8.12 ? left : 'Back to today',
          title:
            t < 4.25
              ? 'Power switches'
              : t < 6.35
                ? '+' + arrival.delta + ' in.'
                : t < 8.12
                  ? '−' + Math.abs(fall.delta!) + ' out.'
                  : fall.after + ' left.',
          note:
            t < 2.3
              ? 'Where did they go?'
              : t < 4.25
                ? arrival.before + ' on the shelf.'
                : t < 6.35
                  ? arrival.after + ' switches on the shelf.'
                  : t < 8.12
                    ? fall.after + ' switches left.'
                    : arrival.before +
                      ' + ' +
                      arrival.delta +
                      ' − ' +
                      Math.abs(fall.delta!) +
                      ' = ' +
                      fall.after +
                      ' switches.',
        }
      },
    })
  }
  if (spare) {
    const end = Math.max(0, spare.reorderLevel - 1)
    const taken = spare.quantity - end
    rounds.push({
      duration: 5.3,
      play: (t) => {
        const removed = Math.round(taken * ramp(0.9, 3.92, t))
        return {
          kind: 'take',
          t,
          spotlight: spare,
          tag: 'What if',
          title: t < 3.85 ? 'Take ' + taken + '?' : m.belt.length + 1 + ' low.',
          note:
            t < 3.85
              ? spare.name + ' drop from ' + spare.quantity + ' to ' + end + '.'
              : spare.name + ' join the belt.',
          quantities: new Map([[spare.sku, spare.quantity - removed]]),
        }
      },
    })
  }
  if (restock.length) {
    const quantities = new Map(restock.map((i) => [i.sku, i.quantity + i.incoming + amount(i)]))
    rounds.push({
      duration: 5.9,
      play: (t) => ({
        kind: 'truck',
        t,
        tag: 'What if',
        title: t < 2.6 ? 'Truck’s here!' : restock.length + ' refilled.',
        note: t < 2.6 ? 'The order arrives together.' : 'These stacks clear their lines together.',
        quantities: t < 2.6 ? undefined : quantities,
      }),
    })
  }
  const duration = rounds.reduce((n, r) => n + r.duration, 0)
  const at = (time: number): Shot => {
    let t = time % duration
    for (const round of rounds) {
      if (t < round.duration) return round.play(t)
      t -= round.duration
    }
    return rounds[0].play(0)
  }
  return Object.assign(at, {
    duration,
    still: (index: number) => {
      const shot = rounds[index % rounds.length]
      return shot.play(shot.duration - 1)
    },
  })
}
