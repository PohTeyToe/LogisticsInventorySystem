import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Move } from 'lucide-react';
import type { SceneItem } from './plan';
import { drawLoad, drawOrdered, drawStack, isLow, measure, nudge, piecesFor, pulledBy, wantsStillness } from './stack';
import type { Pose, Yard } from './yard';
import styles from './Scene.module.css';

/** What a stack needs from its floor. In a ref, so that a new function does not draw all stacks again. */
export interface Acts {
  onSelect?: (id: number) => void;
  /** A hand takes this stack, or lets go of it. */
  onHold?: (id: number, held: boolean) => void;
  /** Let go after this many units. */
  onRelease?: (id: number, by: number) => void;
  onCount?: (id: number, quantity: number | undefined) => void;
  onLift?: (id: number, e: PointerEvent) => void;
  /** Whether what comes now was only just taken off. */
  comesBack?: (id: number) => boolean;
  /** Says it to a screen reader. */
  say?: (text: string) => void;
}
/** One hand at a time. The keys give way to a pointer. */
export interface Hands { id?: number; keyed?: boolean; drop?: () => void }

interface StackProps {
  item: SceneItem;
  x: number;
  width: number;
  line: number;
  floor: number;
  selected: boolean;
  /** Only shows a newcomer where to begin. Nobody has chosen it. */
  cue: boolean;
  /** One stack takes the Tab key. The arrows go on from there. */
  reachable: boolean;
  selects: boolean;
  pulls: boolean;
  lifts: boolean;
  acts: RefObject<Acts>;
  hands: RefObject<Hands>;
  onStep: (from: number, by: number) => void;
  yard: RefObject<Yard | null>;
  /** The counts stand in front of what falls. */
  counts: HTMLElement | null;
  /** The part of the floor that is in the window. */
  view: RefObject<{ left: number; width: number }>;
  /** Stacks whose name has to stay in the window when the floor moves. */
  names: RefObject<Map<number, () => void>>;
}

/** A click may slip this far. */
const CLEAR = 4;
/** Pieces that move for one change at most. */
const MOST = 14;
/** The grip on top of a stack: at least as large as a fingertip. */
const GRIP = 46;
const n = (value: number) => value.toLocaleString();
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));
const spoken = (stock: number, by: number) => (by > 0 ? `${n(stock)} in stock, order ${n(by)} more` : `Take ${n(-by)}, ${n(Math.max(0, stock + by))} left`);

interface Hand {
  /** Units from where it began, with fractions, because a hand does not move in units. */
  by: number;
  x: number;
  y: number;
  aside: number;
  pointer?: number;
  live: boolean;
  home: number;
  /** The highest piece that is still on the stack, and the one that is sliding. */
  top: number;
  loose?: number;
  dirs: Map<number, number>;
  units: number;
  perUnit: number;
}

const alike = <T extends object>(a: T, b: T) => (Object.keys(a) as (keyof T)[]).every((key) => Object.is(a[key], b[key])) && Object.keys(a).length === Object.keys(b).length;

const Stack = memo(function Stack({ item, x, width, line, floor, selected, cue, reachable, selects, pulls, lifts, acts, hands, onStep, yard, counts, view, names }: StackProps) {
  const { id, sku, reorderLevel } = item;
  const [shown, setShown] = useState(item.quantity);
  const root = useRef<HTMLDivElement>(null);
  const goods = useRef<SVGSVGElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const number = useRef<HTMLElement>(null);
  const hand = useRef<Hand | null>(null);
  const [pull, setPull] = useState<number>();
  const [over, setOver] = useState(false);
  const [landing, setLanding] = useState(false);

  const place = useRef({ x, width, line, floor });
  useLayoutEffect(() => { place.current = { x, width, line, floor }; });
  const shownNow = useRef(item.quantity);
  /** The pieces that the hand has taken off the drawing. */
  const off = useRef(new Set<number>());

  const drawn = useMemo(() => drawStack(sku, shown, reorderLevel, width, line, id, floor + 12), [sku, id, reorderLevel, shown, width, line, floor]);
  const html = useMemo(() => ({ __html: drawn.svg }), [drawn.svg]);

  /** Where a piece is that begins at unit `from` and holds `units`, when it has been slid off this far, from 0 to 1. */
  const poseAt = useCallback((from: number, units: number, perUnit: number, seed: number, slid = 0, dir = 1): Pose => {
    const { x: left, width: w, floor: f } = place.current;
    const W = w - 3;
    const H = units * perUnit;
    const turn = dir * 0.55 * slid ** 2.4;
    const side = left + 1.5 + nudge(id, seed) + dir * W * 0.66 * slid ** 1.25 + (dir > 0 ? W : 0);
    return {
      turn, width: W, height: H,
      x: side + Math.cos(turn) * (-dir * W) / 2 + (Math.sin(turn) * H) / 2,
      y: f - from * perUnit + Math.sin(turn) * (-dir * W) / 2 - (Math.cos(turn) * H) / 2,
    };
  }, [id]);

  /** Shows the stack as the hand has it now: the top piece slides out until it tips, and the ones above it are gone. Only what changed is touched. */
  const bend = useCallback((h: Hand, by: number) => {
    const svg = goods.current;
    if (!svg) return;
    const stock = shownNow.current;
    const { units, perUnit } = h;
    const left = Math.max(0, stock + Math.min(by, 0));
    const top = piecesFor(left, units) - 1;
    const pose = (k: number, slid = 0, dir = 1) => poseAt(k * units, Math.min(units, stock - k * units), perUnit, k, slid, dir);
    const show = (k: number, visible: boolean) => { const piece = svg.children[k] as SVGGElement | undefined; if (piece) piece.style.display = visible ? '' : 'none'; };
    for (let k = h.top; k > top; k--) {
      off.current.add(k);
      show(k, false);
      const dir = h.dirs.get(k) ?? h.home;
      if (k - top <= MOST) yard.current?.shed({ stack: id, sku, index: k }, pose(k, 1, dir), dir * 95, 0);
    }
    for (let k = h.top + 1; k <= top; k++) {
      off.current.delete(k);
      const back = () => { if (!off.current.has(k) && hand.current?.loose !== k) show(k, true); };
      if (yard.current) yard.current.recall({ stack: id, sku, index: k }, pose(k), back);
      else back();
    }
    h.top = top;
    const slid = by < 0 && top >= 0 ? 1 - (left - top * units) / Math.min(units, stock - top * units) : 0;
    const loose = slid > 0.001 && yard.current ? top : undefined;
    if (h.loose !== undefined && h.loose !== loose && !off.current.has(h.loose)) {
      yard.current?.unslide({ stack: id, sku, index: h.loose });
      show(h.loose, true);
      h.dirs.delete(h.loose);
    }
    if (loose !== undefined) {
      if (!h.dirs.has(loose)) h.dirs.set(loose, Math.abs(h.aside) > 8 ? Math.sign(h.aside) : h.home);
      if (h.loose !== loose) show(loose, false);
      yard.current?.slide({ stack: id, sku, index: loose }, pose(loose, slid, h.dirs.get(loose)));
    }
    h.loose = loose;
  }, [id, sku, yard, poseAt]);

  const show = useCallback((quantity: number) => {
    shownNow.current = quantity;
    setShown(quantity);
    acts.current.onCount?.(id, quantity);
  }, [id, acts]);
  useLayoutEffect(() => {
    const floorNow = acts.current;
    floorNow.onCount?.(id, shownNow.current);
    return () => floorNow.onCount?.(id, undefined);
  }, [id, acts]);

  /** Measured once, when the hand takes hold, and again only when the stack itself is drawn anew. */
  const gauge = useCallback((h: Hand) => {
    const { units, perUnit } = measure(sku, shownNow.current, reorderLevel, place.current.width, place.current.line);
    Object.assign(h, { units, perUnit, top: piecesFor(shownNow.current, units) - 1, loose: undefined });
  }, [sku, reorderLevel]);
  // A new drawing has all its pieces, so what the hand had done to the old one is done again.
  useLayoutEffect(() => {
    off.current.clear();
    const h = hand.current;
    if (!h) return;
    gauge(h);
    if (!h.live) return;
    const top = piecesFor(shownNow.current + Math.min(h.by, 0), h.units) - 1;
    for (let k = h.top; k > top; k--) {
      off.current.add(k);
      const piece = goods.current?.children[k] as SVGGElement | undefined;
      if (piece) piece.style.display = 'none';
    }
    h.top = top;
    bend(h, h.by);
    acts.current.onCount?.(id, shownNow.current + Math.min(Math.round(h.by), 0));
  }, [html, bend, gauge, acts, id]);

  // What changes the count from elsewhere: Undo, a delivery, or somebody in another window.
  const coming = useRef<number[] | null>(null);
  const arriveNow = useCallback(() => {
    const timers = coming.current;
    coming.current = null;
    if (!timers) return;
    timers.forEach(clearTimeout);
    yard.current?.settle(id);
    setLanding(false);
  }, [id, yard]);
  const [again, setAgain] = useState(0);
  const latest = useRef(item.quantity);
  useLayoutEffect(() => { latest.current = item.quantity; });
  useEffect(() => {
    const from = shownNow.current;
    const to = item.quantity;
    if (from === to) return;
    const returns = to > from && acts.current.comesBack?.(id);
    if (hand.current?.live) { // Somebody else changed what this hand is holding.
      hand.current.by = Math.max(-to, hand.current.by);
      setPull((by) => by && Math.max(-to, by));
    }
    if (to < from || wantsStillness() || hand.current?.live || !yard.current) { show(to); return; }

    const { x: left, width: w, line: l, floor: f } = place.current;
    const { units, perUnit } = measure(sku, to, reorderLevel, w, l);
    const timers: number[] = [];
    coming.current = timers;
    setLanding(true);
    const done = () => { timers.forEach(clearTimeout); if (coming.current === timers) coming.current = null; setLanding(false); };
    const before = piecesFor(from, units);
    const count = Math.min(piecesFor(to, units) - before, MOST);
    if (returns && count) {
      // Where the count stands after each piece. A large change goes in as many equal steps as there are pieces on the way.
      const whole = piecesFor(to, units) - before === count;
      const stand = (i: number) => (i === count ? to : whole ? (before + i) * units : from + ((to - from) * i) / count);
      let there = 0; // They can land in another order than they left.
      yard.current.bringBack(Array.from({ length: count }, (_, i) => {
        const base = whole ? (before + i) * units : stand(i);
        return { stack: id, sku, index: piecesFor(to, units) - count + i, to: poseAt(base, Math.min(units, Math.max(to - base, units * 0.3)), perUnit, before + i) };
      }), () => {
        there++;
        show(there === count ? to : clamp(Math.round(stand(there)), from, to));
        if (there === count) done();
      });
    } else {
      yard.current.deliver({ stack: id, x: left, y: f - to * perUnit, width: w, ...drawLoad(sku, from, to, reorderLevel, w, l, id) }, () => show(to), done);
    }
    timers.push(window.setTimeout(() => { arriveNow(); show(to); }, 5_000)); // A window that nobody sees draws nothing.
    return arriveNow;
  }, [id, sku, item.quantity, again, reorderLevel, yard, acts, show, poseAt, arriveNow]);
  // What the hand left there and what the page knows must end up the same, also when nothing was saved.
  const checks = useRef(0);
  const check = () => {
    clearTimeout(checks.current);
    checks.current = window.setTimeout(() => { if (!hand.current && !coming.current && shownNow.current !== latest.current) setAgain((times) => times + 1); }, 400);
  };
  useEffect(() => () => clearTimeout(checks.current), []);

  /** Someone takes the stack in the hand. Not while another hand is on the floor. */
  const take = (from: Partial<Hand>) => {
    const other = hands.current;
    if (other.id !== undefined) {
      if (!other.keyed) return false;
      other.drop?.();
    }
    arriveNow();
    if (shownNow.current !== item.quantity) show(item.quantity);
    // At the end of the window the pieces fall to the side that can be seen.
    const home = x + width > view.current.left + view.current.width - 120 ? -1 : 1;
    const h: Hand = { by: 0, x: 0, y: 0, aside: 0, live: false, home, top: 0, dirs: new Map(), units: 1, perUnit: 1, ...from };
    gauge(h);
    hand.current = h;
    hands.current = { id, keyed: from.pointer === undefined, drop: () => now.current.end(false) };
    return true;
  };
  const pullTo = (by: number) => {
    const h = hand.current;
    if (!h) return;
    if (!h.live) {
      h.live = true;
      yard.current?.hold(true);
      acts.current.onHold?.(id, true);
    }
    const stock = shownNow.current;
    const before = Math.round(h.by);
    h.by = Math.max(-stock, by);
    bend(h, h.by);
    setPull(h.by);
    const whole = Math.round(h.by);
    if (whole !== before) acts.current.onCount?.(id, stock + Math.min(whole, 0));
  };
  const now = useRef<{ end: (keep: boolean) => void }>({ end: () => {} });
  const end = (keep: boolean) => {
    const h = hand.current;
    if (!h) return;
    hand.current = null;
    if (hands.current.id === id) hands.current = {};
    setPull(undefined);
    if (!h.live) return;
    const by = keep ? Math.round(Math.max(-shownNow.current, h.by)) : 0;
    bend(h, Math.min(by, 0));
    if (h.loose !== undefined) yard.current?.unslide({ stack: id, sku, index: h.loose });
    yard.current?.hold(false);
    show(shownNow.current + Math.min(by, 0));
    acts.current.onHold?.(id, false);
    if (by) acts.current.onRelease?.(id, by);
    check();
  };
  useLayoutEffect(() => { now.current.end = end; });
  // Gone from the floor with a hand on it.
  useEffect(() => () => { if (hands.current.id === id) hands.current = {}; }, [hands, id]);

  /** A drag ends with a click on the stack, which is not meant to choose anything. */
  const dragged = useRef(false);
  const grab = (e: PointerEvent) => {
    dragged.current = false;
    if (e.button !== 0 || !pulls || !take({ x: e.clientX, y: e.clientY, pointer: e.pointerId })) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const drag = (e: PointerEvent) => {
    const h = hand.current;
    if (!h || h.pointer !== e.pointerId) return;
    if (e.pointerType === 'mouse' && !e.buttons) { // It was let go where the page could not see it, so nobody knows how far it was meant to go.
      end(false);
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    if (!h.live && Math.abs(e.clientY - h.y) < CLEAR) return;
    dragged.current = true;
    h.aside = e.clientX - h.x;
    pullTo(pulledBy(h.y - e.clientY, shownNow.current, h.perUnit));
  };
  const drop = (e: PointerEvent) => { if (hand.current?.pointer === e.pointerId) end(true); };
  const give = (e: PointerEvent) => { if (hand.current?.pointer === e.pointerId) end(false); };

  // The keys pull as far as they are pressed. Enter saves it, and Escape or leaving the stack drops it.
  const press = (e: KeyboardEvent) => {
    const h = hand.current;
    if (!pulls || h?.pointer !== undefined) return;
    if (e.key === 'Enter' && h?.live) { e.preventDefault(); end(true); return; }
    const slides = e.currentTarget.getAttribute('role') === 'slider';
    const { units } = measure(sku, shownNow.current, reorderLevel, width, line);
    const step = Math.max(1, Math.round(units)) * 3;
    const by = { ArrowDown: -1, ArrowUp: 1, PageDown: -step, PageUp: step, ...(slides ? { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity } : {}) }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    if (!h && !take({})) return;
    pullTo(Math.round(hand.current!.by) + by); // Keys can repeat faster than the page is drawn.
    const total = Math.round(hand.current!.by);
    if (!slides) acts.current.say?.(total ? `${spoken(shownNow.current, total)}. Enter saves.` : `${n(shownNow.current)} in stock.`);
  };
  const leave = (e: FocusEvent) => { if (hands.current.id === id && hands.current.keyed && !root.current?.contains(e.relatedTarget)) end(false); };
  const live = pull !== undefined;
  // Escape gives a pull up, wherever the focus is.
  useEffect(() => {
    if (!live) return;
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); now.current.end(false); } };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [live]);

  const by = Math.round(pull ?? 0);
  const units = Math.max(0, shown + Math.min(by, 0));
  const low = isLow({ quantity: units, reorderLevel });
  // The number turns over when the stack goes into the yellow or comes out of it. Nothing else on the floor moves for that.
  const wasLow = useRef(low);
  useEffect(() => {
    if (wasLow.current === low) return;
    wasLow.current = low;
    if (!wantsStillness()) number.current?.animate?.([{ transform: 'rotateX(90deg)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
  }, [low]);

  // The card names the chosen stack. This is for the one under the pointer, and for what the hand has pulled.
  const says = by ? `${by < 0 ? '−' : '+'}${n(Math.abs(by))}` : live ? '' : lifts && selected ? item.name : over && !(selected && !cue) ? item.name : '';
  /** Keeps it inside the window. Its width is read once for each length. */
  const fit = useCallback(() => {
    const element = tag.current;
    if (!element) return;
    const { left, width: wide } = view.current;
    const middle = place.current.x + place.current.width / 2;
    const half = element.offsetWidth / 2;
    const gone = middle < left - 4 || middle > left + wide + 4;
    element.toggleAttribute('data-gone', gone);
    element.style.setProperty('--shift', `${gone ? 0 : clamp(0, left + 8 + half - middle, left + wide - 8 - half - middle)}px`);
  }, [view]);
  useLayoutEffect(() => { if (says) fit(); }, [fit, says.length, x, width, says]);
  const tagged = says !== '';
  useEffect(() => {
    if (!tagged) return;
    const all = names.current;
    all.set(id, fit);
    return () => { all.delete(id); };
  }, [tagged, names, id, fit]);

  const { perUnit, pieceHeight } = useMemo(() => measure(sku, shown, reorderLevel, width, line), [sku, shown, reorderLevel, width, line]);
  const height = pull && pull < 0 ? Math.min(drawn.height, Math.max(0, shown + pull) * perUnit) : drawn.height;
  const ordering = pull && pull > 0 ? pull * perUnit : 0;
  const gripped = selected && pulls;
  const summit = clamp(floor - height - ordering, GRIP + 40, floor) - (pull && pull < 0 ? pieceHeight + 18 : 0); // With room for the piece that is about to tip.
  const outlined = ordering ? Math.min(80, Math.ceil(ordering / Math.max(pieceHeight, 4)) + 2) : 0;
  const shadow = useMemo(() => ({ __html: outlined ? drawOrdered(sku, outlined, width - 8, Math.max(pieceHeight, 4), id) : '' }), [sku, outlined, width, pieceHeight, id]);
  const body = Math.max(drawn.height, line * 0.8, 44);
  const hold = { onPointerDown: grab, onPointerMove: drag, onPointerUp: drop, onPointerCancel: give, onLostPointerCapture: give };
  const lifted = (e: PointerEvent) => { if (e.button === 0) acts.current.onLift?.(id, e); };

  return (
    <div
      ref={root}
      className={`${styles.stack} ${live ? styles.live : ''}`}
      style={{ transform: `translateX(${x}px)`, width, zIndex: live ? 4 : selected ? 3 : over ? 2 : undefined }}
      data-stack={id}
      data-low={low || undefined}
      onBlur={pulls ? leave : undefined}
    >
      <button
        type="button"
        className={`${styles.hit} ${pulls ? styles.pulls : ''}`}
        style={{ top: Math.max(0, floor - body - 8), height: Math.min(floor, body + 8) + 26 }}
        disabled={!selects}
        aria-pressed={selected && !cue}
        tabIndex={reachable ? 0 : -1}
        aria-label={`${item.name}: ${n(item.quantity)} in stock, reorder at ${n(reorderLevel)}${isLow(item) ? ', needs reordering' : ''}${item.incoming ? `, ${n(item.incoming)} on order` : ''}`}
        onClick={() => { if (dragged.current) dragged.current = false; else acts.current.onSelect?.(id); }}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setOver(true); }}
        onPointerLeave={() => setOver(false)}
        onFocus={() => setOver(true)}
        onBlur={() => setOver(false)}
        {...hold}
        // A finger on the goods scrolls the page or the floor, as anywhere else. It pulls by the grip.
        onPointerDown={(e) => { if (e.pointerType === 'mouse') (lifts ? lifted : grab)(e); }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (step) { e.preventDefault(); if (hand.current) end(false); onStep(id, step); } else press(e);
        }}
      />
      {ordering > 0 && (
        <span className={styles.ordering} style={{ bottom: `calc(100% - ${floor - height}px)`, height: Math.min(ordering, floor - height - 10) }}>
          <svg width={width - 8} height="1" overflow="visible" aria-hidden="true" dangerouslySetInnerHTML={shadow} />
        </span>
      )}
      <svg ref={goods} className={styles.goods} style={{ top: floor - drawn.height }} width={width} height={drawn.height} overflow="visible" aria-hidden="true" dangerouslySetInnerHTML={html} />
      {counts && createPortal(<span className={`${styles.count} ${low ? styles.few : ''}`} data-count={id} style={{ transform: `translateX(${x}px)`, width }}><b ref={number}>{n(units)}</b></span>, counts)}
      {says && (
        <span ref={tag} className={`${styles.tag} ${by ? styles.units : ''} ${landing ? styles.landing : ''}`} style={{ '--y': `${summit - (gripped ? GRIP : 0)}px` } as CSSProperties} aria-hidden="true">
          {says}{lifts && <Move size={15} strokeWidth={2.6} />}
        </span>
      )}
      {selected && lifts && <span className={styles.lift} style={{ transform: `translateY(${summit}px)` }} onPointerDown={lifted} aria-hidden="true" />}
      {gripped && (
        <span
          className={`${styles.grip} ${landing ? styles.landing : ''}`}
          style={{ transform: `translateY(${summit}px)` }}
          role="slider"
          tabIndex={cue ? -1 : 0}
          aria-orientation="vertical"
          aria-label={`Units of ${item.name}`}
          aria-valuemin={0}
          aria-valuemax={Math.max(item.quantity + Math.max(by, 0), reorderLevel * 6)}
          aria-valuenow={Math.max(0, item.quantity + by)}
          aria-valuetext={by ? `${spoken(item.quantity, by)}. Enter saves.` : `${n(item.quantity)} in stock`}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={press}
          {...hold}
        >
          <svg viewBox="0 0 56 40" width="56" height="40" aria-hidden="true">
            <path d="M8 1.5H48a6 6 0 0 1 6 6V34a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V7.5a6 6 0 0 1 6-6Z" />
            <path d="M17 15h22M17 20h22M17 25h22M28 4.5l-5 5.5h10zM28 35.5l-5-5.5h10z" />
          </svg>
        </span>
      )}
    </div>
  );
}, (a, b) => { // A change to one product brings new objects for all of them.
  const { item, ...rest } = a;
  const { item: other, ...others } = b;
  return alike(rest, others) && alike(item, other);
});

export default Stack;
