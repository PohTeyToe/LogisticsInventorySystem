import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { ArrowUpDown, Move } from 'lucide-react';
import type { SceneItem } from './plan';
import { drawStack, isLow, landed, levels, measure, nudge, piecesFor, wantsStillness } from './stack';
import type { Edge } from './useEdge';
import type { Pose, Yard } from './yard';
import styles from './Scene.module.css';

/** What a stack can ask for. In a ref, so that a new function does not draw all stacks again. */
export interface Acts {
  onSelect?: (id: number) => void;
  onPull?: (id: number, by: number) => void;
  onRelease?: (id: number, by: number) => void;
  onCount?: (id: number, quantity: number) => void;
  onLift?: (id: number, e: PointerEvent) => void;
}

interface StackProps {
  item: SceneItem;
  x: number;
  width: number;
  line: number;
  floor: number;
  order: number;
  selected: boolean;
  /** Only shows a newcomer where to begin. Nobody has chosen it. */
  cue: boolean;
  arrived?: number;
  /** One stack takes the Tab key. The arrows go on from there. */
  reachable: boolean;
  selects: boolean;
  pulls: boolean;
  lifts: boolean;
  acts: RefObject<Acts>;
  onStep: (from: number, by: number) => void;
  yard: RefObject<Yard | null>;
  edge: Edge;
}

/** A pull starts when it has gone this far. */
const CLEAR = 4;
/** A finger that comes and goes this fast is scrolling the page. */
const FLICK_MS = 300;
const FLICK_SPEED = 0.45; // Pixels a millisecond.
/** Pieces that move for one change at most. */
const MOST = 14;
const APART_MS = 65;
/** How far around the line the yellow holds on to a stack. */
const STICKY = 34;
const n = (value: number) => value.toLocaleString();
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

interface Hand {
  /** Units from where it began, with fractions, because a hand does not move in units. */
  by: number;
  said: number;
  x: number;
  y: number;
  aside: number;
  speed: number;
  at: number;
  pointer?: number;
  began: number;
  live: boolean;
  low: boolean;
  home: number;
  dirs: Map<number, number>;
}

const alike = <T extends object>(a: T, b: T) => (Object.keys(a) as (keyof T)[]).every((key) => Object.is(a[key], b[key])) && Object.keys(a).length === Object.keys(b).length;

const Stack = memo(function Stack({ item, x, width, line, floor, order, selected, cue, arrived, reachable, selects, pulls, lifts, acts, onStep, yard, edge }: StackProps) {
  const { id, sku, reorderLevel } = item;
  const [shown, setShown] = useState(item.quantity);
  const [falls] = useState(() => !landed.has(sku));
  // What was on order from the start waits until its stack has landed. A new order shows at once.
  const [firstIncoming] = useState(item.incoming);
  useEffect(() => { landed.add(sku); }, [sku]);

  const root = useRef<HTMLDivElement>(null);
  const goods = useRef<SVGSVGElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const hand = useRef<Hand | null>(null);
  const [pull, setPull] = useState<{ by: number; lean: number }>();
  const [held, setHeld] = useState(false);

  const place = useRef({ x, width, line, floor });
  useLayoutEffect(() => { place.current = { x, width, line, floor }; });
  const shownNow = useRef(item.quantity);
  /** The pieces that the hand has taken off the drawing. */
  const off = useRef(new Set<number>());

  const drawn = useMemo(() => drawStack(sku, shown, reorderLevel, width, line, id, floor + 12), [sku, id, reorderLevel, shown, width, line, floor]);
  const html = useMemo(() => ({ __html: drawn.svg }), [drawn.svg]);

  /** The side to fall to. At the end of the window it is the one that can be seen. */
  const homeOf = useCallback(() => {
    const view = root.current?.closest('[role="group"]')?.getBoundingClientRect();
    return view && root.current && root.current.getBoundingClientRect().right > view.right - 120 ? -1 : 1;
  }, []);
  const squash = useCallback((by: number) => {
    if (wantsStillness()) return;
    goods.current?.animate?.([{ transform: `scaleY(${1 - by})` }, { transform: `scaleY(${1 + by * 0.4})`, offset: 0.55 }, { transform: 'none' }], { duration: 210, easing: 'ease-out' });
  }, []);

  /** Where piece `k` is when it has been slid off this far, from 0 to 1. */
  const poseOf = useCallback((k: number, stock: number, slid: number, dir: number, lean = 0): Pose & { dx: number } => {
    const { x: left, width: w, line: l, floor: f } = place.current;
    const { units, perUnit, pieceHeight } = measure(sku, stock, reorderLevel, w, l);
    const W = w - 3;
    const H = Math.min(units, stock - k * units) * perUnit;
    const dx = dir * W * 0.66 * slid ** 1.25;
    const turn = dir * 0.55 * slid ** 2.4;
    const base = f - k * pieceHeight;
    const sideX = left + 1.5 + nudge(id, k) + dx + Math.tan((lean * Math.PI) / 180) * (f - base) + (dir > 0 ? W : 0);
    return {
      dx, turn, width: W, height: H,
      x: sideX + Math.cos(turn) * (-dir * W) / 2 + (Math.sin(turn) * H) / 2,
      y: base + Math.sin(turn) * (-dir * W) / 2 - (Math.cos(turn) * H) / 2,
    };
  }, [id, sku, reorderLevel]);

  /** Shows the stack as the hand has it now: the top piece slides out until it tips, and the ones above it are gone. */
  const bend = useCallback((by: number, h: Pick<Hand, 'dirs' | 'aside' | 'speed' | 'home'>) => {
    const svg = goods.current;
    if (!svg) return;
    const stock = shownNow.current;
    const { width: w, line: l } = place.current;
    const { units, perUnit } = measure(sku, stock, reorderLevel, w, l);
    const left = Math.max(0, stock + Math.min(by, 0));
    const total = piecesFor(stock, units);
    const top = piecesFor(left, units) - 1;
    const lean = clamp(h.aside * 0.06, -4, 4);
    const show = (k: number, visible: boolean) => { const piece = svg.children[k] as SVGGElement | undefined; if (piece) piece.style.display = visible ? '' : 'none'; };
    for (let k = total - 1; k >= 0; k--) {
      if (k > top) {
        if (off.current.has(k)) continue;
        off.current.add(k);
        show(k, false);
        const dir = h.dirs.get(k) ?? h.home;
        if (k - top <= MOST) yard.current?.shed({ stack: id, sku, index: k }, poseOf(k, stock, 1, dir, lean), dir * 95 + h.aside * 0.7, clamp(h.speed * 260, -60, 260));
        h.dirs.delete(k);
        continue;
      }
      if (off.current.has(k)) {
        off.current.delete(k);
        const back = () => { if (!off.current.has(k)) show(k, true); };
        if (top - k < MOST) yard.current?.recall({ stack: id, sku, index: k }, poseOf(k, stock, 0, 1), 0, back);
        else back();
      }
      const piece = svg.children[k];
      if (!piece) continue;
      const slid = k === top && by < 0 ? 1 - (left - k * units) / Math.min(units, stock - k * units) : 0;
      if (slid > 0.001) {
        if (!h.dirs.has(k)) h.dirs.set(k, (Math.abs(h.aside) > 8 ? Math.sign(h.aside) : h.home) * (Math.sin(k * 5.1 + id) > -0.55 ? 1 : -1));
        const dir = h.dirs.get(k)!;
        const p = poseOf(k, stock, slid, dir);
        piece.setAttribute('transform', `translate(${p.dx.toFixed(1)} 0) rotate(${((p.turn * 180) / Math.PI).toFixed(1)} ${(1.5 + nudge(id, k) + (dir > 0 ? p.width : 0)).toFixed(1)} ${(Number(svg.getAttribute('height')) - k * units * perUnit).toFixed(1)})`);
      } else if (h.dirs.has(k)) {
        h.dirs.delete(k);
        piece.removeAttribute('transform');
      }
    }
    svg.style.transform = lean ? `skewX(${-lean}deg)` : '';
  }, [id, sku, reorderLevel, yard, poseOf]);

  const show = useCallback((quantity: number, quiet = false) => {
    const was = isLow({ quantity: shownNow.current, reorderLevel });
    shownNow.current = quantity;
    setShown(quantity);
    acts.current.onCount?.(id, quantity);
    const low = isLow({ quantity, reorderLevel });
    if (low !== was && !quiet) edge.strike(place.current.x + place.current.width / 2, low ? 34 : -16);
  }, [id, reorderLevel, acts, edge]);

  // A new drawing has all its pieces, so what the hand had done to the old one is done again.
  useLayoutEffect(() => {
    off.current.clear();
    const h = hand.current;
    if (!h?.live) return;
    const stock = shownNow.current;
    const { units } = measure(sku, stock, reorderLevel, place.current.width, place.current.line);
    for (let k = piecesFor(Math.max(0, stock + Math.min(h.by, 0)), units); k < piecesFor(stock, units); k++) {
      off.current.add(k);
      const piece = goods.current?.children[k] as SVGGElement | undefined;
      if (piece) piece.style.display = 'none';
    }
    bend(h.by, h);
  }, [html, bend, sku, reorderLevel]);

  // Pieces leave and arrive one after another, whoever moved them: a button, another tab or a delivery.
  const coming = useRef<{ timers: number[]; to: number } | null>(null);
  const arriveNow = useCallback(() => {
    const now = coming.current;
    coming.current = null;
    if (!now) return;
    now.timers.forEach(clearTimeout);
    yard.current?.settle(id);
  }, [id, yard]);
  useEffect(() => {
    const from = shownNow.current;
    const to = item.quantity;
    if (from === to) return;
    if (wantsStillness() || hand.current?.live || !yard.current) { show(to); return; }
    const { units } = measure(sku, Math.max(from, to), reorderLevel, place.current.width, place.current.line);
    const before = piecesFor(from, units);
    const after = piecesFor(to, units);
    const count = Math.min(Math.abs(after - before), MOST);
    if (!count) { show(to); squash(0.03); return; }

    const timers: number[] = [];
    coming.current = { timers, to };
    const done = () => { coming.current = null; };
    if (to < from) {
      const home = homeOf();
      for (let i = 0; i < count; i++) {
        timers.push(window.setTimeout(() => {
          const k = before - 1 - i;
          const dir = (Math.sin(k * 5.1 + id) > -0.55 ? 1 : -1) * home;
          yard.current?.shed({ stack: id, sku, index: k }, poseOf(k, from, 0.8, dir), dir * 120, -120);
          show(i === count - 1 ? to : Math.max(to, Math.round(k * units)));
          if (i === count - 1) done();
        }, i * APART_MS));
      }
    } else {
      const first = after - count;
      const pieces = Array.from({ length: count }, (_, i) => ({ stack: id, sku, index: first + i, to: poseOf(first + i, to, 0, 1) }));
      let there = 0; // They can land in another order than they left.
      const land = () => {
        there++;
        show(there === count ? to : Math.min(to, Math.round((first + there) * units)));
        squash(0.035);
        if (there === count) { timers.forEach(clearTimeout); done(); }
      };
      // The ones that were just taken off come back. Others are brought by the crane.
      if (yard.current.holds(id)) pieces.forEach((piece, i) => yard.current?.recall(piece, piece.to, i * 45, land));
      else yard.current.deliver(pieces, land);
      timers.push(window.setTimeout(() => { arriveNow(); show(to); }, 3_500)); // A window that nobody sees draws nothing.
    }
    return arriveNow;
  }, [id, sku, item.quantity, reorderLevel, yard, show, squash, poseOf, homeOf, arriveNow]);

  /** Someone takes the stack in the hand. */
  const take = (from: Partial<Hand>) => {
    arriveNow();
    if (shownNow.current !== item.quantity) show(item.quantity, true);
    hand.current = { by: 0, said: 0, x: 0, y: 0, aside: 0, speed: 0, at: 0, began: performance.now(), live: false, low: isLow(item), home: homeOf(), dirs: new Map(), ...from };
  };
  const pullTo = (by: number) => {
    const h = hand.current;
    if (!h) return;
    if (!h.live) { h.live = true; yard.current?.keep(true); }
    const stock = shownNow.current;
    h.by = Math.max(-stock, by);
    const { perUnit } = measure(sku, stock, reorderLevel, width, line);
    bend(h.by, h);
    const whole = Math.round(h.by);
    const low = isLow({ quantity: stock + Math.min(whole, 0), reorderLevel });
    const middle = x + width / 2;
    // The yellow reaches for a stack that comes close, and does not like to let go of it.
    const above = (stock + Math.min(h.by, 0)) * perUnit - line;
    edge.cling(middle, h.by < 0 && above > 0 && above < STICKY ? (h.low ? Math.min(above, 20) : 24 * (1 - above / STICKY) ** 2) : 0);
    if (low !== h.low && (low || above > 20 || whole >= 0)) {
      h.low = low;
      edge.strike(middle, low ? 36 : -18);
      navigator.vibrate?.(low ? 24 : 8);
    }
    setPull({ by: h.by, lean: clamp(h.aside * 0.06, -5, 5) });
    if (whole !== h.said) { h.said = whole; acts.current.onPull?.(id, whole); }
  };

  const typed = useRef(0);
  const now = useRef<{ end: (keep: boolean) => void }>({ end: () => {} });
  const end = (keep: boolean) => {
    clearTimeout(typed.current);
    const h = hand.current;
    hand.current = null;
    setHeld(false);
    setPull(undefined);
    if (!h?.live) return;
    edge.cling(0, 0);
    const by = keep ? Math.round(h.by) : 0;
    h.aside = 0;
    bend(Math.min(by, 0), h);
    if (by < 0) { show(shownNow.current + by, true); squash(0.04); } else if (h.low !== isLow({ quantity: shownNow.current, reorderLevel })) edge.strike(x + width / 2, -16);
    if (by >= 0) yard.current?.keep(false);
    acts.current.onRelease?.(id, by);
  };
  useLayoutEffect(() => { now.current.end = end; });
  useEffect(() => () => clearTimeout(typed.current), []);

  const grab = (e: PointerEvent) => {
    if (e.button !== 0 || !pulls || (hand.current && hand.current.pointer !== undefined)) return;
    if (hand.current) end(true); // What the keys had asked for until now.
    e.currentTarget.setPointerCapture?.(e.pointerId);
    take({ x: e.clientX, y: e.clientY, at: e.clientY, pointer: e.pointerId });
    setHeld(true);
    fit();
  };
  const drag = (e: PointerEvent) => {
    const h = hand.current;
    if (!h || h.pointer !== e.pointerId) return;
    if (e.pointerType === 'mouse' && !e.buttons) { // It was let go where the page could not see it.
      end(true);
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }
    const down = e.clientY - h.y;
    if (!h.live) {
      if (Math.abs(down) < CLEAR) return;
      h.y += Math.sign(down) * CLEAR; // Without a jump.
    }
    h.speed = clamp((e.clientY - h.at) / 16, -1, 1);
    h.at = e.clientY;
    h.aside = e.clientX - h.x;
    pullTo((h.y - e.clientY) / measure(sku, shownNow.current, reorderLevel, width, line).perUnit);
  };
  const drop = (e: PointerEvent) => {
    const h = hand.current;
    if (!h || h.pointer !== e.pointerId) return;
    const down = e.clientY - h.y;
    // A quick swipe means the page, wherever it has somewhere to go.
    const took = performance.now() - h.began;
    const flicked = e.pointerType === 'touch' && h.live && took < FLICK_MS && Math.abs(down) > Math.max(24, took * FLICK_SPEED) && (down < 0 || window.scrollY > 0);
    end(!flicked);
    if (flicked) window.scrollBy({ top: -down * 3, behavior: wantsStillness() ? 'instant' : 'smooth' });
  };
  const give = (e: PointerEvent) => { if (hand.current?.pointer === e.pointerId) end(false); };
  const press = (e: KeyboardEvent) => {
    if (!pulls || hand.current?.pointer !== undefined) return;
    if (e.key === 'Enter' && hand.current?.live) { e.preventDefault(); end(true); return; }
    const step = Math.max(1, Math.round(measure(sku, shownNow.current, reorderLevel, width, line).units)) * 3;
    const slides = e.currentTarget.getAttribute('role') === 'slider';
    const by = { ArrowDown: -1, ArrowUp: 1, PageDown: -step, PageUp: step, ...(slides ? { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity } : {}) }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    if (!hand.current) take({});
    // Keys can repeat faster than the page is drawn.
    pullTo(Math.round(hand.current!.by) + by);
    clearTimeout(typed.current);
    typed.current = window.setTimeout(() => now.current.end(true), 800);
  };
  // Escape gives a pull up, wherever the focus is.
  const live = pull !== undefined;
  useEffect(() => {
    if (!live) return;
    const leave = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); now.current.end(false); } };
    window.addEventListener('keydown', leave, true);
    return () => window.removeEventListener('keydown', leave, true);
  }, [live]);

  /** Keeps the name inside the window. */
  const fit = () => {
    const element = tag.current;
    const view = root.current?.closest('[role="group"]')?.getBoundingClientRect();
    if (!element || !view) return;
    element.style.setProperty('--shift', '0px');
    const box = element.getBoundingClientRect();
    const own = root.current!.getBoundingClientRect();
    if (own.right < view.left || own.left > view.right) return; // It is out of sight with its stack.
    const shift = Math.max(view.left + 8 - box.left, 0) || Math.min(view.right - 8 - box.right, 0);
    element.style.setProperty('--shift', `${shift}px`);
  };
  const by = pull ? Math.round(pull.by) : 0;
  useLayoutEffect(() => { if (selected || held || live) fit(); }, [selected, held, live, by, arrived]);

  const { perUnit, pieceHeight } = measure(sku, shown, reorderLevel, width, line);
  const units = shown + Math.min(by, 0);
  const low = isLow({ quantity: units, reorderLevel });
  const height = pull && pull.by < 0 ? Math.min(drawn.height, Math.max(0, shown + pull.by) * perUnit) : drawn.height;
  const stretched = pull && pull.by > 0 ? pull.by * perUnit : 0;
  const incoming = levels(item.incoming, reorderLevel) * line;
  const top = floor - height;
  // Over the piece that is about to tip, too.
  const tagTop = clamp(top - stretched - (pull && pull.by < 0 ? pieceHeight + 20 : 0), 58, floor - 6);
  const grip = { onPointerDown: grab, onPointerMove: drag, onPointerUp: drop, onPointerCancel: give, onLostPointerCapture: give, onKeyDown: press };

  return (
    <div
      ref={root}
      className={`${styles.stack} ${selected && !cue ? styles.selected : ''} ${low ? styles.low : ''} ${held ? styles.held : ''} ${live ? styles.live : ''}`}
      style={{ transform: `translateX(${x}px)`, width, zIndex: live ? 6 : selected ? 3 : undefined }}
      data-stack={id}
      data-x={x}
    >
      <button
        type="button"
        className={`${styles.hit} ${pulls ? styles.pulls : ''}`}
        style={{ top: Math.max(0, floor - Math.max(drawn.height, line * 0.8, 44) - 8), height: Math.min(floor, Math.max(drawn.height, line * 0.8, 44) + 8) + 26 }}
        disabled={!selects}
        aria-pressed={selected && !cue}
        tabIndex={reachable ? 0 : -1}
        aria-label={`${item.name}: ${n(item.quantity)} in stock, reorder at ${n(reorderLevel)}${isLow(item) ? ', needs reordering' : ''}${item.incoming ? `, ${n(item.incoming)} on order` : ''}`}
        onClick={() => acts.current.onSelect?.(id)}
        onPointerEnter={fit}
        onFocus={fit}
        onContextMenu={(e) => { if (held) e.preventDefault(); }}
        {...grip}
        {...(lifts ? { onPointerDown: (e: PointerEvent) => { if (e.pointerType === 'mouse' && e.button === 0) acts.current.onLift?.(id, e); } } : {})}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (step && !hand.current) { e.preventDefault(); onStep(id, step); } else press(e);
        }}
      />
      {(incoming > 0 || stretched > 0) && (
        <span
          className={`${styles.incoming} ${falls && item.incoming === firstIncoming && !stretched ? styles.later : ''}`}
          style={{ bottom: `calc(100% - ${top}px)`, height: incoming + stretched, '--piece': `${pieceHeight}px`, transform: pull && stretched ? `skewX(${-pull.lean}deg)` : undefined } as React.CSSProperties}
        />
      )}
      <svg
        ref={goods}
        className={`${styles.goods} ${falls ? styles.falls : ''}`}
        style={{ top: floor - drawn.height, animationDelay: `${order * 22}ms` }}
        width={width}
        height={drawn.height}
        overflow="visible"
        aria-hidden="true"
        dangerouslySetInnerHTML={html}
      />
      <span className={styles.count} style={{ top: floor + 5 }} aria-hidden="true">{n(units)}</span>
      <span ref={tag} className={`${styles.tag} ${cue && !live ? styles.cue : ''} ${by || arrived !== undefined ? styles.says : ''} ${arrived !== undefined && !live ? styles.brought : ''}`} style={{ top: tagTop }} aria-hidden="true">
        {by !== 0 ? <b>{by < 0 ? '−' : '+'}{n(Math.abs(by))}</b> : arrived !== undefined ? <b>+{n(arrived)}</b> : null}
        <i>{item.name}</i>
        {(pulls || lifts) && (lifts ? <Move size={15} strokeWidth={2.6} /> : <ArrowUpDown size={15} strokeWidth={2.6} />)}
      </span>
      {selected && lifts && <span className={`${styles.grip} ${styles.wide}`} style={{ top: tagTop }} onPointerDown={(e) => { if (e.button === 0) acts.current.onLift?.(id, e); }} aria-hidden="true" />}
      {selected && pulls && (
        <span
          className={`${styles.grip} ${styles.pulls}`}
          style={{ top: tagTop }}
          role="slider"
          tabIndex={cue ? -1 : 0}
          aria-orientation="vertical"
          aria-label={`Units of ${item.name}`}
          aria-valuemin={0}
          aria-valuemax={Math.max(item.quantity + Math.max(by, 0), reorderLevel * 6)}
          aria-valuenow={Math.max(0, item.quantity + by)}
          aria-valuetext={by > 0 ? `${n(item.quantity)} in stock, order ${n(by)} more` : `${n(Math.max(0, item.quantity + by))} in stock`}
          onFocus={fit}
          {...grip}
        />
      )}
    </div>
  );
}, (a, b) => { // A change to one product brings new objects for all of them.
  const { item, ...rest } = a;
  const { item: other, ...others } = b;
  return alike(rest, others) && alike(item, other);
});

export default Stack;
