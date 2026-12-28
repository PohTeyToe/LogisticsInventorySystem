import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { ChevronRight, ChevronsLeft } from 'lucide-react';
import type { FloorGroup, SceneItem } from './plan';
import RackBlock from './RackBlock';
import Stack, { type Acts } from './Stack';
import { levels, wantsStillness } from './stack';
import { useEdge } from './useEdge';
import { createYard, type Yard } from './yard';
import styles from './Scene.module.css';

interface SceneProps {
  items: SceneItem[];
  /** The groups from left to right. */
  groups: (FloorGroup & { note?: ReactNode; warning?: string; title?: string; /** The yellow already says it. */ plain?: boolean })[];
  /** Which of them are here already. All of them when it is left out. */
  present?: Set<number>;
  selectedId?: number;
  /** Nobody has chosen that one. It only shows where to begin. */
  cue?: boolean;
  /** Also draws the belt where nothing can be pulled yet. */
  belt?: boolean;
  /** What was taken off can still be taken back, so it stays on the belt. */
  keeps?: boolean;
  /** Units that a delivery has just put on a stack. */
  arrived?: { id: number; units: number };
  onSelect?: (id: number) => void;
  /** The stack is being pulled, so far by this many units. */
  onPull?: (id: number, by: number) => void;
  /** Let go after this many units. None when it was given up. */
  onRelease?: (id: number, by: number) => void;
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

type Sizes = { caption: number; belt: number; map: number; pad: number; tail: number; least: number };
/** `least` is the width at which a count can still be read. A floor that is too small for it is moved sideways, with a map. */
const WIDE: Sizes = { caption: 26, belt: 96, map: 44, pad: 28, tail: 116, least: 31 };
const MIDDLE: Sizes = { caption: 28, belt: 92, map: 44, pad: 20, tail: 104, least: 42 };
const NARROW: Sizes = { caption: 24, belt: 74, map: 44, pad: 14, tail: 70, least: 58 };
/** From the belt down to the end of its lane. */
const BELT = 38;

/** How much wider the name of a group is than its stacks and the gap after them. Nothing follows the last one. */
function shortage(groups: SceneProps['groups'], width: number) {
  const letters = (group: SceneProps['groups'][number]) => (group.name.length + (typeof group.note === 'string' ? group.note.length + 1 : 0)) * 6.7;
  return groups.map((group, i) => (i === groups.length - 1 || group.plain || !group.ids.length ? 0 : Math.max(0, letters(group) + 8 - group.ids.length * width - GAP)));
}

/** The belt in front of the stacks. What is taken off them lands on it. */
function Belt({ top, width, seams }: { top: number; width: number; seams: RefObject<SVGPathElement | null> }) {
  return (
    <svg className={styles.belt} style={{ top }} width={width} height={34} aria-hidden="true">
      <defs>
        <pattern id="rollers" width="40" height="34" patternUnits="userSpaceOnUse">
          <path d="M0 12H40V24H0Z" className={styles.frameRail} />
          <circle cx="20" cy="18" r="6.5" className={styles.roller} />
          <circle cx="20" cy="18" r="1.6" className={styles.hub} />
        </pattern>
      </defs>
      <path d={`M0 0H${width}V34H0Z`} fill="url(#rollers)" />
      <path d={`M0 11.5H${width}M0 24.5H${width}`} className={styles.rail} />
      <path d={`M-4 0H${width + 4}V9H-4Z`} className={styles.band} />
      <path ref={seams} d={`M0 4.5H${width}`} className={styles.seams} strokeDasharray="3 57" />
    </svg>
  );
}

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
const Scene = memo(function Scene({
  items, groups, present, selectedId, cue = false, keeps = false, belt: withBelt = false, arrived, onSelect, onPull, onRelease, onCount, onLift, rest, headroom = 150, title, label, narrow = false,
}: SceneProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const yard = useRef<Yard>(null);
  const seams = useRef<SVGPathElement>(null);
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
  const { caption: captionHeight, belt: beltHeight, map: mapHeight, pad, tail, least } = narrow ? NARROW : middle ? MIDDLE : WIDE;
  const plain = groups.every((group) => group.plain);
  const caption = plain ? 4 : captionHeight + (groups.some((group) => group.warning) ? 17 : 0);
  const belted = !!onPull || withBelt;
  const belt = !belted ? 12 : size.height < 600 && !narrow ? 66 : beltHeight; // Low windows need the room for the stacks.
  const blocks = groups.length + (rest ? 1 : 0);
  const free = size.width - pad - tail - GAP * Math.max(blocks - 1, 0) - (rest ? REST : 0);
  const each = (room: number) => Math.min(66, Math.max(least, room / Math.max(items.length, 1)));
  // Narrower stacks leave some captions more to ask for. Twice is close enough.
  const asks = (at: number) => shortage(groups, at).reduce((sum, more) => sum + more, 0);
  const width = each(free - asks(each(free - asks(each(free)))));
  const map = narrow || free - asks(width) < items.length * width - 1 ? mapHeight : 0;
  const floor = size.height - (COUNT + caption + belt + map + 8);
  const captionTop = floor + COUNT + 2;
  const beltTop = floor + COUNT + caption + belt - BELT;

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
  const [scale, setScale] = useState<{ order: string; items: SceneItem[] }>({ order: '', items });
  const order = groups.map((group) => group.ids.join()).join('|');
  if (scale.order !== order || scale.items.length !== items.length) setScale({ order, items });
  const line = useMemo(() => {
    const highest = (list: SceneItem[], orders: number) => Math.max(3.4, ...list.map((i) => levels(i.quantity + i.incoming * orders, i.reorderLevel)));
    // While the stock is brought in there is text above it. Later, only the low stacks matter on a phone.
    if (narrow) return Math.max(24, Math.min(112, present ? (floor - headroom) / highest(scale.items, 0) : floor / 3.3));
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
  const { path, edge } = useEdge(full, scroller, `.${styles.goods}`);
  const acts = useRef<Acts>({});
  useLayoutEffect(() => { acts.current = { onSelect, onPull, onRelease, onCount, onLift }; });
  useLayoutEffect(() => {
    if (!layer.current || !belted) return;
    const now = createYard(layer.current);
    yard.current = now;
    return () => { now.end(); yard.current = null; };
  }, [belted]);
  useLayoutEffect(() => {
    yard.current?.place(beltTop, () => (scroller.current ? scroller.current.scrollLeft + scroller.current.clientWidth : full) + 20, seams.current);
  }, [beltTop, full, belted]);
  useEffect(() => yard.current?.keep(keeps), [keeps]);

  // Brings the chosen stack into view, unless it already is.
  const chosenAt = selectedId === undefined ? undefined : places.get(selectedId);
  useEffect(() => {
    const element = scroller.current;
    if (chosenAt === undefined || cue || !element?.scrollTo || full <= size.width + 1) return;
    const { scrollLeft, clientWidth } = element;
    if (chosenAt >= scrollLeft + 4 && chosenAt + width <= scrollLeft + clientWidth - 4) return;
    element.scrollTo({ left: chosenAt - clientWidth * 0.42, behavior: wantsStillness() ? 'instant' : 'smooth' });
  }, [chosenAt, cue, full, size.width, width]);

  return (
    <div className={`${styles.frame} ${middle ? styles.middle : ''}`}>
      <div
        className={styles.scroller}
        ref={scroller}
        role="group"
        aria-label={onPull ? 'Stock floor. The left and right arrows go from stack to stack, and up and down pull one.' : 'Stock floor. The left and right arrows go from stack to stack.'}
        onScroll={wide ? (e) => setLeft(e.currentTarget.scrollLeft) : undefined}
      >
        <div className={styles.floor} style={{ width: full }}>
          <div className={styles.zone} style={{ top: floor - line }} />
          <svg className={styles.edge} style={{ top: floor - line - 40 }} width={full} height={80} aria-hidden="true"><path ref={path} d={`M0 40H${full}V80H0Z`} /></svg>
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
              selected={item.id === selectedId}
              cue={cue && item.id === selectedId}
              arrived={item.id === arrived?.id ? arrived.units : undefined}
              reachable={selectedId === undefined || !places.has(selectedId) || item.id === selectedId}
              selects={!!onSelect}
              pulls={!!onPull}
              lifts={!!onLift}
              acts={acts}
              onStep={step}
              yard={yard}
              edge={edge}
            />
          ))}
          {groups.map((group, i) => !group.plain && spans[i]?.width > 0 && (
            <div key={group.name} className={styles.group} style={{ left: spans[i].x, width: spans[i].width - 4, top: captionTop }} title={group.title}>
              <span><b>{group.name}</b> {group.note}</span>
              {group.warning && <strong>{group.warning}</strong>}
            </div>
          ))}
          {belted && <Belt top={beltTop} width={full} seams={seams} />}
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
});

export default Scene;
