import type { Good } from './stock'

export interface Point {
  x: number
  y: number
}
export interface Rect extends Point {
  w: number
  h: number
}
export type Place = Rect & { belt: boolean }
// The scale stops at the top of the gauge. Zero stock has no painted height.
export function stockHeight(count: number, limit: number, span: number) {
  if (count <= 0) return 0
  return Math.max(0, span) * (limit > 0 ? Math.min(1.18, count / limit) : 1.18)
}

export function layout(W: number, H: number) {
  const phone = W / H < 1.03
  const u = phone ? Math.min(W / 390, H / 844) : Math.min(W / 1440, H / 900)
  const bottom = 100 * u
  const cols = phone ? 8 : 16
  const rackH = (phone ? 59 : 82) * u
  const span = phone ? W - 12 * u : Math.min(W - 48 * u, 1620 * u)
  const rackW = span / cols
  const stampW = rackW
  const lip = (phone ? 84 : 89) * u
  const base = H - bottom - rackH * (phone ? 4 : 2)
  const deck = base - lip
  const rise = (phone ? 101 : 165) * u
  const winch = (phone ? 0.64 : 1.12) * u
  const load = (phone ? 0.515 : 0.98) * u
  const left = phone ? Math.max(20 * u, W / 2 - 305 * u) : Math.max(70 * u, W / 2 - 610 * u)
  const room = deck - rise - (phone ? 330 : 380) * u
  const loadY = (phone ? 139 : 155) * u + room * 0.53
  const craneX = phone ? Math.min(W - 79 * u, W * 0.83) : W / 2 + Math.min(W * 0.334, 502 * u)
  const trackL = (phone ? 67 : 162) * u,
    trackR = W - trackL,
    trackY = H - bottom + 40 * u
  const send = {
    x: left,
    y: (phone ? 228 : 270) * u + room * 0.54,
    w: (phone ? 198 : 243) * u,
    h: (phone ? 46 : 74) * u,
  }
  const undo = {
    x: phone ? craneX - 53 * u : left + 677 * u,
    y: send.y + (phone ? 50 : 10) * u,
    w: (phone ? 106 : 148) * u,
    h: (phone ? 35 : 56) * u,
  }
  const lineY = deck - rise
  const capacity = phone ? 5 : 6
  const stepFor = (n: number) =>
    Math.min(((phone ? 0.988 : 0.91) * W) / Math.max(1, n), (phone ? 108 : 339) * u)
  const slots = (belt: Good[], rest: Good[]) => {
    const places = new Map<string, Place>()
    const step = stepFor(belt.length)
    belt.forEach((i, j) =>
      places.set(i.sku, {
        x: W / 2 + (j - (belt.length - 1) / 2) * step,
        y: deck,
        w: step,
        h: rise,
        belt: true,
      }),
    )
    rest.forEach((i, j) =>
      places.set(i.sku, {
        x: W / 2 + ((j % cols) + 0.5 - cols / 2) * rackW,
        y: base + (Math.floor(j / cols) + 0.5) * rackH,
        w: rackW,
        h: rackH,
        belt: false,
      }),
    )
    return places
  }
  return {
    W,
    H,
    u,
    phone,
    base,
    deck,
    rise,
    lip,
    winch,
    load,
    left,
    room,
    loadY,
    craneX,
    send,
    undo,
    lineY,
    trackL,
    trackR,
    trackY,
    bottom,
    rackW,
    rackH,
    stampW,
    cols,
    slots,
    beltWidth: stepFor(4),
    capacity,
  }
}
export type Layout = ReturnType<typeof layout>
