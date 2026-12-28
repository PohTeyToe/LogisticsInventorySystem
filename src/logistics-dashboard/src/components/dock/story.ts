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
    const preview = load.lines.map(
      (_, j) => new Map(load.lines.slice(0, j + 1).map(({ i, n }) => [i.sku, i.quantity + n])),
    )
    rounds.push({
      duration: 6.8,
      play: (t) => ({
        kind: 'twice',
        t,
        tag: 'What if',
        spotlight: masks.i,
        quantities: preview[preview.filter((_, j) => t >= landing(preview.length, j)).length - 1],
        title:
          t < 2.45
            ? 'Order all ' + m.belt.length + '?'
            : t < 4.2
              ? 'Masks twice!'
              : '$' + cost.toLocaleString('en-US') + ' extra.',
        note:
          t < 2.45
            ? contents(load) + '.'
            : t < 4.2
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
    const others = m.belt.filter((g) => g !== i)
    const otherFalls = past.events.some((e) => {
      const g = m.index.get(e.sku)
      return (
        g &&
        g !== i &&
        e.before != null &&
        e.after != null &&
        e.before > g.reorderLevel &&
        e.after <= g.reorderLevel
      )
    })
    const onlyFall = !otherFalls && fall.before! > i.reorderLevel && fall.after! <= i.reorderLevel
    const alreadyLow =
      others.length === 3 &&
      others.every((g) => {
        const counts = past.events.filter((e) => e.sku === g.sku).flatMap((e) => [e.before, e.after])
        return counts.every((q) => q === null || q <= g.reorderLevel)
      })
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
                : mix(fall.pos, 1, ramp(8.95, 10.6, t))
        return {
          kind: 'then',
          t,
          spotlight: i,
          position,
          quantities: countAt(position),
          transfer: t < 5.45 ? arrival.delta! : fall.delta!,
          tag: t < 2.3 ? 'Two weeks ago' : t < 5.65 ? arrived : t < 8.95 ? left : 'Back to today',
          title:
            t < 4.25
              ? 'Power switches'
              : t < 6.35
                ? '+' + arrival.delta + ' in.'
                : '−' + Math.abs(fall.delta!) + ' out.',
          note:
            t < 2.3
              ? 'Where did they go?'
              : t < 4.25
                ? arrival.before + ' on the shelf before delivery.'
                : t < 6.35
                  ? arrival.after + ' switches on the shelf.'
                  : fall.after +
                    ' left. ' +
                    (onlyFall && t >= 8.95
                      ? 'Only switches fell below the line.'
                      : alreadyLow
                        ? 'The other three were low at first count.'
                        : 'That was the count that day.'),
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
        const removed = Math.round(taken * ramp(0.85, 3.25, t))
        return {
          kind: 'take',
          t,
          spotlight: spare,
          tag: 'What if',
          title: t < 3.25 ? 'Take ' + taken + '?' : m.belt.length + 1 + ' low.',
          note:
            t < 3.25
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
