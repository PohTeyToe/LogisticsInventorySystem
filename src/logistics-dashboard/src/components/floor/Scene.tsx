import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { ArrowUpDown, ChevronRight, ChevronsLeft, Move } from 'lucide-react';
import { drawingOf } from './goods';
import type { FloorGroup, SceneItem } from './plan';
import RackBlock from './RackBlock';
import { drawStack, isLow, landed, levels, unitsPerPiece, wantsStillness } from './stack';
import styles from './Scene.module.css';

interface SceneProps {
  items: SceneItem[];
  /** The groups from left to right. */
  groups: (FloorGroup & { note?: ReactNode; warning?: string; title?: string })[];
  /** Which of them are here already. All of them when it is left out. */
  present?: Set<number>;
  selectedId?: number;
  /** The stack that is being pulled, and the units it had without that. */
  pulled?: { id: number; stock: number };
  /** Units that a delivery has just put on a stack. */
  arrived?: { id: number; units: number };
  onSelect?: (id: number) => void;
  /** The stack is being pulled, so far by this many units. */
  onPull?: (id: number, by: number) => void;
  /** Let go after this many units. None when it was given up. */
  onRelease?: (id: number, by: number) => void;
  /** What to say beside the handle to someone with a finger who has not pulled one yet. */
  hint?: string;
  /** Someone swiped over the handle, or did not hold it first. */
  onMiss?: () => void;
  /** Tells how many units a stack shows while its pieces come and go one by one. */
  onCount?: (id: number, quantity: number) => void;
  /** The whole stack is picked up to be carried away, instead of pulled up and down. */
  onLift?: (id: number, e: PointerEvent) => void;
  /** Products that are not drawn, because they are far from the yellow. */
  rest?: { count: number; onOpen: () => void };
  /** Room to leave above the tallest stack, under the heading on the left and under the label on the right. */
  headroom?: number;
  title?: { share: number; height: number };
  label?: { width: number; height: number };
  /** A phone: wide stacks with upright names, in a row that is swiped. */
  narrow?: boolean;
}

const GAP = 24;
const COUNT = 26;
const REST = 148;
/** A finger has to rest on the handle this long before it pulls, and stay within this many pixels. */
const HOLD_MS = 350;
const SLIP = 9;
/** A pull starts when it has gone this far, and more up or down than aside. */
const CLEAR = 4;

type Sizes = { names: number; caption: number; map: number; pad: number; tail: number; least: number };
/** `least` is the width at which a count can still be read. A floor that is too small for it is moved sideways, with a map. */
const WIDE: Sizes = { names: 118, caption: 26, map: 44, pad: 28, tail: 116, least: 31 };
const MIDDLE: Sizes = { names: 124, caption: 28, map: 44, pad: 20, tail: 104, least: 42 };
const NARROW: Sizes = { names: 46, caption: 24, map: 44, pad: 14, tail: 70, least: 58 };

/** How much wider the name of a group is than its stacks and the gap after them. Nothing follows the last one. */
function shortage(groups: SceneProps['groups'], width: number) {
  const letters = (group: SceneProps['groups'][number]) => (group.name.length + (typeof group.note === 'string' ? group.note.length + 1 : 0)) * 6.7;
  return groups.map((group, i) => (i === groups.length - 1 || !group.ids.length ? 0 : Math.max(0, letters(group) + 8 - group.ids.length * width - GAP)));
}

/** Pieces in the air. They live outside React: each is there for a moment and nothing depends on it. */
function toss(layer: HTMLElement | null, piece: { sku: string; x: number; y: number; width: number; height: number; index: number }, falling: boolean) {
  if (!layer?.animate) return;
  const outer = document.createElement('div');
  outer.className = styles.piece;
  outer.style.cssText = `left:${piece.x}px;top:${piece.y}px`;
  outer.innerHTML = `<svg width="${piece.width}" height="${piece.height}" overflow="visible">${drawingOf(piece.sku)(piece.width, piece.height, piece.index)}</svg>`;
  layer.append(outer);
  const inner = outer.firstElementChild!;
  const spread = Math.sin(piece.index * 7.3);
  if (falling) {
    const from = -piece.y - piece.height - 40;
    inner.animate([{ transform: `translateY(${from}px) rotate(${spread * 5}deg)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.5,0,1,.7)' })
      .finished.then(() => outer.remove(), () => outer.remove());
    return;
  }
  const time = 820;
  outer.animate([{ transform: 'none' }, { transform: `translateX(${110 + spread * 50 + (piece.index % 3) * 26}px)` }], { duration: time, fill: 'forwards', easing: 'linear' });
  inner.animate(
    [
      { transform: 'none', easing: 'cubic-bezier(.2,.6,.4,1)' },
      { transform: `translateY(${-64 - spread * 18}px) rotate(${70 + spread * 40}deg)`, offset: 0.36, easing: 'cubic-bezier(.6,0,.9,.6)' },
      { transform: `translateY(${layer.clientHeight - piece.y + 60}px) rotate(${240 + spread * 90}deg)` },
    ],
    { duration: time, fill: 'forwards' },
  ).finished.then(() => outer.remove(), () => outer.remove());
}

/** The edge of the yellow. It is struck like a string where a stack goes through it. */
function useEdge(width: number) {
  const ref = useRef<SVGPathElement>(null);
  const frame = useRef(0);
  const strike = useCallback((at: number, force: number) => {
    const path = ref.current;
    if (!path || wantsStillness()) return;
    cancelAnimationFrame(frame.current);
    const started = performance.now();
    const draw = (now: number) => {
      const t = (now - started) / 1000;
      if (t > 1.3) { path.setAttribute('d', `M0 40H${width}V80H0Z`); return; }
      let d = '';
      for (let x = 0; x <= width + 16; x += 16) {
        const away = Math.abs(x - at);
        const reach = Math.exp(-((away / (90 + t * 700)) ** 2));
        d += `${d ? 'L' : 'M'}${x} ${(40 + force * reach * Math.exp(-3.4 * t) * Math.cos(t * 34 - away / 60)).toFixed(1)}`;
      }
      path.setAttribute('d', `${d}V80H0Z`);
      frame.current = requestAnimationFrame(draw);
    };
    frame.current = requestAnimationFrame(draw);
  }, [width]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return { ref, strike };
}

interface StackProps extends Pick<SceneProps, 'onSelect' | 'onPull' | 'onRelease' | 'onMiss' | 'onCount' | 'onLift'> {
  item: SceneItem;
  x: number;
  width: number;
  line: number;
  floor: number;
  order: number;
  narrow: boolean;
  nameTop: number;
  selected: boolean;
  dragging: boolean;
  /** Its units without the pull. */
  stock: number;
  arrived?: number;
  hint?: string;
  /** One stack takes the Tab key. The arrows go on from there. */
  reachable: boolean;
  onStep: (from: number, by: number) => void;
  layer: RefObject<HTMLDivElement | null>;
  strike: (at: number, force: number) => void;
}

const Stack = memo(function Stack({
  item, x, width, line, floor, order, narrow, nameTop, selected, dragging, stock, arrived, hint, reachable, onStep, layer, strike, onSelect, onPull, onRelease, onMiss, onCount, onLift,
}: StackProps) {
  const [shown, setShown] = useState(item.quantity);
  const [falls] = useState(() => !landed.has(item.sku));
  // What was on order from the start waits until its stack has landed. A new order shows at once.
  const [firstIncoming] = useState(item.incoming);
  useEffect(() => { landed.add(item.sku); }, [item.sku]);
  const shownNow = useRef(item.quantity);
  const place = useRef({ x, width, line, floor });
  useLayoutEffect(() => { place.current = { x, width, line, floor }; });

  // Pieces leave and arrive one after another, whoever moved them: this page, another tab or a delivery.
  useEffect(() => {
    const from = shownNow.current;
    const to = item.quantity;
    if (from === to) return;
    const show = (quantity: number) => {
      const wasLow = isLow({ quantity: shownNow.current, reorderLevel: item.reorderLevel });
      shownNow.current = quantity;
      setShown(quantity);
      onCount?.(item.id, quantity);
      const low = isLow({ quantity, reorderLevel: item.reorderLevel });
      if (low !== wasLow) strike(place.current.x + place.current.width / 2, low ? 34 : -16);
    };
    if (wantsStillness()) { show(to); return; }

    const out = to < from;
    const units = unitsPerPiece(item.sku, item.reorderLevel, place.current.width, place.current.line);
    const count = Math.max(1, Math.min(dragging ? 2 : 14, Math.ceil(Math.abs(to - from) / units)));
    const throwPiece = (at: number, index: number) => {
      const { x: left, width: w, line: l, floor: f } = place.current;
      const top = f - Math.min(levels(at, item.reorderLevel) * l, f);
      const height = Math.max(5, Math.min(units * (l / Math.max(item.reorderLevel, 1)), 60));
      toss(layer.current, { sku: item.sku, x: left + 1.5, y: out ? top : top - height, width: w - 3, height, index }, !out);
    };
    if (dragging) {
      if (out) for (let i = 0; i < count; i++) throwPiece(from, to * 3 + i);
      show(to);
      return;
    }
    const timers: number[] = [];
    for (let i = 1; i <= count; i++) {
      const next = Math.round(from + ((to - from) * i) / count);
      const before = Math.round(from + ((to - from) * (i - 1)) / count);
      timers.push(window.setTimeout(() => { throwPiece(before, i); if (out) show(next); }, (i - 1) * 80));
      if (!out) timers.push(window.setTimeout(() => show(next), (i - 1) * 80 + 290));
    }
    return () => timers.forEach(clearTimeout);
  }, [item.id, item.quantity, item.reorderLevel, item.sku, dragging, layer, strike, onCount]);

  const drawn = useMemo(() => drawStack(item.sku, shown, item.reorderLevel, width, line, item.id, floor + 12), [item.sku, item.id, item.reorderLevel, shown, width, line, floor]);
  const low = isLow({ quantity: shown, reorderLevel: item.reorderLevel });
  const incoming = levels(item.incoming, item.reorderLevel) * line;

  // A pull is counted in units from where it began, not to a count, because the count can change under it: somewhere else
  // someone takes a unit too, and then both have to stand. Keys can repeat faster than the page is drawn.
  const pull = useRef<{ by: number; x: number; y: number; live: boolean } | null>(null);
  const [held, setHeld] = useState(false);
  const [touched, setTouched] = useState(false); // It grows while the finger rests on it, until it is held.
  const typed = useRef(0);
  const hold = useRef(0);
  const now = useRef({ stock, onRelease, onPull });
  useLayoutEffect(() => { now.current = { stock, onRelease, onPull }; });
  const pullBy = (by: number) => {
    if (!pull.current) return;
    pull.current.by = Math.max(-now.current.stock, by);
    now.current.onPull?.(item.id, pull.current.by);
  };
  const end = useCallback((keep: boolean) => {
    clearTimeout(typed.current);
    clearTimeout(hold.current);
    const last = pull.current;
    pull.current = null;
    setHeld(false);
    setTouched(false);
    if (last?.live) now.current.onRelease?.(item.id, keep ? last.by : 0);
  }, [item.id]);

  const grab = (e: PointerEvent) => {
    if (e.button !== 0) return;
    if (onLift) { onLift(item.id, e); return; }
    end(true); // What the keys had asked for until now.
    e.currentTarget.setPointerCapture(e.pointerId);
    pull.current = { by: 0, x: e.clientX, y: e.clientY, live: false };
    if (e.pointerType === 'touch') {
      setTouched(true);
      hold.current = window.setTimeout(() => setHeld(true), HOLD_MS);
    } else setHeld(true);
  };
  const drag = (e: PointerEvent) => {
    const start = pull.current;
    if (!start) return;
    const down = e.clientY - start.y;
    const aside = Math.abs(e.clientX - start.x);
    if (!start.live) {
      if (!held) { if (Math.hypot(down, aside) > SLIP) { end(false); onMiss?.(); } return; }
      if (Math.abs(down) < CLEAR || Math.abs(down) < aside) return;
      start.live = true;
    }
    pullBy(Math.round((-down * Math.max(item.reorderLevel, 1)) / line));
  };
  const press = (e: KeyboardEvent) => {
    const step = unitsPerPiece(item.sku, item.reorderLevel, width, line);
    const by = { ArrowDown: -1, ArrowLeft: -1, ArrowUp: 1, ArrowRight: 1, PageDown: -step * 3, PageUp: step * 3, Home: -Infinity }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    pull.current ??= { by: 0, x: 0, y: 0, live: true };
    pullBy(pull.current.by + by);
    clearTimeout(typed.current);
    typed.current = window.setTimeout(() => end(true), 700);
  };
  // Escape gives a pull up, wherever the focus is.
  useEffect(() => {
    if (!dragging) return;
    const leave = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } };
    window.addEventListener('keydown', leave, true);
    return () => window.removeEventListener('keydown', leave, true);
  }, [dragging, end]);
  // A finger that is held on the handle pulls it. One that goes over it scrolls the page, as anywhere else. The browser
  // decides at the first touch whether the page may stop it from scrolling, so this listens before that.
  const grip = useRef<HTMLSpanElement>(null);
  const isHeld = useRef(false);
  useLayoutEffect(() => { isHeld.current = held; }, [held]);
  useEffect(() => {
    const element = grip.current;
    if (!element) return;
    const stay = (e: TouchEvent) => { if (isHeld.current && e.cancelable) e.preventDefault(); };
    element.addEventListener('touchmove', stay, { passive: false });
    return () => element.removeEventListener('touchmove', stay);
  }, [selected]);

  const gripTop = Math.max(floor - drawn.height, 44);
  return (
    <div
      className={`${styles.stack} ${selected ? styles.selected : ''} ${low ? styles.low : ''} ${narrow ? styles.upright : ''}`}
      style={{ transform: `translateX(${x}px)`, width, zIndex: dragging ? 6 : selected ? 3 : undefined }}
      data-stack={item.id}
    >
      <button
        type="button"
        className={styles.hit}
        style={{ top: Math.max(0, floor - Math.max(drawn.height, line) - 10) }}
        disabled={!onSelect}
        aria-pressed={selected}
        tabIndex={reachable ? 0 : -1}
        aria-label={`${item.name}: ${item.quantity.toLocaleString()} in stock, reorder at ${item.reorderLevel.toLocaleString()}${isLow(item) ? ', needs reordering' : ''}${item.incoming ? `, ${item.incoming.toLocaleString()} on order` : ''}`}
        onClick={() => onSelect?.(item.id)}
        onPointerDown={onLift && ((e) => { if (e.pointerType === 'mouse' && e.button === 0) onLift(item.id, e); })}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (by) { e.preventDefault(); onStep(item.id, by); }
        }}
      />
      {incoming > 0 && (
        <span
          className={`${styles.incoming} ${falls && item.incoming === firstIncoming ? styles.later : ''}`}
          style={{ bottom: `calc(100% - ${floor - drawn.height}px)`, height: incoming }}
        />
      )}
      <svg
        className={`${styles.goods} ${falls ? styles.falls : ''}`}
        style={{ top: floor - drawn.height, animationDelay: `${order * 22}ms` }}
        width={width}
        height={drawn.height}
        overflow="visible"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: drawn.svg }}
      />
      <span className={styles.count} style={{ top: floor + 5 }} aria-hidden="true">{shown.toLocaleString()}</span>
      <span className={styles.name} style={{ top: nameTop }} aria-hidden="true">{item.name}</span>
      {arrived !== undefined && <span className={styles.arrived} style={{ top: gripTop }} aria-hidden="true">+{arrived.toLocaleString()} delivered</span>}
      {hint && !dragging && arrived === undefined && gripTop > 74 && <span className={styles.hint} style={{ top: gripTop }} aria-hidden="true">{held ? 'Now pull' : hint}</span>}
      {selected && onLift && (
        <span className={styles.grip} style={{ top: gripTop }} onPointerDown={grab} aria-hidden="true"><i><Move size={16} strokeWidth={2.6} /></i></span>
      )}
      {selected && onPull && (
        <span
          ref={grip}
          className={`${styles.grip} ${styles.pull} ${held ? styles.held : touched ? styles.touched : ''}`}
          style={{ top: gripTop }}
          role="slider"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`Units of ${item.name}`}
          aria-valuemin={0}
          aria-valuemax={Math.max(item.quantity, item.reorderLevel * 6)}
          aria-valuenow={item.quantity}
          onPointerDown={grab}
          onPointerMove={drag}
          onPointerUp={() => end(true)}
          onPointerCancel={() => end(false)}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={press}
        >
          <i>{dragging ? item.quantity.toLocaleString() : <ArrowUpDown size={16} strokeWidth={2.6} aria-hidden="true" />}</i>
        </span>
      )}
    </div>
  );
});

/** Where the window stands on a floor that is wider than it, with every stack in small. */
function FloorMap({ items, places, full, view, scroller }: {
  items: SceneItem[]; places: Map<number, number>; full: number; view: { left: number; width: number }; scroller: RefObject<HTMLDivElement | null>;
}) {
  const go = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === 'pointermove' && !e.buttons) return;
    const box = e.currentTarget.getBoundingClientRect();
    scroller.current?.scrollTo({ left: ((e.clientX - box.left) / box.width) * full - view.width / 2 });
  };
  return (
    <svg className={styles.map} viewBox={`0 0 ${full} 24`} preserveAspectRatio="none" onPointerDown={go} onPointerMove={go} aria-hidden="true">
      {items.map((item) => {
        const height = Math.max(2, Math.min(levels(item.quantity, item.reorderLevel), 6) * 3.6);
        return <rect key={item.id} x={(places.get(item.id) ?? 0) + 8} y={23 - height} width={full / items.length / 2} height={height} />;
      })}
      <rect className={styles.view} x={view.left} y="0" width={view.width} height="24" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Products as stacks on one floor. All stacks share one scale: how often the stock covers the reorder level. */
export default function Scene({
  items, groups, present, selectedId, pulled, arrived, hint, onSelect, onPull, onRelease, onMiss, onCount, onLift, rest, headroom = 150, title, label, narrow = false,
}: SceneProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1440, height: 720 });
  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => { if (element.clientWidth) setSize({ width: element.clientWidth, height: element.clientHeight }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const middle = !narrow && size.width <= 1100;
  const { names, caption: captionHeight, map: mapHeight, pad, tail, least } = narrow ? NARROW : middle ? MIDDLE : WIDE;
  const caption = captionHeight + (groups.some((group) => group.warning) ? 17 : 0);
  const blocks = groups.length + (rest ? 1 : 0);
  const free = size.width - pad - tail - GAP * Math.max(blocks - 1, 0) - (rest ? REST : 0);
  const each = (room: number) => Math.min(66, Math.max(least, room / Math.max(items.length, 1)));
  // Narrower stacks leave some captions more to ask for. Twice is close enough.
  const asks = (at: number) => shortage(groups, at).reduce((sum, more) => sum + more, 0);
  const width = each(free - asks(each(free - asks(each(free)))));
  const map = narrow || free - asks(width) < items.length * width - 1 ? mapHeight : 0;
  const floor = size.height - (COUNT + names + caption + map + 8);
  const nameTop = floor + COUNT + (narrow ? 2 : caption + 4);
  const captionTop = floor + COUNT + (narrow ? names + 2 : 2);

  const { places, spans, restAt, total } = useMemo(() => {
    const short = shortage(groups, width);
    const at = new Map<number, number>();
    let x = pad;
    const block = rest && !narrow ? x : undefined;
    if (block !== undefined) x += REST + GAP;
    const ranges: { x: number; width: number }[] = [];
    for (const group of groups) {
      const from = x;
      for (const id of group.ids) { at.set(id, x); x += width; }
      x += short[ranges.length];
      ranges.push({ x: from, width: x - from });
      if (group.ids.length) x += GAP;
    }
    const last = rest && narrow ? x : undefined;
    if (last !== undefined) x += REST + GAP;
    return { places: at, spans: ranges, restAt: block ?? last, total: x - GAP + tail };
  }, [groups, width, pad, tail, narrow, rest]);

  // The scale is measured from the stock that was there when these stacks were put here, so that it stays put while
  // they shrink and grow. On a phone the low ones matter, and the tall ones go out at the top.
  const [scale, setScale] = useState<{ groups: typeof groups; items: SceneItem[] }>({ groups, items });
  if (scale.groups !== groups || scale.items.length !== items.length) setScale({ groups, items });
  const line = useMemo(() => {
    const highest = (list: SceneItem[], orders: number) => Math.max(3.4, ...list.map((i) => levels(i.quantity + i.incoming * orders, i.reorderLevel)));
    // While the stock is brought in there is text above it. Later, only the low stacks matter on a phone.
    if (narrow) return Math.max(24, Math.min(84, present ? (floor - headroom) / highest(scale.items, 0) : floor / 3.3));
    const at = (i: SceneItem) => places.get(i.id) ?? 0;
    const left = title ? scale.items.filter((i) => at(i) + width / 2 < size.width * title.share) : [];
    const under = label ? scale.items.filter((i) => at(i) + width > size.width - label.width - 40) : [];
    return Math.max(24, Math.min(
      84,
      (floor - headroom) / highest(scale.items, 0),
      (floor - 12) / highest(scale.items, 1),
      title && left.length ? (floor - title.height) / highest(left, 1) : Infinity,
      label && under.length ? (floor - label.height) / highest(under, 1) : Infinity,
    ));
  }, [narrow, present, floor, headroom, title, label, scale, places, width, size.width]);

  const neighbours = useRef({ places, onSelect });
  useLayoutEffect(() => { neighbours.current = { places, onSelect }; });
  const step = useCallback((from: number, by: number) => {
    const row = [...neighbours.current.places].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    const to = row[row.indexOf(from) + by];
    if (to === undefined) return;
    neighbours.current.onSelect?.(to);
    scroller.current?.querySelector<HTMLElement>(`[data-stack="${to}"] button`)?.focus({ preventScroll: true });
  }, []);

  const full = Math.max(total, size.width);
  const wide = full > size.width + 1;
  // On a short screen the yellow is too thin for the label's two lines.
  const thin = !narrow && line < 40;
  const atEnd = left >= full - size.width - 8;
  const { ref: edge, strike } = useEdge(full);

  // Brings the chosen stack into view, unless it already is.
  const chosenAt = selectedId === undefined ? undefined : places.get(selectedId);
  useEffect(() => {
    const element = scroller.current;
    if (chosenAt === undefined || !element?.scrollTo || full <= size.width + 1) return;
    const { scrollLeft, clientWidth } = element;
    if (chosenAt >= scrollLeft + 4 && chosenAt + width <= scrollLeft + clientWidth - 4) return;
    element.scrollTo({ left: chosenAt - clientWidth * 0.42, behavior: wantsStillness() ? 'instant' : 'smooth' });
  }, [chosenAt, full, size.width, width]);

  return (
    <div className={`${styles.frame} ${middle ? styles.middle : ''}`}>
      <div
        className={styles.scroller}
        ref={scroller}
        role="group"
        aria-label="Stock floor. The left and right arrows go from stack to stack."
        onScroll={wide ? (e) => setLeft(e.currentTarget.scrollLeft) : undefined}
      >
        <div className={styles.floor} style={{ width: full }}>
          <div className={styles.zone} style={{ top: floor - line }} />
          <svg className={styles.edge} style={{ top: floor - line - 40 }} width={full} height={80} aria-hidden="true"><path ref={edge} d={`M0 40H${full}V80H0Z`} /></svg>
          <div className={styles.ground} style={{ top: floor }} />
          <div className={`${styles.level} ${thin ? styles.oneLine : ''}`} style={{ top: floor - line + (thin ? (line - 13) / 2 : 6) }}>Reorder level</div>
          {rest && restAt !== undefined && <RackBlock count={rest.count} onOpen={rest.onOpen} style={{ left: restAt, width: REST, bottom: size.height - floor }} />}
          {items.map((item) => (!present || present.has(item.id)) && places.has(item.id) && (
            <Stack
              key={item.id}
              item={item}
              x={places.get(item.id)!}
              width={width}
              line={line}
              floor={floor}
              order={present ? 0 : Math.min(places.get(item.id)! / width, 40)}
              narrow={narrow}
              nameTop={nameTop}
              selected={item.id === selectedId}
              dragging={item.id === pulled?.id}
              stock={item.id === pulled?.id ? pulled.stock : item.quantity}
              arrived={item.id === arrived?.id ? arrived.units : undefined}
              hint={item.id === selectedId ? hint : undefined}
              reachable={selectedId === undefined || !places.has(selectedId) || item.id === selectedId}
              onStep={step}
              layer={layer}
              strike={strike}
              onSelect={onSelect}
              onPull={onPull}
              onRelease={onRelease}
              onMiss={onMiss}
              onCount={onCount}
              onLift={onLift}
            />
          ))}
          {groups.map((group, i) => spans[i]?.width > 0 && (
            <div key={group.name} className={styles.group} style={{ left: spans[i].x, width: spans[i].width - 4, top: captionTop }} title={group.title}>
              <span><b>{group.name}</b> {group.note}</span>
              {group.warning && <strong>{group.warning}</strong>}
            </div>
          ))}
          <div className={styles.air} ref={layer} aria-hidden="true" />
        </div>
      </div>
      {wide && (
        <div className={styles.more}>
          <FloorMap items={items} places={places} full={full} view={{ left, width: size.width }} scroller={scroller} />
          <button type="button" aria-label={atEnd ? 'Back to the first stacks' : 'Show the next stacks'} onClick={() => scroller.current?.scrollTo({ left: atEnd ? 0 : left + size.width * 0.8, behavior: wantsStillness() ? 'instant' : 'smooth' })}>
            {atEnd ? <ChevronsLeft size={22} strokeWidth={2.4} /> : <ChevronRight size={24} strokeWidth={2.6} />}
          </button>
        </div>
      )}
    </div>
  );
}
