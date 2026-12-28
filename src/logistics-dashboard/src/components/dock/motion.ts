import type { Layers } from './layers'
import type { Layout, Place } from './layout'
import { departure, landing, mix, ramp, unloaded, type Shot } from './story'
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
    cycle: string,
    receipt?: { load: Load; t: number; drop: number },
  ) {
    const { u, phone, winch, load: s, loadY, craneX, deck } = l
    const t = scene?.t ?? 0
    const today = scene?.kind === 'today'
    const twice = scene?.kind === 'twice'
    const rt = receipt?.t ?? t
    const first = receipt?.load
    const change = first ? unloaded(first) : 0
    const leaving = first && rt < change
    const enter = today
      ? 1 - ramp(0, 1.22, t)
      : first
        ? leaving
          ? ramp(change - 0.68, change, rt)
          : 1 - ramp(change, change + 0.79, rt)
        : 0
    if (leaving) load = first
    else if (twice && load) load = { ...load, lines: load.lines.filter((v) => v.i === scene.spotlight) }
    const toss = twice ? ramp(1.28, 2.15, t) * (1 - ramp(5.85, 6.8, t)) : 0
    const dip = today ? ramp(1.7, 2.37, t) - ramp(2.56, 3.26, t) : 0
    const x = craneX + enter * (l.W - craneX + 155 * s) + wave(now, 5.1) * 5 * u - toss * 55 * s
    const y =
      loadY +
      dy +
      (receipt ? receipt.drop * (1 - ramp(0.06, 0.95, rt)) : 0) +
      dip * (deck - loadY - 196 * s) +
      4 * s * wave(now, 2.15) +
      toss * 24 * s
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
    const hop = twice ? Math.max(0, wave(t - 3, 0.86)) * toss : Math.max(0, wave(now, 1.68)) * 0.48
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
    const side = (phone ? 53 : 102) * u
    if (load && load.id > 0 && !dy && dip < 0.15 && !twice && !receipt && enter < 0.06) {
      tile('steer', cycle, side * 2.6, 76 * u, craneX - side * 1.3, bar - 22 * u, () => {
        at(side * 1.3, 22 * u, u)
        if (cycle)
          for (const d of [-1, 1]) {
            const ax = (d * side) / u
            dot(ax, 0, phone ? 13 : 18, snow, 2.6)
            line(ax - 3 * d, -6, ax + 3 * d, 0, ink, 3)
            line(ax - 3 * d, 6, ax + 3 * d, 0, ink, 3)
          }
        label(
          cycle || 'Pull it down',
          0,
          1,
          phone ? 17 : 25,
          ink,
          'center',
          760,
          (side / u) * (phone ? 1.29 : 1.5),
        )
        if (cycle) label('Pull it down', -8, phone ? 26 : 34, phone ? 15 : 21, ink, 'center', 740)
        end()
      })
      tile(
        'pull',
        '',
        38 * u,
        28 * u,
        craneX - 19 * u + (cycle ? (phone ? 46 : 65) * u : 0),
        bar + (phone ? 12 : 19) * u + wave(now, 1.05) * 2 * u,
        () => {
          arrow(19 * u, 8 * u, u)
          arrow(19 * u, 17 * u, u)
        },
      )
    }
    return { bar, side, x, y }
  }
  // The masks share a single raster. The falling pile uses one layer regardless of the number of boxes.
  let sprite: HTMLCanvasElement | undefined
  function spill(l: Layout, t: number, n: number) {
    if (t < 0.45) return
    const { load: s, deck, craneX, loadY, W } = l
    const size = s * 0.43,
      top = loadY + 37 * s
    if (!sprite) {
      sprite = document.createElement('canvas')
      sprite.width = 182
      sprite.height = 68
      const src = sprite.getContext('2d')!
      a.use(src)
      at(91, 62)
      maskBox()
      end()
    }
    const image = sprite
    tile(
      'pile',
      t < 1.96 ? 'ready' : String(Math.min(6.1, t)),
      W,
      deck - top + 10 * s,
      0,
      top,
      () => {
        const count = Math.min(25, n)
        for (let k = 0; k < count; k++) {
          const dt = t - 1.96 - k * 0.091
          if (dt < 0) break
          const endX = craneX - (k % 9) * Math.min(W * 0.089, 112 * s) - s * (k % 3) * 9
          const endY = deck - ((k % 2) * 6 + Math.floor(k / 9) * 26 + 16) * s
          const duration = 0.78 + 0.035 * (k % 5)
          const v = Math.min(1, dt / duration)
          const bounce = Math.min(1.28, Math.max(0, dt - duration))
          // On a phone the signed order sits just left of the load. Let the
          // boxes fall clear of it before they fan out across the deck.
          const spread = l.phone ? ramp(0.65, 1, v) : v * v
          const dx = mix(craneX - 101 * s, endX, spread) + s * 18 * Math.sin(k * 3) * Math.min(1, bounce * 3)
          const dy =
            mix(loadY + 131 * s, endY, v * v) -
            s * 78 * v * (1 - v) -
            s * 64 * Math.abs(Math.sin(bounce * 10)) * Math.exp(-4 * bounce)
          const angle =
            (1 - v) * (k % 2 ? 4 : -5) +
            0.16 * Math.cos(k * 8) +
            0.46 * Math.exp(-4 * bounce) * Math.sin(bounce * 12)
          at(dx, dy - top, size, angle)
          at(-91, -34)
          a.blit(image, 182, 68)
          end()
          end()
        }
      },
      0,
      1,
      1,
      1 - ramp(6.12, 6.8, t),
    )
  }
  function parcel(
    l: Layout,
    key: string,
    i: string,
    n: number,
    x: number,
    y: number,
    toX: number,
    toY: number,
    f: number,
  ) {
    if (f <= 0 || f >= 1) return
    const s = l.u * (l.phone ? 0.62 : 1.12)
    const cx = mix(x, toX, f),
      cy = mix(y, toY, f) - Math.sin(f * Math.PI) * s * 63
    // The bin-bound parcels pass behind the belt's name plates.
    const slot = toY > l.deck
    const fade = slot
      ? 1 - ramp(l.deck - 52 * s, l.deck - 16 * s, cy) + ramp(l.base - 6 * s, l.base + 35 * s, cy)
      : 1
    tile(
      'parcel' + key,
      i + n,
      86 * s,
      90 * s,
      cx - 43 * s,
      cy - 45 * s,
      () => {
        at(43 * s, 37 * s, s)
        dot(0, 0, 33, snow, 3)
        stamp(i)
        box(-29, 19, 58, 29, yellow, 3, 9)
        label((n > 0 ? '+' : '') + n, 0, 35, 22, ink, 'center', 800, 52)
        end()
      },
      Math.sin(2 * Math.PI * f) * 0.1,
      1,
      1,
      fade,
    )
  }
  function unload(l: Layout, load: Load, t: number, places: Map<string, Place>, drop: number) {
    if (t > unloaded(load)) return
    const count = load.lines.length
    load.lines.forEach(({ i, n }, j) => {
      const target = places.get(i.sku)
      if (!target) return
      const start = departure(count, j)
      const f = ramp(start, landing(count, j), t)
      const dip = 1 - ramp(0.06, 0.95, start)
      parcel(
        l,
        i.sku,
        i.key,
        n,
        l.craneX + ((j + 0.5) / count - 0.5) * l.load * 190,
        l.loadY + drop * dip + 75 * l.load,
        target.x,
        target.y - (target.belt ? l.rise * 0.47 : 0),
        f,
      )
    })
  }
  function drive(l: Layout, scene: Shot, place?: Place) {
    const { deck, W, u, phone } = l
    const { t, spotlight } = scene
    const then = scene.kind === 'then'
    const s = (phone ? 0.52 : 1.06) * u
    const away = then && t >= 5.45
    const park = then ? l.craneX - 7 * u : W * 0.53
    const enter = ramp(then ? 2.48 : 0, then ? 3.65 : 2.35, t)
    const leave = ramp(then ? 6.42 : 3.42, then ? 8.04 : 5.8, t)
    const x = mix(W + 165 * s, park, enter) + ((away ? W : 0) - park + (away ? 165 : -165) * s) * leave
    const road = then ? l.loadY + 100 * l.load : deck
    const y = road - (152 + 2 * wave(t, 0.27)) * s
    if (then) {
      const width = W - park + 163 * s
      const open = ramp(2.28, 2.8, t) - ramp(7.95, 8.64, t)
      if (open > 0)
        tile('bay', '', width, 42 * s, W - width * open, road, () => {
          box(2 * s, 0, width, 25 * s, p.steel, 3 * s, 4 * s)
          box(2 * s, 0, width, 9 * s, p.grey, 3 * s, 2 * s)
          for (let k = 21 * s; k < width; k += 42 * s) a.bolt(k, 17 * s, 3.8 * s)
          for (let k = 30 * s; k < width; k += 68 * s) box(k, 24 * s, 34 * s, 10 * s, ink, 0, 2 * s)
        })
    }
    if (x < -156 * s || x > W + 156 * s) return
    const turn = then ? 1 - 2 * ramp(5.17, 5.73, t) : 1
    tile(
      'van',
      '',
      315 * s,
      161 * s,
      x - 156 * s * turn,
      y,
      () => {
        at(156 * s, 154 * s, s)
        van(0, false)
        end()
      },
      0,
      turn,
      1,
    )
    for (let k = 0; k < 2; k++) {
      const f = (t * 1.3 + k / 2) % 1
      const r = 0.18 + 0.62 * f
      tile(
        'puff' + k,
        '',
        40 * s,
        40 * s,
        x + turn * (125 + f * 96) * s,
        road - (22 + f * 16) * s,
        () => dot(20 * s, 20 * s, 20 * s, snow),
        0,
        r,
        r,
        0.85 * (1 - f),
      )
    }
    if (then && place && spotlight) {
      const value = scene.quantities?.get(spotlight.sku)
      const from = place.y - place.h * 0.55
      const truck = road - 66 * s
      // Use the movement itself, including changed quantities in a private copy.
      if (!away)
        parcel(l, 'in', spotlight.key, scene.transfer ?? 0, park, truck, place.x, from, ramp(3.49, 4.25, t))
      else if (value != null)
        parcel(l, 'out', spotlight.key, scene.transfer ?? 0, place.x, from, park, truck, ramp(5.68, 6.35, t))
    }
  }
  // Demonstrate the actual gesture on the source bin. The hand stays below
  // the belt, even when that product earns a large stack of its own.
  function armful(l: Layout, scene: Shot, bin: Place) {
    const { u, phone, trackY } = l
    const s = (phone ? 0.57 : 0.91) * u
    const t = scene.t
    const grab = ramp(0, 0.82, t)
    const progress = ramp(0.9, 3.92, t)
    const away = ramp(3.88, 5.16, t)
    if (away === 1 || grab === 0) return
    const x = bin.x + (1 - grab) * 48 * s - away * (bin.x + 96 * s)
    // Approach from the side so the cuff clears the timeline even on the lowest shelf.
    const endY = Math.min(bin.y + 42 * u, trackY - 21 * u - 45 * s)
    const y = mix(bin.y - bin.h * 0.22, endY, progress) + (1 - grab) * 22 * s
    const item = scene.spotlight!
    const n = item.quantity - (scene.quantities?.get(item.sku) ?? item.quantity)
    if (progress < 1)
      tile(
        'guide',
        '',
        6 * s,
        70 * s,
        bin.x - 3 * s,
        bin.y,
        () => {
          for (let j = 0; j < 8; j++) dot(3 * s, (j * 10 + 3) * s, 2.6 * s, ink)
        },
        0,
        1,
        1,
        grab * (1 - progress),
      )
    tile(
      'armful',
      item.key + n,
      185 * s,
      116 * s,
      x - 79 * s,
      y - 52 * s,
      () => {
        at(79 * s, 52 * s, s)
        if (n) {
          at(-28, -8, 0.98)
          stamp(item.key)
          end()
          box(-76, 11, 55, 32, yellow, 3, 8)
          label('−' + n, -48, 28, 22, ink, 'center', 780, 50)
        }
        at(0, 0, 1, -0.78)
        a.path(
          'M27 61 L9 50 L-7 32 Q-14 21 -3 19 Q1 18 8 25 L-3 2 C-9 -11 5 -15 10 -5 L23 15 Q28 6 36 13 Q45 9 51 19 Q62 17 64 33 L62 52 L55 63Z',
          snow,
          3.5,
        )
        line(23, 15, 28, 26, ink, 2.8)
        line(36, 13, 41, 24, ink, 2.8)
        box(20, 55, 46, 20, p.blue, 3.5, 4)
        end()
        end()
      },
      0,
      1,
      1,
      grab * (1 - away),
    )
  }
  return { crane, spill, drive, armful, unload }
}
