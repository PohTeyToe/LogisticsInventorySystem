import type { Layers } from './layers'
import type { Layout, Place } from './layout'
import type { Good, Slip } from './stock'
import type { Caption } from './story'
import { stockHeight } from './layout'
import { dayName, type Past } from './past'

export function dockside(a: Layers) {
  const { tile, at, end, box, dot, line, label, bolt, paperPlane, big, horizon, stamp, dash, swatch: p } = a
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
  function heading(l: Layout, caption: Caption, slip: Slip, undo: boolean, sending: boolean) {
    const { title, note, tag } = caption
    const ordered = !slip.lines.length
    const { u, room, left, send, phone } = l
    const gap = room / u
    const max = phone ? 207 : 868
    tile(
      'heading',
      [title, note, tag, slip.description, sending].join(),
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
        at(send.x - left + 5 * u, send.y, u)
        const w = send.w / u,
          h = send.h / u
        const priced = !ordered && !sending
        const c = sending ? steel : ordered ? forest : p.berry
        const r = phone ? 9 : 13,
          stroke = phone ? 2.5 : 3.5
        if (priced && !slip.review) {
          const n = slip.lines.length
          const span = phone ? w : Math.min(400, n * 108)
          const row = phone ? 35 : h - 8
          at(phone ? 0 : w + 12, phone ? h + 2 : 4)
          box(0, 0, span, row, snow, stroke, r)
          slip.lines.forEach(({ i, n: quantity }, j) => {
            const width = span / n
            const x = width * (j + 0.5)
            if (j) line(width * j, row * 0.18, width * j, row * 0.82, p.steel, 1)
            const scale = Math.min(width / (phone ? 127 : 110), phone ? 0.52 : 0.94)
            at(x - Math.min(width * 0.21, phone ? 15 : 23), row / 2, scale)
            stamp(i.key)
            end()
            label(
              quantity,
              x + Math.min(width * 0.225, phone ? 15 : 24),
              row * 0.53,
              phone ? (n === 4 ? 15 : 17) : 26,
              ink,
              'center',
              800,
              width * 0.44,
            )
          })
          end()
        }
        box(0, phone ? 3 : 5, w, h, ink, stroke, r)
        box(0, 0, w, h, c, stroke, r)
        const x = phone ? 28 : 35
        if (ordered && !sending) {
          at(x, h / 2, phone ? 0.78 : 1)
          a.path('M-16 0 L-5 11 L14 -13', null, 5, snow)
          end()
        } else paperPlane(x, h / 2, phone ? 0.76 : 1)
        const text = sending
          ? 'Sending…'
          : ordered
            ? 'All covered'
            : slip.review
              ? 'Review order'
              : 'Send order'
        const center = w / 2 + (phone ? 16 : 22)
        label(text, center, h * (priced ? 0.325 : 0.53), phone ? 21 : 29, snow, 'center', 780, w - 2 * x)
        if (priced)
          label(
            slip.review ? slip.lines.length + ' products' : slip.total,
            center,
            h * 0.775,
            phone ? 16 : 23,
            snow,
            'center',
            660,
            w - 2 * x,
          )
        end()
      },
    )
    if (undo) {
      const b = l.undo
      tile('undo', '', b.w, b.h, b.x, b.y, () => {
        at(b.w * 0.13, b.h * 0.48, u * (phone ? 0.82 : 1.08))
        a.path('M4 -3 H19 C35 -3 35 14 20 14 H12 M10 -10 L3 -3 L10 4', null, 3, ink)
        label('Undo', 38, 3, 23, ink, 'left', 770)
        end()
      })
    }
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
    pulse: number,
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
    const narrow = phone && slotWidth < 88 * u
    const name = narrow
      ? (({ CPR: 'Wire', RLY: 'Switches', RBR: 'Seals', LBL: 'Rolls' } as Record<string, string>)[i.key] ??
        i.name)
      : i.name
    const key = [q, i.reorderLevel, hot, f, name, preview, narrow].join()
    // Keep the original canvases when the belt widens or another product joins it.
    const w = l.beltWidth
    const step = w,
      scale = Math.min(phone ? 0.69 : 1, w / (phone ? 132 : 263) / u) * u
    const top = h * 1.56
    const height = stockHeight(q ?? 0, i.reorderLevel, h - offset)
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
          const level = top - height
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
          const split = phone && name.length > 8 && name.includes(' ')
          label(
            q ?? '?',
            bx,
            by + bh * (split ? 0.265 : 0.31),
            (narrow ? 25 : 22) * u,
            text,
            'center',
            800,
            bw - 8 * u,
          )
          if (split) {
            const [word, ...rest] = name.split(' ')
            label(word, bx, by + bh * 0.58, 14 * u, text, 'center', 720, bw - 4 * u)
            label(rest.join(' '), bx, by + bh * 0.84, 14 * u, text, 'center', 720, bw - 4 * u)
          } else label(name, bx, by + bh * 0.75, (narrow ? 16 : 15) * u, text, 'center', 700, bw - 6 * u)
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
    // The flag and art share one height. Motion can change the width or
    // bring a parcel across the belt, never lift the stock off its baseline.
    const width = Math.min(slotWidth * (phone ? 0.69 : 0.71), (phone ? 76 : 214) * u)
    const dx = x + Math.min(slotWidth * 0.106, (phone ? 10 : 22) * u)
    if (!q) {
      tile('empty' + i.sku, String(q), slotWidth, h, x - slotWidth / 2, y - h, () => {
        const words = q === null ? (phone ? ['Not', 'counted', 'yet'] : ['Not counted', 'yet']) : ['Empty']
        const size = (phone ? 15 : 26) * u
        words.forEach((word, j) =>
          label(
            word,
            slotWidth / 2,
            h * 0.54 + (j - (words.length - 1) / 2) * size * 1.04,
            size,
            q === null ? ink : red,
            'center',
            740,
            slotWidth - 14 * u,
          ),
        )
      })
      return
    }
    const sx = 1 + 0.054 * pulse
    tile(
      'product' + i.sku,
      [i.key, q].join(),
      width,
      height,
      dx - (width * sx) / 2,
      y - height,
      () => {
        const count = Math.min(q, 8)
        // Bounds include the outside ink strokes of each drawing. Artwork that
        // would get very wide at a low count keeps the same silhouette.
        const bounds = (
          {
            CPR: [137, 1],
            RBR: [40 + (count - 1) * 27, 2],
            RLY: [109 + (Math.min(3, Math.ceil(q / 8)) - 1) * 110, 1],
            'PPE-RSP': [55 + (Math.min(4, Math.ceil(q / 3)) - 1) * 54, 1],
          } as Record<string, [number, number]>
        )[i.key]
        if (bounds) {
          const [above, below] = bounds
          const sy = height / (above + below)
          const scale = Math.min(width / 192, Math.max(width / 292, sy * 1.44))
          at(width / 2, height - below * sy, scale, 0, sy)
          big(i.key, q)
          end()
        } else {
          // All other products travel in a fitted tote with the item's stamp.
          const stroke = Math.min(height / 5, (phone ? 2 : 3) * u)
          const w = Math.min(width, Math.max(0.63 * width, height * 1.16))
          const left = (width - w) / 2
          box(
            left + stroke / 2,
            stroke / 2,
            w - stroke,
            height - stroke,
            p.ice,
            stroke,
            Math.min(7 * u, height / 5),
          )
          const stripe = Math.min(height * 0.12, 9 * u)
          box(left + stroke, stroke, w - 2 * stroke, stripe, p.blue)
          at(width / 2, (height + stripe) / 2, Math.min(w / 63, (height - stripe) / 61))
          stamp(i.key)
          end()
        }
      },
      0,
      sx,
      1,
    )
  }
  return { background, heading, track, clock, cutoff, rack, stack }
}
