import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { drawingOf } from './goods';
import { drawStack, isLow, landed, levels, unitsPerPiece, wantsStillness } from './stack';
import styles from './Scene.module.css';

export interface SceneItem {
  id: number;
  sku: string;
  name: string;
  quantity: number;
  reorderLevel: number;
  /** Units in orders that have not arrived. */
  incoming: number;
  group: string;
}

interface SceneProps {
  items: SceneItem[];
  /** The groups from left to right, and what stands under each. */
  groups: { name: string; note?: ReactNode }[];
  /** Which of them are here already. All of them when it is left out. */
  present?: Set<number>;
  selectedId?: number;
  draggingId?: number;
  onSelect?: (id: number) => void;
  /** The stack is being pulled to this many units. */
  onPull?: (id: number, quantity: number) => void;
  onRelease?: (id: number) => void;
  /** Room to leave above the tallest stack. */
  headroom?: number;
}

const GAP = 24;
const COUNT = 26;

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

interface StackProps {
  item: SceneItem;
  x: number;
  width: number;
  line: number;
  floor: number;
  order: number;
  named: boolean;
  selected: boolean;
  dragging: boolean;
  /** One stack takes the Tab key. The arrows go on from there. */
  reachable: boolean;
  onStep: (from: number, by: number) => void;
  layer: RefObject<HTMLDivElement | null>;
  strike: (at: number, force: number) => void;
  onSelect?: SceneProps['onSelect'];
  onPull?: SceneProps['onPull'];
  onRelease?: SceneProps['onRelease'];
}

const Stack = memo(function Stack({ item, x, width, line, floor, order, named, selected, dragging, reachable, onStep, layer, strike, onSelect, onPull, onRelease }: StackProps) {
  const [shown, setShown] = useState(item.quantity);
  const [falls] = useState(() => !landed.has(item.sku));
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
  }, [item.quantity, item.reorderLevel, item.sku, dragging, layer, strike]);

  const drawn = useMemo(() => drawStack(item.sku, shown, item.reorderLevel, width, line, item.id, floor), [item.sku, item.id, item.reorderLevel, shown, width, line, floor]);
  const low = isLow({ quantity: shown, reorderLevel: item.reorderLevel });
  const incoming = levels(item.incoming, item.reorderLevel) * line;

  const pull = useRef<{ y: number; quantity: number } | null>(null);
  const grab = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pull.current = { y: e.clientY, quantity: item.quantity };
  };
  const drag = (e: PointerEvent) => {
    if (!pull.current) return;
    const perPixel = Math.max(item.reorderLevel, 1) / line;
    onPull?.(item.id, Math.max(0, Math.round(pull.current.quantity - (e.clientY - pull.current.y) * perPixel)));
  };
  const letGo = () => { if (pull.current) { pull.current = null; onRelease?.(item.id); } };
  const typed = useRef(0);
  const latest = useRef(item.quantity); // Keys can repeat faster than the page is drawn.
  useLayoutEffect(() => { latest.current = item.quantity; }, [item.quantity]);
  const press = (e: KeyboardEvent) => {
    const step = unitsPerPiece(item.sku, item.reorderLevel, width, line);
    const by = { ArrowDown: -1, ArrowLeft: -1, ArrowUp: 1, ArrowRight: 1, PageDown: -step * 3, PageUp: step * 3, Home: -item.quantity }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    latest.current = Math.max(0, latest.current + by);
    onPull?.(item.id, latest.current);
    clearTimeout(typed.current);
    typed.current = window.setTimeout(() => onRelease?.(item.id), 700);
  };

  return (
    <div className={`${styles.stack} ${selected ? styles.selected : ''} ${low ? styles.low : ''}`} style={{ transform: `translateX(${x}px)`, width, zIndex: dragging ? 6 : selected ? 3 : undefined }} data-stack={item.id}>
      <button
        type="button"
        className={styles.hit}
        style={{ top: Math.max(0, floor - Math.max(drawn.height, line) - 10) }}
        disabled={!onSelect}
        aria-pressed={selected}
        tabIndex={reachable ? 0 : -1}
        aria-label={`${item.name}: ${item.quantity.toLocaleString()} in stock, reorder at ${item.reorderLevel.toLocaleString()}${low ? ', needs reordering' : ''}${item.incoming ? `, ${item.incoming.toLocaleString()} on order` : ''}`}
        onClick={() => onSelect?.(item.id)}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (by) { e.preventDefault(); onStep(item.id, by); }
        }}
      />
      {incoming > 0 && (
        <span className={`${styles.incoming} ${falls ? styles.later : ''}`} style={{ bottom: `calc(100% - ${floor - drawn.height}px)`, height: incoming }} />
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
      {named && <span className={styles.name} style={{ top: floor + COUNT + 2 }} aria-hidden="true">{item.name}</span>}
      {selected && onPull && (
        <span
          className={styles.grip}
          style={{ top: floor - drawn.height }}
          role="slider"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`Units of ${item.name}`}
          aria-valuemin={0}
          aria-valuemax={Math.max(item.quantity, item.reorderLevel * 6)}
          aria-valuenow={item.quantity}
          onPointerDown={grab}
          onPointerMove={drag}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          onKeyDown={press}
        >
          <i>{dragging ? item.quantity.toLocaleString() : '↕'}</i>
        </span>
      )}
    </div>
  );
});

/** Every product as a stack on one floor. All stacks share one scale: how often the stock covers the reorder level. */
export default function Scene({ items, groups, present, selectedId, draggingId, onSelect, onPull, onRelease, headroom = 150 }: SceneProps) {
  const frame = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1440, height: 720 });
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => { if (element.clientWidth) setSize({ width: element.clientWidth, height: element.clientHeight }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const narrow = size.width < 720;
  const pad = narrow ? 18 : 28;
  const tail = narrow ? 88 : 104;
  const names = narrow ? 0 : 122; // On a phone the label under the floor has the name, and the stacks need the room.
  const below = COUNT + names + (narrow ? 38 : 46);
  const floor = size.height - below;

  // Measured from the first stock, so that the scale stays put while stacks shrink and grow.
  const [tallest, withOrders] = useMemo(
    () => [0, 1].map((orders) => Math.min(8, Math.max(4, ...items.map((i) => levels(i.quantity + i.incoming * orders, i.reorderLevel))))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items.length],
  );
  // On a phone what is on order may go out at the top. The stock itself never does.
  const line = Math.max(24, Math.min(84, (floor - headroom) / tallest, narrow ? Infinity : (floor - 12) / withOrders));
  const width = Math.min(64, Math.max(narrow ? 44 : 34, (size.width - pad - tail - GAP * Math.max(groups.length - 1, 0)) / Math.max(items.length, 1)));

  const { places, spans, total } = useMemo(() => {
    const byGroup = groups.map((group) => items.filter((i) => i.group === group.name)).map((members) => [...members].sort((a, b) => a.id - b.id));
    const count = items.length;
    let x = pad;
    let before = 0;
    const at = new Map<number, number>();
    const ranges: { x: number; width: number }[] = [];
    for (const members of byGroup) {
      // One hill: stacks rise in the left half and fall in the right half, so the lowest stand free at the sides.
      const rises = before + members.length / 2 < count * 0.45;
      const start = x;
      [...members]
        .sort((a, b) => (levels(a.quantity + a.incoming, a.reorderLevel) - levels(b.quantity + b.incoming, b.reorderLevel)) * (rises ? 1 : -1))
        .forEach((member) => { at.set(member.id, x); x += width; });
      ranges.push({ x: start, width: x - start });
      if (members.length) x += GAP;
      before += members.length;
    }
    return { places: at, spans: ranges, total: x - GAP + tail };
    // The places are for the stock that was there when the page opened. A stack must not run away while it is pulled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map((i) => i.id + i.group).join(), groups.map((g) => g.name).join(), width, pad, tail]);

  const neighbours = useRef({ places, onSelect });
  useLayoutEffect(() => { neighbours.current = { places, onSelect }; });
  const step = useCallback((from: number, by: number) => {
    const row = [...neighbours.current.places].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    const to = row[row.indexOf(from) + by];
    if (to === undefined) return;
    neighbours.current.onSelect?.(to);
    frame.current?.querySelector<HTMLElement>(`[data-stack="${to}"] button`)?.focus({ preventScroll: true });
  }, []);

  const full = Math.max(total, size.width);
  const edge = useEdge(full);

  // On a narrow screen the floor is wider than the window. Bring the chosen stack into view.
  const chosenAt = selectedId === undefined ? undefined : places.get(selectedId);
  const first = useRef(true);
  useEffect(() => {
    if (chosenAt === undefined || !frame.current?.scrollTo || full <= size.width + 1) return;
    frame.current.scrollTo({ left: chosenAt - size.width * 0.42, behavior: first.current || wantsStillness() ? 'instant' : 'smooth' });
    first.current = false;
  }, [chosenAt, full, size.width]);

  return (
    <div className={styles.frame} ref={frame} role="group" aria-label="Stock floor. The left and right arrows go from stack to stack.">
      <div className={styles.floor} style={{ width: full }}>
        <div className={styles.zone} style={{ top: floor - line }} />
        <svg className={styles.edge} style={{ top: floor - line - 40 }} width={full} height={80} aria-hidden="true"><path ref={edge.ref} d={`M0 40H${full}V80H0Z`} /></svg>
        <div className={styles.ground} style={{ top: floor }} />
        <div className={styles.level} style={{ top: floor - line + 6 }}>Reorder level</div>
        {items.map((item) => (!present || present.has(item.id)) && (
          <Stack
            key={item.id}
            item={item}
            x={places.get(item.id) ?? 0}
            width={width}
            line={line}
            floor={floor}
            order={present ? 0 : (places.get(item.id) ?? 0) / width}
            named={!narrow}
            selected={item.id === selectedId}
            dragging={item.id === draggingId}
            reachable={selectedId === undefined || item.id === selectedId}
            onStep={step}
            layer={layer}
            strike={edge.strike}
            onSelect={onSelect}
            onPull={onPull}
            onRelease={onRelease}
          />
        ))}
        {groups.map((group, i) => spans[i]?.width > 0 && (
          <div key={group.name} className={styles.group} style={{ left: spans[i].x, width: spans[i].width, top: floor + COUNT + names + 2 }}>
            <span><b>{group.name}</b> {group.note}</span>
          </div>
        ))}
        <div className={styles.air} ref={layer} aria-hidden="true" />
      </div>
    </div>
  );
}
