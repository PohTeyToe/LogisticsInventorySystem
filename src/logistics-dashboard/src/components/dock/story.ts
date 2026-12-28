import { amount, low, type Good, type Manifest } from './stock'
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
  quantities?: Map<string, number | null>
}

export function answer(m: Manifest, load = m.loads[0]): Caption {
  const first = load?.lines[0]
  const title = m.belt.length
    ? m.belt.length + ' low. ' + (m.missing.length ? 'Order ' + m.missing.length + '.' : 'Covered.')
    : 'All stocked.'
  const note = !first
    ? 'No deliveries due.'
    : first.i.key === 'PPE-RSP'
      ? first.n + ' boxes of masks already ordered.'
      : first.n + ' ' + first.i.name.toLowerCase() + ' on order.'
  return { title, note }
}

/** Build the cast once per stock change. Frames have no path to a write. */
export function reel(m: Manifest, past: Past) {
  const first = m.loads[0]?.lines[0]
  const masks =
    first?.i.key === 'PPE-RSP' && low(first.i) && first.n + first.i.quantity > first.i.reorderLevel
      ? first
      : null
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
  const crossings = new Set(
    past.events
      .filter((e) => {
        const i = m.index.get(e.sku)
        return (
          i && e.before !== null && e.after !== null && e.before > i.reorderLevel && e.after <= i.reorderLevel
        )
      })
      .map((e) => e.sku),
  )
  const spare = m.goods.find((i) => i.key === 'LBL' && !low(i)) ?? m.goods.find((i) => !low(i) && !i.incoming)
  const restock = m.missing.slice(0, 3)
  const rounds: { duration: number; play: (t: number) => Shot }[] = []
  const today = answer(m)
  rounds.push({
    duration: 5.8,
    play: (t) => ({
      kind: 'today',
      t,
      ...today,
      note: t < 2.1 && m.belt.length ? 'The dashed line marks low stock.' : today.note,
    }),
  })
  if (masks && m.missing.length) {
    const cost = masks.n * masks.i.unitPrice
    rounds.push({
      duration: 7,
      play: (t) => ({
        kind: 'twice',
        t,
        tag: 'What if',
        spotlight: masks.i,
        title:
          t < 2.4
            ? 'Order all ' + m.belt.length + '?'
            : t < 4
              ? 'Masks twice!'
              : '$' + cost.toLocaleString('en-US') + ' extra.',
        note:
          t < 2.4
            ? 'The crane brings the first load.'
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
    rounds.push({
      duration: 8,
      play: (t) => {
        const before = arrival.pos - 0.00001
        const position =
          t < 1.4
            ? mix(1, before, ramp(0, 1.4, t))
            : t < 2.7
              ? before
              : t < 4.9
                ? mix(arrival.pos, fall.pos - 0.00001, ramp(3, 4.9, t))
                : fall.pos
        const quantities = new Map(m.goods.map((g) => [g.sku, past.count(g.sku, position, g.quantity)]))
        const date = t < 4.9 ? arrived : left
        return {
          kind: 'then',
          t,
          spotlight: i,
          position,
          quantities,
          tag: t < 1.4 ? 'In the last two weeks' : date,
          title:
            t < 2.7
              ? 'Power switches'
              : t < 4.9
                ? '+' + arrival.delta + ' in.'
                : '−' + Math.abs(fall.delta!) + ' out.',
          note:
            t < 1.4
              ? 'Where did they go?'
              : t < 2.7
                ? arrival.before + ' on the shelf before delivery.'
                : t < 4.9
                  ? arrival.after + ' switches on the shelf.'
                  : fall.after +
                    ' left. ' +
                    (crossings.size === 1 && crossings.has(fall.sku)
                      ? 'Only switches crossed the line.'
                      : 'That was the count that day.'),
        }
      },
    })
  }
  if (spare) {
    const taken = spare.quantity - spare.reorderLevel
    rounds.push({
      duration: 6,
      play: (t) => {
        const removed = Math.round(taken * ramp(1.2, 3.35, t))
        return {
          kind: 'take',
          t,
          spotlight: spare,
          tag: 'What if',
          title: t < 3.35 ? 'Take ' + taken + '?' : m.belt.length + 1 + ' low.',
          note:
            t < 3.35
              ? spare.name + ' drop from ' + spare.quantity + ' to ' + spare.reorderLevel + '.'
              : spare.name + ' reach the line and join the belt.',
          quantities: new Map([[spare.sku, spare.quantity - removed]]),
        }
      },
    })
  }
  if (restock.length) {
    rounds.push({
      duration: 6.6,
      play: (t) => ({
        kind: 'truck',
        t,
        tag: 'What if',
        title: t < 2.6 ? 'Truck’s here!' : restock.length + ' refilled.',
        note: t < 2.6 ? 'The order arrives together.' : 'These stacks clear their lines together.',
        quantities:
          t < 2.6 ? undefined : new Map(restock.map((i) => [i.sku, i.quantity + i.incoming + amount(i)])),
      }),
    })
  }
  const at = (time: number): Shot => {
    let t = time % rounds.reduce((n, r) => n + r.duration, 0)
    for (const round of rounds) {
      if (t < round.duration) return round.play(t)
      t -= round.duration
    }
    return rounds[0].play(0)
  }
  return Object.assign(at, {
    still: (index: number) => {
      const shot = rounds[index % rounds.length]
      return shot.play(shot.duration - 1)
    },
  })
}
