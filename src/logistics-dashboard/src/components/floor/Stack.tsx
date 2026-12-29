import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Move } from 'lucide-react';
import { SINK_MS, type BeltYard } from './belt';
import { TIP, boxSvg, dropOn, tipped, type Box } from './boxes';
import type { Crane } from './crane';
import type { SceneItem } from './plan';
import { drawLoad, drawOrdered, drawStack, isLow, measure, piecesFor, pulledBy, wantsStillness } from './stack';
import styles from './Scene.module.css';

/** What a stack needs from its floor. In a ref, so that a new function does not draw all stacks again. */
export interface Acts {
  onSelect?: (id: number) => void;
  /** A hand takes this stack and pulls it down (-1) or up (1), or lets go of it (0). */
  onHold?: (id: number, way: number, keyed: boolean) => void;
  /** Let go this many units away from the stock that the hand had in it. Tells whether it counts. */
  onRelease?: (id: number, by: number, stock: number) => boolean;
  onCount?: (id: number, quantity: number | undefined) => void;
  /** Goods are in the air, and this many are still there without them. Nothing when they have landed. */
  onAir?: (id: number, quantity: number | undefined) => void;
  onLift?: (id: number, e: PointerEvent) => void;
  /** Whether what comes now was only just taken off. */
  comesBack?: (id: number) => boolean;
  /** Says it to a screen reader. */
  say?: (text: string) => void;
}
/** Shows a count that was there once, without changing what is there. `take` tells how long it needs. */
export interface Player { show: (quantity: number | undefined) => void; crane: (quantity: number) => void; take: (quantity: number) => number }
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
  craneRef: RefObject<Crane | null>;
  belt: RefObject<BeltYard | null>;
  /** Nothing of it comes higher than this: under the heading, below its words. */
  roof: number;
  /** Its name stands under it. */
  named: boolean;
  /** Over the grip that shows where to begin. */
  invite?: string;
  /** It has just become low. */
  lit: boolean;
  /** Its number always shows. Otherwise only where it helps: on a low stack, and on the one that somebody holds or points at. */
  counted: boolean;
  /** The part of the floor that is in the window. */
  view: RefObject<{ left: number; width: number }>;
  /** Stacks whose name has to stay in the window when the floor moves. */
  players: RefObject<Map<number, Player>>;
  names: RefObject<Map<number, () => void>>;
}

/** What Undo brings back comes box by box, and all of it is there after this time. */
const BACK_MS = 440;
const FIRST_MS = 200;
const MOST = 12;
/** In the run, goods go from the top to the belt in a few bundles, one after the other. */
const BUNDLES = 6;
const BUNDLE_MS = 280;
/** A box that the hand has only just taken off comes back this fast. */
const RECALL_MS = 190;
/** A click may slip this far. */
const CLEAR = 4;
/** Under the floor: the number. */
export const COUNT = 26;
/** The grip on top of a stack: at least as large as a fingertip. */
const GRIP = 46;
const n = (value: number) => value.toLocaleString();
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));
const spoken = (stock: number, by: number) => (by > 0 ? `${n(stock)} in stock, order ${n(by)} more` : `Take ${n(-by)}, ${n(Math.max(0, stock + by))} left`);

interface Hand {
  /** What was in stock when it took hold. The pull is about this number, and is over when there is another one. */
  stock: number;
  /** Units from where it began, with fractions, because a hand does not move in units. */
  by: number;
  y: number;
  pointer?: number;
  live: boolean;
  /** Down (-1) or up (1), as soon as that is clear. */
  way: number;
}

const alike = <T extends object>(a: T, b: T) => (Object.keys(a) as (keyof T)[]).every((key) => Object.is(a[key], b[key])) && Object.keys(a).length === Object.keys(b).length;

const Stack = memo(function Stack({ item, x, width, line, floor, selected, cue, reachable, selects, pulls, lifts, locked, actsRef, handsRef, onStep, craneRef, belt, roof, named, invite, lit, counted, players, view, names }: StackProps) {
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

  const place = useRef({ x, width, line, floor, roof, selected });
  useLayoutEffect(() => { place.current = { x, width, line, floor, roof, selected }; });
  const shownNow = useRef(item.quantity);
  const latest = useRef(item.quantity);
  useLayoutEffect(() => { latest.current = item.quantity; });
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

  const now = useRef<{ end: (keep: boolean) => void }>({ end: () => {} });
  // What changes the count from elsewhere: Undo, a delivery, or somebody in another window.
  const callOff = useRef<(() => void) | null>(null);
  const arriveNow = useCallback(() => {
    callOff.current?.();
    callOff.current = null;
    setLanding(undefined);
    actsRef.current.onAir?.(id, undefined);
  }, [id, actsRef]);
  /** The crane brings what stands between these two counts. No crane brings more than the window can show: to a stack that is higher, it comes down at the edge. */
  const lower = useCallback((from: number, to: number, onLand: () => void, onGone: () => void) => {
    const { x: left, width: w, line: l, floor: f, roof: r, selected: first } = place.current;
    const gauge = measure(sku, to, reorderLevel, w, l);
    const seen = Math.min(to, Math.max(1, Math.floor((f - r - 40) / gauge.perUnit)));
    const low = Math.max(0, Math.min(from, seen - 2 * Math.max(1, Math.round(gauge.units))));
    return craneRef.current!.deliver({ x: left, y: f - seen * gauge.perUnit, width: w, roof: r, ...drawLoad(sku, low, seen, gauge, w, id) }, first, onLand, onGone);
  }, [id, sku, reorderLevel, craneRef]);

  // What was there once is only drawn, with a crane and timers of its own. The real count stays beside it, and every hand and
  // every save goes by that one. Leaving the run always ends on what is in stock now.
  const pastOff = useRef<(() => void) | null>(null);
  const [past, setPast] = useState<number>();
  const pastNow = useRef<number>(undefined);
  useLayoutEffect(() => {
    const all = players.current;
    const draw = (quantity: number | undefined) => { pastNow.current = quantity; setPast(quantity); };
    all.set(id, {
      show: (quantity) => {
        pastOff.current?.();
        pastOff.current = null;
        draw(quantity);
        if (quantity === undefined && !callOff.current && shownNow.current !== latest.current) show(latest.current);
      },
      crane: (quantity) => { pastOff.current = lower(pastNow.current ?? shownNow.current, quantity, () => draw(quantity), () => { pastOff.current = null; }); },
      take: (quantity) => {
        const from = pastNow.current ?? shownNow.current;
        const { x: left, width: w, line: l, floor: f } = place.current;
        const gauge = measure(sku, from, reorderLevel, w, l);
        const [first, last] = [piecesFor(from, gauge.units), piecesFor(quantity, gauge.units)];
        const bundles = clamp(first - last, 1, BUNDLES);
        const after = (i: number) => (i === bundles ? quantity : Math.min(from, (first - Math.round(((first - last) * i) / bundles)) * gauge.units));
        const go = (i: number) => {
          const [low, high] = [after(i + 1), i ? after(i) : from];
          const load = drawLoad(sku, low, high, gauge, w, id);
          belt.current?.sink(id, i, load.svg, w, load.height, left, f - high * gauge.perUnit);
          draw(low);
          if (i + 1 < bundles) timer = window.setTimeout(() => go(i + 1), BUNDLE_MS);
        };
        let timer = 0;
        pastOff.current = () => clearTimeout(timer);
        go(0);
        return (bundles - 1) * BUNDLE_MS + SINK_MS;
      },
    });
    return () => { all.delete(id); };
  }, [id, sku, reorderLevel, players, belt, lower, show]);
  const [again, setAgain] = useState(0);
  useLayoutEffect(() => { // Before the page says anywhere that the goods are there.
    const from = shownNow.current;
    const to = item.quantity;
    if (from === to) return;
    const returns = to > from && actsRef.current.comesBack?.(id);
    if (hand.current) now.current.end(false); // Somebody else changed what this hand is holding, so it has to take hold again.
    if (returns && pastNow.current === undefined && !wantsStillness() && !document.hidden) { // Undo: the boxes come back one by one, and the number with them.
      const { x: at, width: w, line: l, floor: f } = place.current;
      const { units, perUnit } = measure(sku, to, reorderLevel, w, l);
      const [before, after] = [piecesFor(from, units), piecesFor(to, units)];
      const steps = clamp(after - before, 1, MOST);
      const lands = Array.from({ length: steps }, (_, i) => FIRST_MS + ((BACK_MS - FIRST_MS) * (i + 1)) / steps);
      belt.current?.bring(id, sku, lands.slice(0, after - before).map((when, i) => {
        const index = before + Math.floor((i * (after - before)) / steps);
        return { at: when, box: { index, width: w, height: Math.min(units, to - index * units) * perUnit, base: f - index * units * perUnit } };
      }), at);
      // By the clock and not by counting the calls: a slow device skips some, and the last one always says the whole number.
      const began = performance.now();
      const timers: number[] = [];
      const finish = () => {
        timers.forEach(clearTimeout);
        document.removeEventListener('visibilitychange', finish);
        callOff.current = null;
        belt.current?.settle(id);
        if (root.current) show(to);
      };
      const count = () => {
        const passed = performance.now() - began;
        const there = lands.filter((when) => when <= passed + 4).length;
        if (there === steps) finish();
        else if (there) show(Math.round(from + ((to - from) * there) / steps));
      };
      lands.forEach((when) => timers.push(window.setTimeout(count, when)));
      timers.push(window.setTimeout(finish, BACK_MS + 30));
      document.addEventListener('visibilitychange', finish); // Nobody sees the rest of it.
      callOff.current = finish;
      return arriveNow;
    }
    // Only here is it known whether a crane is needed, and that hangs on the hand and on what was just undone.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (to < from || wantsStillness() || pastNow.current !== undefined || !craneRef.current) { show(to); return; }
    setLanding({ units: to - from, down: false });
    actsRef.current.onAir?.(id, from);
    callOff.current = lower(from, to, () => { show(to); actsRef.current.onAir?.(id, undefined); setLanding((now) => now && { ...now, down: true }); }, () => { callOff.current = null; setLanding(undefined); });
    return arriveNow;
  }, [id, sku, item.quantity, again, reorderLevel, craneRef, belt, actsRef, show, arriveNow, lower]);
  // What the hand left there and what the page knows must end up the same, also when nothing was saved.
  const checks = useRef(0);
  const check = () => {
    clearTimeout(checks.current);
    checks.current = window.setTimeout(() => { if (!hand.current && !callOff.current && shownNow.current !== latest.current) setAgain((times) => times + 1); }, 400);
  };
  useEffect(() => () => clearTimeout(checks.current), []);

  /** Someone takes the stack in the hand. Not while another hand is on the floor, and never at a count that is only being played. */
  const take = (from: Partial<Hand>) => {
    if (pastNow.current !== undefined) return false;
    const other = handsRef.current;
    if (other.id !== undefined) {
      if (!other.keyed) return false;
      other.drop?.();
    }
    arriveNow();
    if (shownNow.current !== item.quantity) show(item.quantity);
    hand.current = { stock: item.quantity, by: 0, y: 0, live: false, way: 0, ...from };
    handsRef.current = { id, keyed: from.pointer === undefined, drop: () => now.current.end(false) };
    return true;
  };
  const pullTo = (by: number) => {
    const h = hand.current;
    if (!h) return;
    const { stock } = h;
    const before = Math.round(h.by);
    h.by = Math.max(-stock, by);
    if (!h.live && !h.by) return; // Nobody knows yet which way it goes.
    const way = Math.sign(h.by) || h.way;
    setPull(h.by);
    const whole = Math.round(h.by);
    if (way !== h.way) actsRef.current.onHold?.(id, way, h.pointer === undefined);
    h.way = way;
    h.live = true;
    if (whole !== before) actsRef.current.onCount?.(id, stock + Math.min(whole, 0));
  };
  const end = (keep: boolean) => {
    const h = hand.current;
    if (!h) return;
    hand.current = null;
    if (handsRef.current.id === id) handsRef.current = {};
    setPull(undefined);
    if (!h.live) return;
    const by = keep ? Math.round(h.by) : 0; // As it was shown.
    const counts = !!by && !!actsRef.current.onRelease?.(id, by, h.stock);
    show(h.stock + (counts ? Math.min(by, 0) : 0));
    actsRef.current.onHold?.(id, 0, false);
    if (h.pointer === undefined) actsRef.current.say?.(`${n(shownNow.current)} in stock.`); // Instead of what the keys were about to do.
    check();
  };
  useLayoutEffect(() => { now.current.end = end; });
  // Gone from the floor with a hand on it.
  useEffect(() => () => { if (handsRef.current.id === id) handsRef.current = {}; }, [handsRef, id]);

  const stands = past ?? shown;
  const gauge = useMemo(() => measure(sku, stands, reorderLevel, width, line), [sku, stands, reorderLevel, width, line]);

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
    pullTo(pulledBy(h.y - e.clientY, h.stock, gauge.perUnit));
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
    if (!slides) actsRef.current.say?.(total ? `${spoken(hand.current!.stock, total)}. Enter saves.` : `${n(shownNow.current)} in stock.`);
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

  const pulled = Math.max(-stands, pull ?? 0);
  const by = Math.round(pulled);
  const units = stands + Math.min(by, 0);
  const low = isLow({ quantity: units, reorderLevel });

  // The card names the chosen stack. This is for the one under the pointer, and for what the hand has pulled.
  const invites = !!invite && selected && cue && !live;
  const says = invites ? invite : by ? `${by < 0 ? '−' : '+'}${n(Math.abs(by))}` : live ? '' : lifts && selected ? item.name : over && !named && !(selected && !cue) ? item.name : '';
  /** Keeps it inside the window. Its width is read once for each length. */
  const fit = useCallback(() => {
    const element = tag.current;
    if (!element) return;
    const { left, width: wide } = view.current;
    const middle = place.current.x + place.current.width / 2;
    const half = element.offsetWidth / 2;
    const from = element.dataset.invites ? place.current.x - 4 : left + 8; // The invitation leaves the words "Reorder level" free.
    const gone = middle < left - 4 || middle > left + wide + 4;
    element.toggleAttribute('data-gone', gone);
    element.style.setProperty('--shift', `${gone ? 0 : Math.min(Math.max(0, from + half - middle), left + wide - 8 - half - middle)}px`);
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
  const left = stands + Math.min(pulled, 0);
  const top = piecesFor(left, gauge.units) - 1;
  const from = Math.max(0, top) * gauge.units;
  const to = Math.min(stands, from + gauge.units);
  const far = pulled < 0 && top >= 0 && to > from ? 1 - (left - from) / (to - from) : 0;
  const tips = far > 0.001 && (to * gauge.perUnit) < floor;
  const standing = pulled >= 0 ? stands : top < 0 ? 0 : tips ? from : to;
  const drawn = useMemo(() => drawStack(sku, standing, gauge, width, id, floor + 12), [sku, id, standing, gauge, width, floor]);
  const html = useMemo(() => ({ __html: drawn.svg }), [drawn.svg]);
  const boxOf = (index: number, most = stands): Box => {
    const [low, high] = [index * gauge.units, Math.min(most, (index + 1) * gauge.units)];
    return { index, width, height: (high - low) * gauge.perUnit, base: floor - low * gauge.perUnit };
  };
  const tipping = tips ? boxOf(top) : undefined;
  const height = Math.min(left * gauge.perUnit, floor + 12);
  const expected = past !== undefined ? 0 : item.ordered + (landing && !landing.down ? landing.units : 0) + Math.max(pulled, 0);
  const outline = Math.min(expected * gauge.perUnit, Math.max(0, floor - height - GRIP - 40));
  const pieces = outline ? Math.min(80, Math.ceil(outline / Math.max(gauge.pieceHeight, 4) - 0.35)) : 0;
  const shadow = useMemo(() => ({ __html: pieces ? drawOrdered(sku, pieces, width - 8, Math.max(gauge.pieceHeight, 4), id) : '' }), [sku, pieces, width, gauge.pieceHeight, id]);

  // Each box that goes or comes is felt by the hand that does it. What goes falls on the belt.
  const last = useRef({ top, pieces, stands, pulled: false });
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { top, pieces, stands, pulled: live };
    if (!before.pulled) return;
    for (let k = before.top; k > top && k > before.top - MOST; k--) belt.current?.drop(id, sku, boxOf(k, before.stands), x, k === before.top ? TIP : 0);
    if (top > before.top) {
      const known = belt.current?.recall(id, top + 1, boxOf, x, RECALL_MS) ?? [];
      for (let k = top; k > before.top && k > top - 4; k--) {
        const box = k === top && tips ? loose.current?.querySelector('[data-tips]') : goods.current?.children[k];
        if (known.includes(k)) box?.animate?.([{ opacity: 0 }, { opacity: 0 }], RECALL_MS);
        else if (live) dropOn(box);
      }
    }
    if (!live) return;
    for (let k = pieces - 1, i = 0; k >= before.pieces && i < 4; k--, i++) dropOn(outlined.current?.children[k]);
    if (top !== before.top || pieces > before.pieces) navigator.vibrate?.(6);
  });
  const gripped = selected && pulls;
  const summit = clamp(floor - height - outline, GRIP + 6, floor);
  const under = summit < GRIP + 44; // No room above the grip for what it says.
  const body = Math.max(shown * gauge.perUnit, stands * gauge.perUnit, line * 0.8, 44);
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
      <span className={`${styles.count} ${counted || low || past !== undefined || over || live || (selected && !cue) ? '' : styles.quiet}`} style={{ top: floor + 5 }} aria-hidden="true"><b data-count={id} className={lit ? styles.lit : undefined}>{n(units)}</b></span>
      {named && <span className={styles.name} style={{ top: floor + COUNT }} aria-hidden="true">{item.name}</span>}
      {says && (
        <span ref={tag} data-invites={invites || undefined} className={`${styles.tag} ${by ? styles.units : ''} ${invites ? styles.invite : ''} ${under ? styles.under : ''} ${landing ? styles.landing : ''}`} style={{ '--y': `${under ? summit : summit - (gripped ? GRIP : 0)}px` } as CSSProperties} aria-hidden="true">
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
