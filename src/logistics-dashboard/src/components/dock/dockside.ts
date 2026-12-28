import type { Layers } from './layers'
import type { Layout, Place } from './layout'
import type { Good } from './stock'
import type { Caption } from './story'
import { clamp } from './story'
import { dayName, type Past } from './past'

export function dockside(a: Layers) {
  const {
    tile,
    at,
    end,
    box,
    oval,
    dot,
    line,
    label,
    bolt,
    arrow,
    paperPlane,
    big,
    horizon,
    stamp,
    dash,
    swatch: p,
  } = a
  const { ink, snow, grey, steel, sea, red, forest, yellow } = p
  function background(l: Layout) {
    const { W, H, u, deck, lip, base, winch, phone, cols, rackW, rackH } = l
    tile('back', '', W, H, 0, 0, () => {
      box(0, 0, W, H, p.sky)
      horizon(W, deck, phone ? u * 0.46 : u)
      box(0, 0, W, 31 * winch, steel)
      box(0, 3 * winch, W, 11 * winch, grey)
      box(0, 23 * winch, W, 8 * winch, ink)
      for (let x = 43 * winch; x < W; x += 76 * winch) bolt(x, 16 * winch, 4 * winch)
      box(0, deck, W, H - deck, ink)
      box(0, deck + lip * 0.27, W, lip * 0.68, p.deck)
      for (let x = 0; x < W + lip * 0.26; x += lip * 0.27) {
        dot(x, deck + lip * 0.13, lip * 0.103, grey)
        dot(x, deck + lip * 0.13, lip * 0.05, ink)
      }
    })
    tile('shelves', String(cols), W, rackH * (phone ? 4 : 2), 0, base, () => {
      for (let j = 0; j < (phone ? 4 : 2); j++) {
        const y = j * rackH
        box(0, y, W, rackH - 3 * u, p.deck)
        for (let k = 0; k < cols; k++) {
          const x = W / 2 + (k - cols / 2) * rackW
          box(x + u, y + 2 * u, rackW - 2 * u, rackH - 6 * u, p.bin, 0, 3 * u)
          box(x + 2 * u, y + 7 * u, rackW - 4 * u, rackH - 13 * u, p.porcelain, 0, 3 * u)
        }
      }
    })
  }
  function heading(
    l: Layout,
    caption: Caption,
    ordered: boolean,
    undo: boolean,
    hint: string,
    sending: boolean,
  ) {
    const { title, note, tag } = caption
    const { u, room, left, send, phone } = l
    const gap = room / u
    const max = phone ? 207 : 868
    tile(
      'heading',
      [title, note, tag, ordered, undo, hint, sending].join(),
      (max + 28) * u,
      l.lineY,
      left - 5 * u,
      0,
      () => {
        at(5 * u, 0, u)
        const lines = title.split('. ')
        const split = phone && !tag && lines.length === 2
        const top = (phone ? 73 : 130) + gap * 0.25
        if (tag) {
          box(
            0,
            top - (phone ? 41 : 78),
            phone ? 119 : 200,
            phone ? 24 : 37,
            tag === 'What if' ? p.berry : ink,
            0,
            7,
          )
          label(
            tag,
            phone ? 59 : 100,
            top - (phone ? 28 : 58),
            phone ? 16 : 25,
            snow,
            'center',
            720,
            phone ? 112 : 189,
          )
        }
        if (phone && title === 'Power switches') {
          label('Power', 0, top + 9, 40, ink, 'left', 800, max)
          label('switches', 0, top + 47, 40, ink, 'left', 800, max)
        } else if (split) {
          label(lines[0] + '.', -2, top, 54, ink, 'left', 800, max, -0.018)
          label(lines[1], -2, top + 51, 54, ink, 'left', 800, max, -0.018)
        } else
          label(title, -2, top + (phone ? 28 : tag ? 20 : 0), phone ? 53 : 108, ink, 'left', 800, max, -0.018)
        if (phone) {
          const words = note.split(' ')
          let cut = 0
          for (let j = 1; j < words.length; j++)
            if (
              Math.abs(words.slice(0, j).join(' ').length - note.length / 2) <
              Math.abs(words.slice(0, cut).join(' ').length - note.length / 2)
            )
              cut = j
          const items = note.split(', ')
          const text =
            items.length === 3 && items[0].length + items[1].length <= 22
              ? [items[0] + ', ' + items[1] + ',', items[2]]
              : note.length <= 21
                ? [note]
                : [words.slice(0, cut).join(' '), words.slice(cut).join(' ')]
          // Leave the end of a dated caption clear of the raised loading bay.
          const noteWidth = tag && tag !== 'What if' ? 186 : max
          text.forEach((s, j) => label(s, 0, top + 94 + j * 23, 20, ink, 'left', 650, noteWidth))
        } else label(note, 0, 223 + gap * 0.39, 36, ink, 'left', 610, max)
        end()
        at(send.x - left + 5 * u, send.y, send.w / 238)
        box(0, 5, 238, 66, ink, 3.5, 13)
        box(0, 0, 238, 66, sending ? steel : ordered ? forest : p.berry, 3.5, 13)
        if (ordered && !sending) a.path('M19 34 L30 45 L49 21', null, 5, snow)
        else paperPlane(36, 34, 1)
        label(
          sending ? 'Sending…' : ordered ? 'All covered' : 'Send order',
          62,
          36,
          30,
          snow,
          'left',
          760,
          159,
        )
        end()
        const x = phone ? 6 : 274,
          y = send.y / u + (phone ? 71 : 34)
        at(x, y, phone ? 0.8 : 1.06)
        if (undo) {
          a.path('M4 -3 H19 C35 -3 35 14 20 14 H12 M10 -10 L3 -3 L10 4', null, 3, ink)
          label('Undo', 38, 3, 23, ink, 'left', 770)
        } else if (hint) {
          arrow(6, -7, 0.62, ink, Math.PI)
          arrow(6, 7, 0.62)
          line(6, -8, 6, 8, ink, 2.6)
          label(hint, 21, 1, 20, ink, 'left', 640, phone ? 215 : 425)
        }
        end()
      },
    )
  }
  function track(
    l: Layout,
    past: Past,
    pos: number,
    paused: boolean,
    pages: number,
    page: number,
    notice: string,
  ) {
    const { phone, u, W, H, trackL, trackR, bottom } = l
    const y = 40 * u
    tile(
      'rail',
      [past.start, paused, pages, page, notice, past.events.map((e) => e.at)].join(),
      W,
      bottom,
      0,
      H - bottom,
      () => {
        const s = phone ? 1 : 1.12
        line(trackL, y, trackR, y, grey, 4 * u)
        for (let d = 0; d <= 14; d++) {
          const x = trackL + ((trackR - trackL) * d) / 14
          line(x, y - 14 * u, x, y + 14 * u, p.tick, 1.4 * u)
        }
        for (const e of past.events) dot(trackL + (trackR - trackL) * e.pos, y, 3.4 * u * s, snow)
        label(dayName(past.start), trackL, y + 35 * u, (phone ? 14 : 17) * u, snow)
        label('Today', trackR, y + 35 * u, (phone ? 14 : 17) * u, snow)
        at(trackL / 2, y, u)
        if (paused) a.path('M-8 -14 L13 0 L-8 14 Z', snow)
        else for (const d of [-10, 4]) box(d, -12, 6, 24, snow)
        end()
        at(W - trackL / 2, y, u)
        for (const d of [-9, 0, 9]) line(-13, d, 13, d, snow, 3)
        end()
        if (pages === 1 && notice)
          label(notice, W / 2, y + 35 * u, (phone ? 14 : 16) * u, p.light, 'center', 560)
        if (pages > 1)
          label('More stock  ' + (page + 1) + ' / ' + pages + '  ›', W / 2, y + 34 * u, 16 * u, yellow)
      },
    )
    clock(l, pos)
  }
  function clock(l: Layout, pos: number) {
    const { trackL, trackR, trackY, u } = l
    const x = trackL + (trackR - trackL) * pos
    tile(
      'fill',
      '',
      trackR - trackL,
      4 * u,
      trackL,
      trackY - 2 * u,
      () => box(0, 0, trackR - trackL, 4 * u, yellow),
      0,
      pos,
      1,
    )
    tile('clock', '', 34 * u, 48 * u, x - 17 * u, trackY - 24 * u, () => {
      at(17 * u, 24 * u, u)
      box(-15, -20, 30, 40, yellow, 2, 6)
      for (const dx of [-5, 0, 5]) line(dx, -8, dx, 8, ink, 1.8)
      end()
    })
  }
  function cutoff(l: Layout, offset: number, place?: Place) {
    const { W, lineY, u } = l
    const segment = offset && place?.belt ? place : undefined
    const left = segment ? segment.x - segment.w / 2 : 0
    const right = segment ? segment.x + segment.w / 2 : 0
    tile('line', [left, right].join(), W, 6 * u, 0, lineY - 3 * u, () => {
      dash([11 * u, 10 * u])
      if (left > 0) line(0, 3 * u, left, 3 * u, p.limit, 2.45 * u)
      line(right, 3 * u, W, 3 * u, p.limit, 2.45 * u)
    })
    if (segment)
      tile('pullLine', '', segment.w, 6 * u, left, lineY + offset - 3 * u, () => {
        dash([11 * u, 10 * u])
        line(0, 3 * u, segment.w, 3 * u, p.limit, 3 * u)
      })
  }
  // Keep the rack on three shared surfaces. Scrubbing can change many counts
  // without redrawing any products or asking Chrome to composite 64 layers.
  let lastCounts: (number | null)[] = []
  function rack(l: Layout, cells: { place: Place; icon: string; count: number | null; hot: boolean }[]) {
    const { W, base, u, phone, rackH: h, stampW: w } = l
    const height = h * (phone ? 4 : 2)
    tile('highlights', cells.map((c) => +c.hot).join(''), W, height, 0, base, () => {
      for (const { place, hot } of cells)
        if (hot)
          box(place.x - w / 2 + 2 * u, place.y - base - h / 2 + 2 * u, w - 4 * u, h - 8 * u, yellow, 0, 4 * u)
    })
    tile('icons', cells.map((c) => c.icon).join('/'), W, height, 0, base, () => {
      const s = Math.min(w / 68, h / 86)
      for (const { place, icon } of cells) {
        at(place.x, place.y - base - h * 0.14, s)
        stamp(icon)
        end()
      }
    })
    // A resize or a different page length clears this canvas and its cache together.
    const ctx = tile('counts', String(cells.length), W, height, 0, base, () => {
      lastCounts = []
    })
    a.use(ctx)
    cells.forEach(({ place, count }, k) => {
      if (lastCounts[k] === count) return
      lastCounts[k] = count
      const y = place.y - base + h * 0.1
      ctx.clearRect(place.x - w / 2, y, w, h * 0.34)
      label(count ?? '?', place.x, y + h * 0.17, (phone ? 14 : 18) * u, ink, 'center', 760, w - 6 * u)
    })
  }
  function stack(
    l: Layout,
    i: Good,
    place: Place,
    q: number | null,
    hot: boolean,
    offset: number,
    lift: number,
    grow: number,
    status: 'quiet' | 'focus' | 'live',
    preview: boolean,
  ) {
    const { x, y, w: slotWidth, h } = place
    const { phone, u, lip } = l
    const f =
      q == null || status === 'quiet'
        ? steel
        : q > i.reorderLevel
          ? forest
          : status === 'live' && q + i.incoming > i.reorderLevel
            ? sea
            : p.berry
    const key = [q, i.reorderLevel, hot, f, i.name, preview].join()
    // Keep the original canvases when the belt widens or another product joins it.
    const w = l.beltWidth
    const step = w,
      scale = Math.min(phone ? 0.69 : 1, w / (phone ? 132 : 263) / u) * u
    const top = h * 1.4
    const bx = w / 2,
      by = top + lip * 0.32
    tile(
      'plate' + i.sku,
      key + offset,
      w,
      top + lip,
      x - slotWidth / 2,
      y - top,
      () => {
        const X = Math.max(bx - step * 0.37, 23 * scale)
        const Y = top - h + offset
        if (q !== null) {
          const level = top - (h - offset) * clamp(q / Math.max(1, i.reorderLevel), 0, 1.18)
          line(X, Y, X, top - 6 * u, p.smoke, 7 * scale)
          line(X, level, X, top - 6 * u, f, 5 * scale)
          dot(X, level, 6 * scale, f, 2 * scale, snow)
          at(X, Y, scale)
          box(-20, -14, 40, 28, f, 0, 6)
          label(i.reorderLevel, 0, 2, 20, snow, 'center', 740, 35)
          end()
        }
        const bw = Math.min(w - 5 * u, (phone ? 103 : 270) * u),
          bh = lip * (phone ? 0.625 : 0.55)
        box(bx - bw / 2, by, bw, bh, preview ? yellow : f, hot ? 4 * u : 3 * u, 6 * u, hot ? yellow : ink)
        const text = preview ? ink : snow
        if (phone || w < 195 * u) {
          const split = phone && i.name.length > 8 && i.name.includes(' ')
          label(q ?? '?', bx, by + bh * 0.265, 22 * u, text, 'center', 800, bw - 8 * u)
          if (split) {
            const [word, ...rest] = i.name.split(' ')
            label(word, bx, by + bh * 0.58, 14 * u, text, 'center', 720, bw - 4 * u)
            label(rest.join(' '), bx, by + bh * 0.84, 14 * u, text, 'center', 720, bw - 4 * u)
          } else label(i.name, bx, by + bh * 0.74, 15 * u, text, 'center', 700, bw - 6 * u)
        } else {
          label(q ?? '?', bx - bw * 0.34, by + bh * 0.55, 38 * u, text, 'center', 800, bw * 0.27)
          line(bx - bw * 0.19, by + 10 * u, bx - bw * 0.19, by + bh - 10 * u, p.smoke, 2 * u)
          label(i.name, bx + bw * 0.13, by + bh * 0.55, 25 * u, text, 'center', 700, bw * 0.61)
        }
      },
      0,
      slotWidth / w,
      1,
    )
    const width = Math.min(l.beltWidth * 0.78, (phone ? 80 : 203) * u)
    const fitted = Math.min(width, slotWidth * 0.78)
    const high = h * 1.28
    const dx = x + (phone ? 6 : 3) * u
    tile(
      'product' + i.sku,
      [q, i.reorderLevel, i.key].join(),
      width,
      high,
      dx - fitted / 2,
      y - high * grow - lift,
      () => {
        const s = width / 202
        at(width / 2, high - 2 * s, s)
        if (q === null) {
          label('Not counted', 0, -115, 34, ink, 'center', 720, 193)
          label('yet', 0, -73, 34, ink)
        } else if (q) {
          oval(0, -3, 92, 7, p.floorShadow)
          const ratio = q / Math.max(1, i.reorderLevel)
          const natural = (
            {
              RLY: Math.min(3, Math.ceil(q / 8)) * 110,
              'PPE-RSP': Math.min(4, Math.ceil(q / 3)) * 54,
              CPR: 135,
              RBR: Math.min(8, q) * 27 + 11,
            } as Record<string, number>
          )[i.key]
          const height = (h / s) * (ratio > 1 ? 1.13 : clamp(Math.sqrt(ratio) * 1.08, 0.33, 0.94))
          if (natural) {
            const sy = Math.min(height / natural, ratio > 1 ? 2 : 1.17)
            at(0, 0, Math.min(1, Math.max(0.68, sy)), 0, sy)
            big(i.key, q)
            end()
          } else {
            const size = Math.min(3.25, height / 49)
            at(0, -size * 23, size)
            stamp(i.key)
            end()
          }
        } else label('Empty', 0, -47, 38, red)
        end()
      },
      0,
      fitted / width,
      grow,
    )
  }
  return { background, heading, track, clock, cutoff, rack, stack }
}
