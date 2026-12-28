import type { Layers } from './layers'
import type { Layout, Place } from './layout'
import { mix, ramp, type Shot } from './story'
import type { Load } from './stock'

export const wave = (t: number, period: number) => Math.sin((2 * Math.PI * t) / period)
export function motion(a: Layers) {
  const {
    tile,
    at,
    end,
    box,
    dot,
    line,
    label,
    arrow,
    trolley,
    crate,
    gull,
    van,
    maskBox,
    stamp,
    swatch: p,
  } = a
  const { ink, snow, yellow } = p
  function crane(
    l: Layout,
    load: Load | undefined,
    now: number,
    scene: Shot | undefined,
    dy: number,
    cycle: boolean,
  ) {
    const { u, phone, winch, load: s, loadY, craneX, deck } = l
    const t = scene?.t ?? 0
    const today = scene?.kind === 'today'
    const twice = scene?.kind === 'twice'
    const enter = today ? 1 - ramp(0, 1.22, t) : 0
    const toss = twice ? ramp(2.84, 3.55, t) * (1 - ramp(5.9, 6.9, t)) : 0
    const dip = today
      ? ramp(2.1, 2.8, t) - ramp(3.1, 3.86, t)
      : twice
        ? ramp(0.2, 1.35, t) - ramp(1.4, 2.34, t)
        : 0
    const x = craneX + enter * (l.W - craneX + 155 * s) + wave(now, 5.1) * 5 * u - toss * 64 * s
    const y = loadY + dy + dip * (deck - loadY - 196 * s) + 4 * s * wave(now, 2.15) + toss * 24 * s
    const angle = wave(now, 3.8) * 0.035 + enter * 0.17 - toss * 0.41
    const pivot = y - 74 * s
    const wireY = 27 * winch
    tile(
      'cables',
      '',
      38 * winch,
      100 * winch,
      x - 19 * winch,
      wireY,
      () => {
        for (const d of [-12, 12]) box((17 + d) * winch, 0, 3.6 * winch, 100 * winch, ink)
      },
      0,
      1,
      (pivot - wireY) / (100 * winch),
    )
    tile('motor', '', 188 * winch, 72 * winch, x - 94 * winch, 0, () => {
      at(94 * winch, 0, winch)
      trolley()
      end()
    })
    function swing(dx: number, dy: number): [number, number] {
      return [
        x + s * (Math.cos(angle) * dx - Math.sin(angle) * dy),
        pivot + s * (Math.sin(angle) * dx + Math.cos(angle) * dy),
      ]
    }
    tile(
      'load',
      [load?.id, load?.lines.map((v) => v.i.key + v.n), !!dy].join(),
      270 * s,
      220 * s,
      ...swing(-135, -24),
      () => {
        at(135 * s, 98 * s, s)
        if (load) {
          if (dy) box(-128, -6, 256, 124, null, 7, 8, yellow)
          crate(load)
        } else {
          box(-22, -91, 44, 34, yellow, 4, 9)
          dot(0, -74, 9, p.steel, 4)
          a.path('M0 -57 C18 -41 -15 -24 -15 -47', null, 8)
        }
        end()
      },
      angle,
    )
    const blink = (now + 1) % 3.63 < 0.135
    const hop = twice ? Math.max(0, wave(t - 3, 0.86)) * toss : today ? Math.max(0, wave(t, 1.6)) * 0.42 : 0
    tile(
      'bird',
      [blink, hop > 0.3].join(),
      100 * s,
      98 * s,
      ...swing(load ? 19 : -38, load ? -25 - hop * 46 : -109),
      () => {
        at(56 * s, 93 * s, s)
        gull(0, 0, 1, blink, hop > 0.3 ? 1 : 0)
        end()
      },
      angle,
    )
    const bar = loadY + 114 * s + (phone ? 29 : 34) * u
    const side = (phone ? 60 : 102) * u
    if (load && !dy && dip < 0.15 && !twice && enter < 0.06) {
      tile('steer', String(cycle), side * 2.6, 54 * u, craneX - side * 1.3, bar - 22 * u, () => {
        at(side * 1.3, 22 * u, u)
        if (cycle)
          for (const d of [-1, 1]) {
            const ax = (d * side) / u
            dot(ax, 0, phone ? 13 : 18, snow, 2.6)
            line(ax - 3 * d, -6, ax + 3 * d, 0, ink, 3)
            line(ax - 3 * d, 6, ax + 3 * d, 0, ink, 3)
          }
        label('Pull it down', 0, 1, phone ? 15 : 23, ink, 'center', 760, (side / u) * 1.5)
        end()
      })
      tile(
        'pull',
        '',
        38 * u,
        28 * u,
        craneX - 19 * u,
        bar + (phone ? 12 : 15) * u + wave(now, 1.05) * 3 * u,
        () => {
          arrow(19 * u, 8 * u, u)
          arrow(19 * u, 17 * u, u)
        },
      )
    }
    return { bar, side, x, y }
  }
  function spill(l: Layout, t: number, n: number) {
    const { load: s, deck, craneX, loadY, W } = l
    const size = s * 0.41
    const fade = 1 - ramp(6.25, 7, t)
    // The first delivery finds its shelf. The second crate tips over the full stack.
    const stacked = ramp(1.1, 1.7, t) * fade
    if (stacked > 0)
      for (let k = 0; k < 3; k++) {
        tile(
          'first' + k,
          '',
          183 * s,
          65 * s,
          craneX - 91 * s,
          deck - (63 + k * 54) * s,
          () => {
            at(91 * s, 62 * s, s)
            maskBox()
            end()
          },
          0,
          1,
          1,
          stacked,
        )
      }
    for (let k = 0; k < Math.min(25, n); k++) {
      const dt = t - 3.19 - k * 0.061
      if (dt < 0) break
      const endX = craneX - (k % 9) * Math.min(W * 0.09, 116 * s) - s * (k % 3) * 9
      const endY = deck - ((k % 2) * 6 + Math.floor(k / 9) * 26 + 29) * s
      const v = Math.min(1, dt / (0.78 + 0.035 * (k % 5)))
      // Once a bounce is smaller than half a pixel the box can stay put.
      const bounce = Math.min(1.28, Math.max(0, dt - (0.78 + 0.035 * (k % 5))))
      const dx = mix(craneX - 101 * s, endX, v * v) + s * 18 * Math.sin(k * 3) * Math.min(1, bounce * 3)
      const dy =
        mix(loadY + 108 * s, endY, v * v) -
        s * 78 * v * (1 - v) -
        s * 64 * Math.abs(Math.sin(bounce * 10)) * Math.exp(-4 * bounce)
      const r =
        (1 - v) * (k % 2 ? 4 : -5) +
        0.16 * Math.cos(k * 8) +
        0.46 * Math.exp(-4 * bounce) * Math.sin(bounce * 12)
      tile(
        'spill' + k,
        '',
        182 * size,
        68 * size,
        dx - 91 * size,
        dy,
        () => {
          at(91 * size, 62 * size, size)
          maskBox()
          end()
        },
        r,
        1,
        1,
        fade,
      )
    }
  }
  function drive(l: Layout, scene: Shot) {
    const { deck, W, u, phone } = l
    const t = scene.t
    const s = (phone ? 0.52 : 1.06) * u
    const then = scene.kind === 'then'
    const start = then ? 1.1 : 0
    const stop = then ? 2.7 : 2.6
    const leave = then ? 4.78 : 3.2
    const park = W * (then ? 0.355 : 0.53)
    const x = mix(W + 165 * s, park, ramp(start, stop, t)) - (park + 165 * s) * ramp(leave, leave + 1.65, t)
    const y = deck - (152 + 2 * wave(t, 0.27)) * s
    if (x < -156 * s || x > W + 156 * s) return
    tile('van', '', 315 * s, 161 * s, x - 156 * s, y, () => {
      at(156 * s, 154 * s, s)
      van(0, false)
      end()
    })
    for (let k = 0; k < 2; k++) {
      const f = (t * 1.3 + k / 2) % 1
      const r = s * (0.18 + 0.62 * f)
      tile(
        'puff' + k,
        '',
        40 * s,
        40 * s,
        x + (125 + f * 96) * s,
        deck - (22 + f * 16) * s,
        () => dot(20 * s, 20 * s, 20 * s, snow),
        0,
        r / s,
        r / s,
        0.85 * (1 - f),
      )
    }
  }
  function armful(l: Layout, scene: Shot, place: Place) {
    const { u, phone } = l
    const s = (phone ? 1.23 : 1.95) * u
    const t = scene.t
    const f = ramp(0.25, 2.75, t)
    const back = ramp(3.16, 4, t)
    const x = mix(place.x, l.W * 0.53, f)
    const y = mix(place.y, l.lineY - 25 * u, f)
    if (f <= 0 || back >= 1) return
    tile(
      'armful',
      scene.spotlight!.key,
      136 * s,
      110 * s,
      x - 68 * s,
      y - 68 * s,
      () => {
        at(68 * s, 66 * s, s)
        for (const k of [-1, 1, 0]) {
          at(28 * k, k ? -6 : -32, 1, -k * 0.24)
          stamp(scene.spotlight!.key)
          end()
        }
        a.path('M-60 0 Q-40 21 -27 13 L15 15 L44 -2 Q58 -6 57 8 L22 34 L-26 34 L-54 25Z', snow, 3.5)
        box(-65, 1, 19, 33, p.blue, 3.5, 3)
        end()
      },
      -0.13 + f * 0.24,
      1,
      1,
      f * (1 - back),
    )
  }
  return { crane, spill, drive, armful }
}
