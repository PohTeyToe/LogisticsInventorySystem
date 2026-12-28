import { layers } from './layers'
import { layout, type Layout, type Place, type Rect } from './layout'
import { dockside } from './dockside'
import { motion, wave } from './motion'
import { dayName, past } from './past'
import { answer, clamp, contents, landing, ramp, reel, unloaded, type Caption, type Shot } from './story'
import {
  manifest,
  orderSlip,
  project,
  purchase,
  type Good,
  type Stock,
  type Change,
  type Load,
} from './stock'
import type { Handover } from './clock'

export interface Feed {
  stock: Stock
  clock?: Handover
  change: (change: Change) => void
  details: (sku: string) => void
  menu?: () => void
  review?: () => void
  announceLoad?: (text: string) => void
  undo?: () => void
  inspecting?: boolean
  card?: string
  hold?: (yes: boolean) => void
  sample?: boolean
  pending?: boolean
  problem?: string
  retry?: () => void
}
interface Hand {
  pointer: number
  id: string
  x: number
  y: number
  by: number
  nameOnly: boolean
  item?: Good
  load?: Load
  change?: Change
}

/** Native controls sit exactly over their drawings. The animation clock and pointer capture stay
 * here, independently of React renders and network responses. Only release can submit a drag. */
export function stage(picture: HTMLElement, buttons: HTMLElement, caption: HTMLElement, initial: Feed) {
  const art = layers(picture)
  const paint = dockside(art),
    move = motion(art)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const targets = new Map<string, HTMLButtonElement>()
  const bounds = new Map<string, string>()
  const abort = new AbortController()
  const { signal } = abort
  let feed = initial
  let stock = feed.stock
  let m = manifest(stock),
    offer = orderSlip(m.missing),
    history = past(stock),
    play = reel(m, history)
  let l: Layout,
    hand: Hand | undefined,
    hover = '',
    picked = '',
    loadIndex = 0,
    page = 0
  let offset = 0,
    position = 1,
    time = 0,
    screenTime = initial.clock?.elapsed ?? 0,
    rest = initial.clock?.rest ?? 0,
    frame = 0,
    previous: number | undefined
  let paused = reduced.matches || !!initial.clock?.paused,
    still = 0
  let places = new Map<string, Place>()
  let left = 0
  let receiveAfter = 0
  let undoTarget = 'play'
  const locked = () => !!receipt || performance.now() < receiveAfter
  let bins = new Map<string, Place>()
  let receipt: { load: Load; start: number; drop: number; before: ReturnType<typeof manifest> } | undefined
  let named: HTMLButtonElement | undefined
  function showName(target?: EventTarget | null) {
    const button = target instanceof HTMLButtonElement && target.dataset.name ? target : undefined
    if (named === button) return
    named?.removeAttribute('data-peek')
    named = button
    named?.setAttribute('data-peek', '')
  }
  let flight: { sku: string; from: Place; start: number } | undefined
  let lastLayout = '',
    lastText = '',
    lastPaint = ''
  const frozen = () => paused || reduced.matches || feed.inspecting
  const load = () => m.loads[loadIndex] ?? m.loads[0]
  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
    previous = undefined
  }
  function request() {
    if (!frame && !document.hidden && !frozen()) frame = requestAnimationFrame(tick)
  }
  function tick(ms: number) {
    frame = 0
    if (document.hidden || frozen()) return
    const dt = previous === undefined ? 0 : Math.min(0.1, (ms - previous) / 1000)
    previous = ms
    time += dt
    if (!hand && rest > 0) {
      rest = Math.max(0, rest - dt)
      if (rest === 0) {
        position = 1
        picked = ''
        loadIndex = 0
        screenTime = 0
      }
    }
    if (!hand && !rest) screenTime += dt
    draw(true)
    request()
  }
  function takeOver() {
    rest = 5
    position = 1
    picked = ''
    flight = undefined
    receipt = undefined
  }
  function receive(o: Load, drop = 0) {
    if (locked()) return
    receiveAfter = performance.now() + 950
    if (!frozen()) receipt = { load: o, start: time, drop, before: m }
    feed.change({ kind: 'receive', id: o.id })
  }
  function button(id: string, text: string, rect: Rect, slider?: [number, number, string]) {
    let el = targets.get(id)
    if (!el) {
      el = document.createElement('button')
      el.type = 'button'
      el.dataset.id = id
      el.addEventListener('click', (e) => {
        if (e.detail === 0) activate(id)
      })
      el.addEventListener('keydown', key)
      buttons.append(el)
      targets.set(id, el)
    }
    const area = [rect.x, rect.y, rect.w, rect.h].join()
    if (bounds.get(id) !== area) {
      bounds.set(id, area)
      el.style.left = rect.x + 'px'
      el.style.top = rect.y + 'px'
      el.style.width = rect.w + 'px'
      el.style.height = rect.h + 'px'
    }
    if (el.ariaLabel !== text) el.ariaLabel = text
    if (
      slider &&
      (el.ariaValueText !== slider[2] ||
        el.ariaValueNow !== String(slider[0]) ||
        el.ariaValueMax !== String(slider[1]))
    ) {
      el.role = 'slider'
      el.ariaValueMin = '0'
      el.ariaValueMax = String(slider[1])
      el.ariaValueNow = String(slider[0])
      el.ariaValueText = slider[2]
      el.ariaOrientation = id === 'time' ? 'horizontal' : 'vertical'
    }
    if (el.hidden) el.hidden = false
    visible.add(id)
    return el
  }
  const visible = new Set<string>()
  const tileRect = (p: Place) =>
    p.belt
      ? { x: p.x - p.w / 2, y: l.lineY + 15 * l.u, w: p.w, h: l.rise + l.lip - 15 * l.u }
      : { x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h }
  function arrange(
    shown: ReturnType<typeof manifest>,
    counts: Map<string, number | null> | undefined,
    pages: number,
    pos: number,
    bar: number,
    side: number,
    scene?: Shot,
  ) {
    const undoFocused = document.activeElement === targets.get('undo')
    visible.clear()
    const { u, W, H, trackL, trackY, trackR, send, phone, craneX, loadY, load: s } = l
    const area = (x: number, y: number, w: number, h: number) => ({ x: x - w / 2, y: y - h / 2, w, h })
    button('menu', 'Open menu', area(W - trackL / 2, trackY, trackL, 76 * u)).disabled = !feed.menu
    button(
      'play',
      reduced.matches ? 'Next still round' : paused ? 'Play rounds' : 'Pause rounds',
      area(trackL / 2, trackY, trackL, 76 * u),
    )
    button(
      'send',
      m.missing.length
        ? (offer.review ? 'Review' : 'Send') +
            ' order for ' +
            m.missing.length +
            ' products. ' +
            offer.description +
            '. Total ' +
            offer.total
        : m.loads.some((o) => o.id < 0)
          ? 'Sending order'
          : 'All covered',
      send,
    ).disabled = !m.missing.length
    if (feed.undo) button('undo', 'Undo', l.undo)
    const o = load()
    if (o && o.id > 0 && pos === 1 && scene?.kind !== 'then' && !receipt) {
      button(
        'cargo',
        'Pull it down to receive ' +
          o.order.status.toLowerCase() +
          ' order. ' +
          o.lines.map(({ i, n }) => n + ' ' + i.name).join(', ') +
          '. Delivery ' +
          (loadIndex + 1) +
          ' of ' +
          m.loads.length,
        area(craneX, loadY + 40 * s, 262 * s, 179 * s),
      )
      if (m.loads.length > 1)
        for (const d of [-1, 1])
          button(
            d < 0 ? 'previous' : 'next',
            (d < 0 ? 'Previous' : 'Next') + ' delivery',
            area(craneX + side * d, bar, 48 * u, 44 * u),
          )
    }
    function name(el: HTMLButtonElement, i: Good, p: Place) {
      if (p.belt) {
        if (el.dataset.name) delete el.dataset.name
        if (el === named) showName()
      } else {
        if (el.dataset.name !== i.name) el.dataset.name = i.name
        const shift = clamp(p.x, 88 * u, W - 88 * u) - p.x + 'px'
        if (el.style.getPropertyValue('--shift') !== shift) el.style.setProperty('--shift', shift)
      }
    }
    for (const [sku, p] of places) {
      const i = shown.index.get(sku)!
      const q = counts?.has(sku) ? counts.get(sku) : i.quantity
      const el = button(
        'item:' + sku,
        i.name +
          ', ' +
          (q == null
            ? 'not counted yet'
            : scene?.tag === 'What if' && counts?.has(sku)
              ? q + ' in this what-if'
              : q + ' on hand') +
          ', low at ' +
          i.reorderLevel +
          (pos === 1 && scene?.kind !== 'then' ? ', ' + i.incoming + ' on order' : '') +
          '. Open details or drag down to take, up to return.',
        tileRect(p),
      )
      name(el, i, p)
      const bin = bins.get(sku)
      if (p.belt && bin) {
        const copy = button('rack:' + sku, i.name, tileRect(bin))
        if (copy.tabIndex !== -1) {
          copy.tabIndex = -1
          copy.ariaHidden = 'true'
        }
        name(copy, i, bin)
      }
      if (el.dataset.stack !== String(i.id)) el.dataset.stack = String(i.id)
      el.toggleAttribute('data-low', q != null && q <= i.reorderLevel)
      if (p.belt)
        button(
          'line:' + sku,
          i.name + ' reorder line',
          area(p.x, l.lineY + (hand?.item?.sku === sku ? offset : 0), p.w, (phone ? 35 : 39) * u),
          [i.reorderLevel, Math.max(10000, i.reorderLevel), 'Low at ' + i.reorderLevel],
        )
    }
    const idx = pos === 1 ? history.events.length + 1 : history.events.filter((e) => e.pos <= pos).length
    button('time', 'Two weeks of stock', area(W / 2, trackY, trackR - trackL + 24 * u, 52 * u), [
      idx,
      history.events.length + 1,
      pos === 1 ? 'Today' : dayName(history.start + pos * (stock.today - history.start)),
    ])
    if (pages > 1) button('page', 'More stock', area(W / 2, H - 24 * u, 152 * u, 42 * u))
    for (const [id, el] of targets)
      if (!visible.has(id)) {
        el.hidden = true
        if (el === named) showName()
      }
    if (undoFocused && !feed.undo) {
      const prior = targets.get(undoTarget)
      const target = prior && !prior.hidden && !prior.disabled ? prior : targets.get('play')
      target?.focus({ preventScroll: true })
    }
  }
  function manual(shown: ReturnType<typeof manifest>): Caption {
    if (position < 1) {
      const e = history.events.filter((e) => e.pos <= position).at(-1)
      const i = e && m.index.get(e.sku)
      const n = e?.delta
      return {
        title: dayName(history.start + (stock.today - history.start) * position),
        tag: 'Two weeks',
        note:
          i && e
            ? i.name +
              ': ' +
              (n == null
                ? 'counted ' + e.after
                : n === 0
                  ? 'moved, same total'
                  : n > 0
                    ? n + ' in.'
                    : -n + ' out.')
            : 'Starting counts.',
      }
    }
    const current = answer(shown, load())
    const i = shown.index.get(hand?.item?.sku ?? picked)
    if (i) current.note = i.name + ' · ' + i.quantity + ' left · low at ' + i.reorderLevel
    if (hand?.id === 'cargo' && hand.load) {
      if (hand.by > 45 * l.u) current.title = 'Let go to receive'
      current.note = contents(hand.load) + '.'
    }
    if (receipt && time - receipt.start < unloaded(receipt.load)) {
      current.title = 'Unloading'
      current.note = contents(receipt.load) + '.'
    }
    return current
  }
  function animate(scene: Shot | undefined) {
    const changing = scene?.kind === 'take' && scene.spotlight
    const o = load()
    const dy = hand?.id === 'cargo' ? clamp(hand.by, 0, l.deck - l.loadY - 115 * l.load) : 0
    const delivery = receipt && { ...receipt, t: time - receipt.start }
    const historic = position < 1 || scene?.kind === 'then'
    const coords = historic
      ? { bar: 0, side: 0 }
      : move.crane(
          l,
          o,
          time,
          scene,
          dy,
          m.loads.length > 1 ? loadIndex + 1 + ' of ' + m.loads.length : '',
          delivery,
        )
    if (scene?.kind === 'twice' && o) {
      move.spill(l, scene.t, o.lines.find((v) => v.i === scene.spotlight)?.n ?? 0)
    }
    if (delivery) move.unload(l, delivery.load, delivery.t, places, delivery.drop)
    if (scene?.kind === 'then' || scene?.kind === 'truck')
      move.drive(l, scene, scene.spotlight && places.get(scene.spotlight.sku))
    if (changing) {
      const place = bins.get(changing.sku)
      if (place) move.armful(l, scene!, place)
    }
    return coords
  }
  function draw(tick = false) {
    if (!l || !l.W || !l.H || document.hidden) return
    const scene: Shot | undefined =
      !hand && !rest && !feed.inspecting
        ? reduced.matches
          ? play.still(still)
          : !paused
            ? play(screenTime)
            : undefined
        : undefined
    const pos = scene?.position ?? position
    if (receipt && (frozen() || feed.problem || time - receipt.start >= unloaded(receipt.load) + 0.8))
      receipt = undefined
    const unloading = receipt && time - receipt.start < unloaded(receipt.load) ? receipt : undefined
    const landingCounts =
      unloading &&
      new Map(
        unloading.load.lines.map(({ i, n }, j) => [
          i.sku,
          i.quantity + (time - unloading.start >= landing(unloading.load.lines.length, j) ? n : 0),
        ]),
      )
    const counts =
      landingCounts ??
      scene?.quantities ??
      (pos === 1 ? undefined : new Map(m.goods.map((i) => [i.sku, history.count(i.sku, pos, i.quantity)])))
    const paintKey = [
      scene?.title,
      !!receipt,
      !!unloading,
      scene?.note,
      hover,
      hand?.id,
      hand?.change && 'to' in hand.change ? hand.change.to : '',
      offset,
      hand?.id === 'cargo' && hand.by > 45 * l.u,
      rest > 0,
      position,
      scene?.tag,
      ...(counts?.values() ?? []),
    ].join('|')
    const bouncing =
      scene &&
      ((scene.kind === 'today' && scene.t < 3) || (scene.kind === 'truck' && scene.t >= 2.6 && scene.t < 3.7))
    const unchanged = tick && lastPaint === paintKey
    if (unchanged && !bouncing && (!flight || time - flight.start > 0.53)) {
      if (scene?.position !== undefined) paint.clock(l, pos)
      animate(scene)
      art.finish(true)
      return
    }
    lastPaint = paintKey
    const shown = hand?.change ? manifest(project(stock, hand.change)) : (unloading?.before ?? m)
    const cap = scene ?? manual(shown)
    const { u, phone, capacity } = l
    const belt = [...shown.belt]
    const changing = scene?.kind === 'take' && scene.spotlight
    if (changing && (counts?.get(changing.sku) ?? Infinity) <= changing.reorderLevel) belt.push(changing)
    if (!belt.length) belt.push(...shown.goods.slice(0, 4))
    // The rack is an index of the entire storeroom. A close-up on the belt never moves its bin.
    const remaining = shown.goods
    const perPage = l.cols * (phone ? 4 : 2)
    const pages = Math.max(1, Math.ceil(belt.length / capacity), Math.ceil(remaining.length / perPage))
    if (page >= pages) page = 0
    const focus = hand?.item?.sku || picked
    if (focus) {
      const index = belt.findIndex((i) => i.sku === focus)
      if (index >= 0) page = Math.floor(index / capacity)
    }
    const stars = belt.slice(
      (page % Math.ceil(belt.length / capacity)) * capacity,
      ((page % Math.ceil(belt.length / capacity)) + 1) * capacity,
    )
    const restItems = remaining
      .slice((page % Math.max(1, Math.ceil(remaining.length / perPage))) * perPage)
      .slice(0, perPage)
    if (!unchanged) {
      bins = l.slots([], restItems)
      const next = new Map([...bins, ...l.slots(stars, [])])
      for (const [sku, p] of next) {
        const old = places.get(sku)
        if (old && old.belt !== p.belt && !frozen()) flight = { sku, from: old, start: time }
      }
      places = next
    }
    art.stationary(true)
    const pulled = hand?.id.startsWith('line:') ? hand.item?.sku : undefined
    const countOf = (i: Good) => (counts?.has(i.sku) ? counts.get(i.sku)! : i.quantity)
    const highlighted = (sku: string) =>
      hand?.item?.sku === sku || picked === sku || hover === 'item:' + sku || scene?.spotlight?.sku === sku
    const proposed = (sku: string) => scene?.tag === 'What if' && !!counts?.has(sku)
    if (!unchanged) {
      paint.background(l)
      paint.rack(
        l,
        restItems.map((i) => ({
          place: bins.get(i.sku)!,
          icon: i.key,
          count: countOf(i),
          hot: highlighted(i.sku) || proposed(i.sku),
        })),
      )
      paint.heading(
        l,
        cap,
        shown === m ? offer : orderSlip(shown.missing),
        !!feed.undo,
        m.loads.some((o) => o.id < 0),
      )
      paint.cutoff(l, offset, pulled ? places.get(pulled) : undefined)
      paint.track(l, history, pos, paused, pages, page, feed.pending ? 'Saving…' : 'Drag down to take')
    }
    for (const [sku, p] of places) {
      if (!p.belt && sku !== flight?.sku) continue
      const i = shown.index.get(sku)!
      const q = countOf(i)
      const hot = highlighted(sku)
      const start = scene?.kind === 'today' ? scene.t - stars.indexOf(i) * 0.39 : 10
      const bounce = p.belt && start >= 0 && start < 0.74 ? Math.sin((start * Math.PI) / 0.74) ** 2 : 0
      const truck = scene?.kind === 'truck' && counts?.has(sku) ? scene.t - 2.6 : 10
      const settle = truck < 1 ? Math.exp(-3 * truck) * Math.sin(truck * 10) : 0
      const moving = flight?.sku === sku ? ramp(0, 0.48, time - flight.start) : 1
      const pulse = bounce + settle + Math.sin(moving * Math.PI)
      const status =
        scene?.kind === 'then' && scene.spotlight?.sku === sku
          ? 'focus'
          : pos < 1 || scene?.kind === 'then'
            ? 'quiet'
            : 'live'
      if (p.belt) paint.stack(l, i, p, q, hot, pulled === sku ? offset : 0, pulse, status, proposed(sku))
      if (moving < 1 && flight) {
        art.stationary(false)
        const { from } = flight
        const dx = from.x + (p.x - from.x) * moving,
          dy = from.y + (p.y - from.y) * moving
        const s = u * (phone ? 0.9 : 1.65)
        art.tile(
          'carried',
          sku,
          58 * s,
          58 * s,
          dx - 29 * s,
          dy - 29 * s - 66 * u * Math.sin(moving * Math.PI),
          () => {
            art.at(29 * s, 29 * s, s)
            art.stamp(i.key)
            art.end()
          },
          wave(moving, 1) * 0.25,
          1,
          1,
          1 - moving,
        )
        art.stationary(true)
      }
    }
    art.stationary(false)
    const { bar, side } = animate(scene)
    art.finish(unchanged)
    if (unchanged) return
    const text = [cap.tag, cap.title, cap.note].filter(Boolean).join(' ')
    if (text !== lastText) {
      caption.textContent = text
      lastText = text
    }
    const sig = [
      scene?.kind,
      !!receipt,
      stars.map((i) => i.sku),
      hand?.change && 'to' in hand.change ? hand.change.to : '',
      paused,
      loadIndex,
      !!feed.undo,
      offset,
      page,
      pos === 1 ? 1 : history.events.filter((e) => e.pos <= pos).length + 2,
      ...(counts?.values() ?? []),
    ].join('/')
    if (sig !== lastLayout) {
      arrange(shown, counts, pages, pos, bar, side, scene)
      lastLayout = sig
    }
  }
  function activate(id: string) {
    if (id === 'cargo' && locked()) return
    if (id === 'menu') {
      feed.menu?.()
      return
    }
    if (id === 'play') {
      if (reduced.matches) {
        rest = 0
        position = 1
        still++
        draw()
        return
      }
      paused = !paused
      if (paused) {
        stop()
        takeOver()
      } else {
        rest = 0
        screenTime = 0
        request()
      }
      draw()
      return
    }
    takeOver()
    if (id === 'send' && m.missing.length) {
      undoTarget = 'send'
      if (offer.review) feed.review?.()
      else feed.change(purchase(m.goods))
    }
    if (id === 'undo') feed.undo?.()
    if (id === 'cargo' && load()) receive(load())
    if ((id === 'next' || id === 'previous') && m.loads.length) {
      loadIndex = (loadIndex + (id === 'next' ? 1 : -1) + m.loads.length) % m.loads.length
      feed.announceLoad?.('Delivery ' + (loadIndex + 1) + ' of ' + m.loads.length + '. ' + contents(load()))
    }
    if (id === 'page') page++
    if (id.startsWith('item:') || id.startsWith('rack:')) feed.details(id.slice(5))
    draw()
  }
  function key(e: KeyboardEvent) {
    const id = (e.currentTarget as HTMLElement).dataset.id!
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(e.key)) return
    e.preventDefault()
    if (id === 'cargo' && (e.repeat || locked())) return
    if (e.key === 'Escape') {
      feed.hold?.(false)
      hand = undefined
      offset = 0
      takeOver()
      draw()
      return
    }
    const d = e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 1
    const prior = position
    takeOver()
    if (id === 'time') {
      const steps = [...new Set([0, ...history.events.map((e) => e.pos), 1])]
      const current = steps.filter((p) => p <= prior).length - 1
      position =
        steps[
          e.key === 'Home' ? 0 : e.key === 'End' ? steps.length - 1 : clamp(current + d, 0, steps.length - 1)
        ]
    } else if (id === 'cargo' && e.key === 'ArrowDown') activate(id)
    else {
      const i = m.index.get(id.slice(5))
      if (i) {
        const line = id.startsWith('line:')
        const from = line ? i.reorderLevel : i.quantity
        const to = Math.max(0, from + d * (e.shiftKey ? 10 : 1))
        picked = i.sku
        undoTarget = id
        if (to !== from) feed.change({ kind: line ? 'line' : 'stock', sku: i.sku, from, to })
      }
    }
    draw()
  }
  function scrub(x: number) {
    position = clamp((x - l.trackL) / (l.trackR - l.trackL))
  }
  function down(e: PointerEvent) {
    if (hand || e.button !== 0 || !(e.target instanceof HTMLButtonElement)) return
    const id = e.target.dataset.id!
    if (e.target.disabled || (id === 'cargo' && locked())) return
    const nameOnly = e.pointerType === 'touch' && !!e.target.dataset.name && e.target !== named
    showName(e.target)
    if (id.startsWith('rack:')) e.preventDefault()
    takeOver()
    hand = {
      nameOnly,
      id,
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      by: 0,
      item: m.index.get(id.slice(5)),
      load: load(),
    }
    feed.hold?.(true)
    buttons.setPointerCapture(e.pointerId)
    if (id === 'time') scrub(e.clientX - left)
    draw()
  }
  function drag(e: PointerEvent) {
    if (!hand) {
      if (e.pointerType !== 'touch') showName(e.target)
      const id = (e.target as HTMLElement).dataset.id ?? ''
      if (id !== hover) {
        hover = id
        if (frozen()) draw()
      }
      return
    }
    if (e.pointerId !== hand.pointer) return
    const by = e.clientY - hand.y
    hand.by = by
    if (Math.abs(by) > 5) showName()
    const i = hand.item
    if (hand.id === 'time') scrub(e.clientX - left)
    if (i) {
      const line = hand.id.startsWith('line:')
      const from = line ? i.reorderLevel : i.quantity
      const unit = Math.max(1, Math.round(from / 14))
      const steps = Math.round(by / Math.max(6, 10 * l.u))
      const to = Math.max(0, from - steps * unit)
      hand.change = to === from ? undefined : { kind: line ? 'line' : 'stock', sku: i.sku, from, to }
      if (line) offset = clamp(by, -l.rise * 0.23, l.rise * 0.86)
    }
    // Coalesce raw pointer events into one paint while the clock is running.
    if (frozen()) draw()
  }
  function up(e: PointerEvent) {
    if (!hand || e.pointerId !== hand.pointer) return
    feed.hold?.(false)
    const { id, by, change, item, load: o, x, nameOnly } = hand
    hand = undefined
    offset = 0
    if (e.type === 'pointerup') {
      if (change && 'sku' in change) {
        picked = change.sku
        undoTarget = id.startsWith('rack:') ? 'item:' + change.sku : id
        feed.change(change)
        return
      } else if (id === 'cargo' && o && by >= 45 * l.u) {
        receive(o, clamp(by, 0, l.deck - l.loadY - 115 * l.load))
        return
      } else if (
        !nameOnly &&
        id !== 'cargo' &&
        id !== 'time' &&
        !id.startsWith('line:') &&
        Math.abs(by) < 6 &&
        Math.abs(e.clientX - x) < 8
      )
        activate(id)
      else if (item) picked = item.sku
    }
    draw()
  }
  function resize() {
    left = buttons.getBoundingClientRect().left
    l = layout(picture.clientWidth, picture.clientHeight)
    lastLayout = ''
    art.refresh()
    draw()
  }
  function visibility() {
    if (document.hidden) stop()
    else {
      draw()
      request()
    }
  }
  const observer = new ResizeObserver(resize)
  observer.observe(picture)
  buttons.addEventListener(
    'pointerleave',
    (e) => {
      if (e.pointerType !== 'touch') {
        hover = ''
        showName()
        if (frozen()) draw()
      }
    },
    { signal },
  )
  buttons.addEventListener(
    'focusin',
    (e) => {
      if (!hand) showName(e.target)
    },
    { signal },
  )
  buttons.addEventListener(
    'focusout',
    (e) => {
      if (e.target === named) showName()
    },
    { signal },
  )
  buttons.addEventListener('pointerdown', down, { signal })
  buttons.addEventListener('pointermove', drag, { signal })
  buttons.addEventListener('pointerup', up, { signal })
  buttons.addEventListener('pointercancel', up, { signal })
  buttons.addEventListener('lostpointercapture', up, { signal })
  document.addEventListener('visibilitychange', visibility, { signal })
  reduced.addEventListener(
    'change',
    () => {
      paused = reduced.matches
      stop()
      draw()
      request()
    },
    { signal },
  )
  document.fonts.load('800 36px Dock').then(() => {
    if (!signal.aborted) resize()
  })
  resize()
  request()
  // The connected copy renders before this stage is disposed, so the open card is passed on right away.
  const keepCard = () => feed.clock && Object.assign(feed.clock, { card: feed.card })
  keepCard()
  return {
    update(next: Feed) {
      const before = feed
      feed = next
      keepCard()
      if (
        stock === next.stock &&
        !!before.undo === !!next.undo &&
        before.pending === next.pending &&
        before.inspecting === next.inspecting &&
        before.sample === next.sample &&
        !!before.menu === !!next.menu
      )
        return
      if (stock !== next.stock) {
        stock = next.stock
        m = manifest(stock)
        offer = orderSlip(m.missing)
        history = past(stock)
        play = reel(m, history)
        if (loadIndex >= m.loads.length) loadIndex = 0
      }
      lastLayout = ''
      if (frozen()) stop()
      else request()
      draw()
    },
    dispose() {
      if (feed.clock) Object.assign(feed.clock, { elapsed: screenTime, paused, rest })
      stop()
      abort.abort()
      observer.disconnect()
      picture.replaceChildren()
      buttons.replaceChildren()
    },
  }
}
