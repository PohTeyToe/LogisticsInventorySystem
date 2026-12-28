import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Move } from 'lucide-react';
import { boxSvg, dropOn, hopOff, tipped, type Box } from './boxes';
import type { Crane } from './crane';
import type { SceneItem } from './plan';
import { drawLoad, drawOrdered, drawStack, isLow, measure, piecesFor, pulledBy, wantsStillness } from './stack';
import styles from './Scene.module.css';

/** What a stack needs from its floor. In a ref, so that a new function does not draw all stacks again. */
export interface Acts {
  onSelect?: (id: number) => void;
  /** A hand takes this stack and pulls it down (-1) or up (1), or lets go of it (0). */
  onHold?: (id: number, way: number) => void;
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
  /** Something about it is on its way to the server. */
  locked: boolean;
  actsRef: RefObject<Acts>;
  handsRef: RefObject<Hands>;
  onStep: (from: number, by: number) => void;
  crane: RefObject<Crane | null>;
  /** The part of the floor that is in the window. */
  view: RefObject<{ left: number; width: number }>;
  /** Stacks whose name has to stay in the window when the floor moves. */
  names: RefObject<Map<number, () => void>>;
}

/** What Undo brings back comes box by box, this far apart. */
const APART_MS = 48;
const MOST = 12;
/** A click may slip this far. */
const CLEAR = 4;
/** The grip on top of a stack: at least as large as a fingertip. */
const GRIP = 46;
const n = (value: number) => value.toLocaleString();
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));
const spoken = (stock: number, by: number) => (by > 0 ? `${n(stock)} in stock, order ${n(by)} more` : `Take ${n(-by)}, ${n(Math.max(0, stock + by))} left`);

interface Hand {
  /** Units from where it began, with fractions, because a hand does not move in units. */
  by: number;
  y: number;
  pointer?: number;
  live: boolean;
  /** Down (-1) or up (1), as soon as that is clear. */
  way: number;
}

const alike = <T extends object>(a: T, b: T) => (Object.keys(a) as (keyof T)[]).every((key) => Object.is(a[key], b[key])) && Object.keys(a).length === Object.keys(b).length;

const Stack = memo(function Stack({ item, x, width, line, floor, selected, cue, reachable, selects, pulls, lifts, locked, actsRef, handsRef, onStep, crane, view, names }: StackProps) {
  const { id, sku, reorderLevel } = item;
  const [shown, setShown] = useState(item.quantity);
  const root = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const goods = useRef<SVGSVGElement>(null);
  const outlined = useRef<SVGSVGElement>(null);
  const loose = useRef<HTMLSpanElement>(null);
  const hand = useRef<Hand | null>(null);
  const [pull, setPull] = useState<number>();
  const [over, setOver] = useState(false);
  /** Units that the crane brings, and whether it has set them down. */
  const [landing, setLanding] = useState<{ units: number; down: boolean }>();

  const place = useRef({ x, width, line, floor, selected });
  useLayoutEffect(() => { place.current = { x, width, line, floor, selected }; });
  const shownNow = useRef(item.quantity);
  const show = useCallback((quantity: number) => {
    shownNow.current = quantity;
    setShown(quantity);
    actsRef.current.onCount?.(id, quantity);
  }, [id, actsRef]);
  useLayoutEffect(() => {
    const floorNow = actsRef.current;
    floorNow.onCount?.(id, shownNow.current);
    return () => floorNow.onCount?.(id, undefined);
  }, [id, actsRef]);

  // What changes the count from elsewhere: Undo, a delivery, or somebody in another window.
  const callOff = useRef<(() => void) | null>(null);
  const arriveNow = useCallback(() => {
    callOff.current?.();
    callOff.current = null;
    setLanding(undefined);
  }, []);
  const [again, setAgain] = useState(0);
  const latest = useRef(item.quantity);
  useLayoutEffect(() => { latest.current = item.quantity; });
  useEffect(() => {
    const from = shownNow.current;
    const to = item.quantity;
    if (from === to) return;
    const returns = to > from && actsRef.current.comesBack?.(id);
    if (hand.current?.live) hand.current.by = Math.max(-to, hand.current.by); // Somebody else changed what this hand is holding.
    if (returns && !wantsStillness() && !hand.current?.live) { // Undo: the boxes come back one by one, and the number with them.
      const { units } = measure(sku, to, reorderLevel, place.current.width, place.current.line);
      const steps = clamp(piecesFor(to, units) - piecesFor(from, units), 1, MOST);
      const timers = Array.from({ length: steps }, (_, i) => window.setTimeout(() => {
        show(Math.round(from + ((to - from) * (i + 1)) / steps));
        if (i === steps - 1) callOff.current = null;
      }, i * APART_MS));
      callOff.current = () => timers.forEach(clearTimeout);
      return arriveNow;
    }
    // Only here is it known whether a crane is needed, and that hangs on the hand and on what was just undone.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (to < from || wantsStillness() || hand.current?.live || !crane.current) { show(to); return; }
    const { x: left, width: w, line: l, floor: f, selected: first } = place.current;
    const gauge = measure(sku, to, reorderLevel, w, l);
    const seen = Math.min(to, Math.floor((f - 40) / gauge.perUnit)); // No crane brings more than the window can show.
    if (seen <= from) { show(to); return; }
    setLanding({ units: to - from, down: false });
    callOff.current = crane.current.deliver(
      { x: left, y: f - seen * gauge.perUnit, width: w, ...drawLoad(sku, from, seen, gauge, w, id) }, first,
      () => { show(to); setLanding((now) => now && { ...now, down: true }); },
      () => { callOff.current = null; setLanding(undefined); },
    );
    return arriveNow;
  }, [id, sku, item.quantity, again, reorderLevel, crane, actsRef, show, arriveNow]);
  // What the hand left there and what the page knows must end up the same, also when nothing was saved.
  const checks = useRef(0);
  const check = () => {
    clearTimeout(checks.current);
    checks.current = window.setTimeout(() => { if (!hand.current && !callOff.current && shownNow.current !== latest.current) setAgain((times) => times + 1); }, 400);
  };
  useEffect(() => () => clearTimeout(checks.current), []);

  /** Someone takes the stack in the hand. Not while another hand is on the floor. */
  const take = (from: Partial<Hand>) => {
    const other = handsRef.current;
    if (other.id !== undefined) {
      if (!other.keyed) return false;
      other.drop?.();
    }
    arriveNow();
    if (shownNow.current !== item.quantity) show(item.quantity);
    hand.current = { by: 0, y: 0, live: false, way: 0, ...from };
    handsRef.current = { id, keyed: from.pointer === undefined, drop: () => now.current.end(false) };
    return true;
  };
  const pullTo = (by: number) => {
    const h = hand.current;
    if (!h) return;
    const stock = shownNow.current;
    const before = Math.round(h.by);
    h.by = Math.max(-stock, by);
    if (!h.live && !h.by) return; // Nobody knows yet which way it goes.
    const way = Math.sign(h.by) || h.way;
    setPull(h.by);
    const whole = Math.round(h.by);
    if (way !== h.way) actsRef.current.onHold?.(id, way);
    h.way = way;
    h.live = true;
    if (whole !== before) actsRef.current.onCount?.(id, stock + Math.min(whole, 0));
  };
  const now = useRef<{ end: (keep: boolean) => void }>({ end: () => {} });
  const end = (keep: boolean) => {
    const h = hand.current;
    if (!h) return;
    hand.current = null;
    if (handsRef.current.id === id) handsRef.current = {};
    setPull(undefined);
    if (!h.live) return;
    const by = keep ? Math.round(Math.max(-shownNow.current, h.by)) : 0;
    show(shownNow.current + Math.min(by, 0));
    actsRef.current.onHold?.(id, 0);
    if (h.pointer === undefined) actsRef.current.say?.(`${n(shownNow.current)} in stock.`); // Instead of what the keys were about to do.
    if (by) actsRef.current.onRelease?.(id, by);
    check();
  };
  useLayoutEffect(() => { now.current.end = end; });
  // Gone from the floor with a hand on it.
  useEffect(() => () => { if (handsRef.current.id === id) handsRef.current = {}; }, [handsRef, id]);

  const gauge = useMemo(() => measure(sku, shown, reorderLevel, width, line), [sku, shown, reorderLevel, width, line]);

  /** A drag ends with a click on the stack, which is not meant to choose anything. */
  const dragged = useRef(false);
  const grab = (e: PointerEvent) => {
    dragged.current = false;
    if (e.button !== 0 || !pulls || locked || !take({ y: e.clientY, pointer: e.pointerId })) return;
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
    dragged.current = e.currentTarget.tagName === 'BUTTON'; // The grip has no click that could choose anything.
    pullTo(pulledBy(h.y - e.clientY, shownNow.current, gauge.perUnit));
  };
  const drop = (e: PointerEvent) => { if (hand.current?.pointer === e.pointerId) end(true); };
  const give = (e: PointerEvent) => { if (hand.current?.pointer === e.pointerId) end(false); };

  // The keys pull as far as they are pressed. Enter saves it, and Escape or leaving the stack drops it.
  const press = (e: KeyboardEvent) => {
    const h = hand.current;
    if (!pulls || h?.pointer !== undefined) return;
    if (e.key === 'Enter' && h?.live) { e.preventDefault(); end(true); return; }
    const slides = e.currentTarget.getAttribute('role') === 'slider';
    const step = Math.max(1, Math.round(gauge.units)) * 3;
    const by = { ArrowDown: -1, ArrowUp: 1, PageDown: -step, PageUp: step, ...(slides ? { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity } : {}) }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    if (locked) { actsRef.current.say?.('Still saving.'); return; }
    if (!h && !take({})) return;
    pullTo(Math.round(hand.current!.by) + by); // Keys can repeat faster than the page is drawn.
    const total = Math.round(hand.current!.by);
    if (!slides) actsRef.current.say?.(total ? `${spoken(shownNow.current, total)}. Enter saves.` : `${n(shownNow.current)} in stock.`);
  };
  const leave = (e: FocusEvent) => { if (handsRef.current.id === id && handsRef.current.keyed && !root.current?.contains(e.relatedTarget)) end(false); };
  const live = pull !== undefined;
  // Escape gives a pull up, wherever the focus is.
  useEffect(() => {
    if (!live) return;
    const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); now.current.end(false); } };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [live]);

  const pulled = Math.max(-shown, pull ?? 0);
  const by = Math.round(pulled);
  const units = shown + Math.min(by, 0);
  const low = isLow({ quantity: units, reorderLevel });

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

  // Pulled down, the top box tips over until it goes, and then it is the turn of the next one. Pulled up, box after box comes
  // on top in an outline, which stays until the goods are there.
  const left = shown + Math.min(pulled, 0);
  const top = piecesFor(left, gauge.units) - 1;
  const from = Math.max(0, top) * gauge.units;
  const to = Math.min(shown, from + gauge.units);
  const far = pulled < 0 && top >= 0 && to > from ? 1 - (left - from) / (to - from) : 0;
  const tips = far > 0.001 && (to * gauge.perUnit) < floor;
  const standing = pulled >= 0 ? shown : top < 0 ? 0 : tips ? from : to;
  const drawn = useMemo(() => drawStack(sku, standing, gauge, width, id, floor + 12), [sku, id, standing, gauge, width, floor]);
  const html = useMemo(() => ({ __html: drawn.svg }), [drawn.svg]);
  const boxOf = (index: number): Box => {
    const [low, high] = [index * gauge.units, Math.min(shown, (index + 1) * gauge.units)];
    return { index, width, height: (high - low) * gauge.perUnit, base: floor - low * gauge.perUnit };
  };
  const tipping = tips ? boxOf(top) : undefined;
  const height = Math.min(left * gauge.perUnit, floor + 12);
  const expected = item.ordered + (landing && !landing.down ? landing.units : 0) + Math.max(pulled, 0);
  const outline = Math.min(expected * gauge.perUnit, Math.max(0, floor - height - GRIP - 40));
  const pieces = outline ? Math.min(80, Math.ceil(outline / Math.max(gauge.pieceHeight, 4) - 0.35)) : 0;
  const shadow = useMemo(() => ({ __html: pieces ? drawOrdered(sku, pieces, width - 8, Math.max(gauge.pieceHeight, 4), id) : '' }), [sku, pieces, width, gauge.pieceHeight, id]);

  // Each box that goes or comes is felt by the hand that does it.
  const last = useRef({ top, pieces, count: piecesFor(shown, gauge.units), pulled: false });
  useLayoutEffect(() => {
    const before = last.current;
    const count = piecesFor(shown, gauge.units);
    last.current = { top, pieces, count, pulled: live };
    if (live && before.pulled) {
      for (let k = before.top, i = 0; k > top && i < 4; k--, i++) hopOff(loose.current, sku, boxOf(k), i * 30);
      for (let k = top, i = 0; k > before.top && i < 4; k--, i++) dropOn(k === top && tips ? loose.current?.querySelector('[data-tips]') : goods.current?.children[k]);
      for (let k = pieces - 1, i = 0; k >= before.pieces && i < 4; k--, i++) dropOn(outlined.current?.children[k]);
      if (top !== before.top || pieces > before.pieces) navigator.vibrate?.(6);
    } else if (!live && !before.pulled && callOff.current && !landing && count > before.count) dropOn(goods.current?.children[count - 1]);
  });
  const gripped = selected && pulls;
  const summit = clamp(floor - height - outline, GRIP + 40, floor);
  const body = Math.max(shown * gauge.perUnit, line * 0.8, 44);
  const hold = { onPointerDown: grab, onPointerMove: drag, onPointerUp: drop, onPointerCancel: give, onLostPointerCapture: give };
  const lifted = (e: PointerEvent) => { if (e.button === 0) actsRef.current.onLift?.(id, e); };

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
        onClick={() => { if (dragged.current) dragged.current = false; else actsRef.current.onSelect?.(id); }}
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
      {outline > 0 && (
        <span className={styles.ordered} style={{ bottom: `calc(100% - ${floor - height}px)`, height: outline }}>
          <svg ref={outlined} width={width - 8} height="1" overflow="visible" aria-hidden="true" dangerouslySetInnerHTML={shadow} />
        </span>
      )}
      <svg ref={goods} className={styles.goods} style={{ top: floor - drawn.height }} width={width} height={drawn.height} overflow="visible" aria-hidden="true" dangerouslySetInnerHTML={html} />
      {pulls && (
        <span ref={loose} className={styles.loose} aria-hidden="true">
          {tipping && <Tipping sku={sku} box={tipping} far={far} />}
        </span>
      )}
      <span className={styles.count} style={{ top: floor + 5 }} aria-hidden="true"><b data-count={id}>{n(units)}</b></span>
      {says && (
        <span ref={tag} className={`${styles.tag} ${by ? styles.units : ''} ${landing ? styles.landing : ''}`} style={{ '--y': `${summit - (gripped ? GRIP : 0)}px` } as CSSProperties} aria-hidden="true">
          {says}{lifts && <Move size={15} strokeWidth={2.6} />}
        </span>
      )}
      {selected && lifts && <span className={styles.lift} style={{ transform: `translateY(${summit}px)` }} onPointerDown={lifted} aria-hidden="true" />}
      {gripped && (
        <span
          className={`${styles.grip} ${landing ? styles.landing : ''} ${locked ? styles.locked : ''}`}
          aria-disabled={locked}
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

/** The box that is about to go. Only its turn changes with every move of the hand. */
function Tipping({ sku, box, far }: { sku: string; box: Box; far: number }) {
  const { index, width, height, base } = box;
  const html = useMemo(() => ({ __html: boxSvg(sku, { index, width, height, base }) }), [sku, index, width, height, base]);
  return (
    <i style={{ top: base - height, transform: tipped(far) }}>
      <svg data-tips width={width - 3} height={height} overflow="visible" dangerouslySetInnerHTML={html} />
    </i>
  );
}

export default Stack;
