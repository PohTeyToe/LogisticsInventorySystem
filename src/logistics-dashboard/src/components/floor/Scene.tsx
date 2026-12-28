import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { FloorGroup, SceneItem } from './plan';
import RackBlock from './RackBlock';
import Stack, { type Acts, type Hands } from './Stack';
import { levels, wantsStillness } from './stack';
import { createYard, type Yard } from './yard';
import styles from './Scene.module.css';

interface SceneProps {
  items: SceneItem[];
  /** The groups from left to right. */
  groups: (FloorGroup & { /** The yellow already says it. */ plain?: boolean })[];
  selectedId?: number;
  /** Nobody has chosen that one. It only shows where to begin. */
  cue?: boolean;
  /** Also draws the belt where nothing can be pulled yet. */
  belt?: boolean;
  onSelect?: (id: number) => void;
  /** A hand takes a stack, or lets go of it. */
  onHold?: (id: number, held: boolean) => void;
  /** Let go after this many units. With this, the stacks can be pulled. */
  onRelease?: (id: number, by: number) => void;
  /** The units that a stack shows at this moment. Nothing when it is not on the floor any more. */
  onCount?: (id: number, quantity: number | undefined) => void;
  /** Whether what comes to this stack now was only just taken off. */
  comesBack?: (id: number) => boolean;
  /** The whole stack is picked up to be carried away, instead of pulled up and down. */
  onLift?: (id: number, e: PointerEvent) => void;
  /** Products that are not drawn, because they are far from the yellow. */
  rest?: { count: number; onOpen: () => void };
  /** Room to leave above the tallest stack, under the heading on the left and under the label on the right. */
  headroom?: number;
  title?: { share: number; height: number };
  label?: { width: number; height: number };
  /** The card about the chosen stack. It stands beside the lane of that stack, never in it. */
  card?: RefObject<HTMLElement | null>;
  /** A phone: wide stacks with upright names, in a row that is swiped. */
  narrow?: boolean;
}

const GAP = 24;
const COUNT = 26;
const REST = 148;

type Sizes = { caption: number; belt: number; pad: number; tail: number; least: number };
/** `least` is the width at which a count can still be read. A floor that is too small for it is moved sideways, with a map. */
const WIDE: Sizes = { caption: 26, belt: 92, pad: 28, tail: 116, least: 27 };
const MIDDLE: Sizes = { caption: 28, belt: 92, pad: 20, tail: 104, least: 42 };
const NARROW: Sizes = { caption: 24, belt: 66, pad: 14, tail: 70, least: 58 };
/** From the belt down to the end of its lane. */
const BELT = 38;

/** How much wider the name of a group is than its stacks and the gap after them. Nothing follows the last one. */
function shortage(groups: SceneProps['groups'], width: number) {
  const letters = (group: SceneProps['groups'][number]) => group.name.length * 6.9;
  return groups.map((group, i) => (i === groups.length - 1 || group.plain || !group.ids.length ? 0 : Math.max(0, letters(group) + 8 - group.ids.length * width - GAP)));
}

/** The belt in front of the stacks. What is taken off them lands on it. */
function Belt({ top, width, seams, rollers }: { top: number; width: number; seams: RefObject<SVGPathElement | null>; rollers: RefObject<SVGGElement | null> }) {
  return (
    <svg className={styles.belt} style={{ top }} width={width} height={34} aria-hidden="true">
      <defs>
        <pattern id="rollers" width="40" height="34" patternUnits="userSpaceOnUse">
          <path d="M0 12H40V24H0Z" className={styles.frameRail} />
          <g ref={rollers}>
            <circle cx="20" cy="18" r="6.5" className={styles.roller} />
            <path d="M20 12.5V23.5M14.5 18H25.5" className={styles.spokes} />
          </g>
        </pattern>
      </defs>
      <path d={`M0 0H${width}V34H0Z`} fill="url(#rollers)" />
      <path d={`M0 11.5H${width}M0 24.5H${width}`} className={styles.rail} />
      <path d={`M-4 0H${width + 4}V9H-4Z`} className={styles.band} />
      <path ref={seams} d={`M0 4.5H${width}`} className={styles.seams} strokeDasharray="3 57" />
    </svg>
  );
}

/** Products as stacks on one floor. All stacks share one scale: how often the stock covers the reorder level. */
const Scene = memo(function Scene({
  items, groups, selectedId, cue = false, belt: withBelt = false, onSelect, onHold, onRelease, onCount, comesBack, onLift, rest, headroom = 150, title, label, card, narrow = false,
}: SceneProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const yard = useRef<Yard>(null);
  const seams = useRef<SVGPathElement>(null);
  const rollers = useRef<SVGGElement>(null);
  const voice = useRef<HTMLParagraphElement>(null);
  const hands = useRef<Hands>({});
  const names = useRef(new Map<number, () => void>());
  const [counts, setCounts] = useState<HTMLElement | null>(null);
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
  const { caption: captionHeight, belt: beltHeight, pad, tail, least } = narrow ? NARROW : middle ? MIDDLE : WIDE;
  const plain = groups.every((group) => group.plain);
  const caption = plain ? 4 : captionHeight;
  const belted = !!onRelease || withBelt;
  const belt = !belted ? 12 : size.height < 600 && !narrow ? 66 : beltHeight; // Low windows need the room for the stacks.
  const blocks = groups.length + (rest ? 1 : 0);
  const free = size.width - pad - tail - GAP * Math.max(blocks - 1, 0) - (rest ? REST : 0);
  const each = (room: number) => Math.min(66, Math.max(least, room / Math.max(items.length, 1)));
  // Narrower stacks leave some captions more to ask for. Twice is close enough.
  const asks = (at: number) => shortage(groups, at).reduce((sum, more) => sum + more, 0);
  const width = each(free - asks(each(free - asks(each(free)))));
  const floor = size.height - (COUNT + caption + belt + 8);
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
    const highest = (list: SceneItem[], least = 3.4) => Math.max(least, ...list.map((i) => levels(i.quantity, i.reorderLevel)));
    // On a phone, only the stacks that it shows at first matter.
    const first = (i: SceneItem) => (places.get(i.id) ?? 0) < size.width;
    if (narrow) return Math.max(24, Math.min(130, (floor - headroom) / highest(scale.items.filter(first), 2.4)));
    const at = (i: SceneItem) => places.get(i.id) ?? 0;
    const left = title ? scale.items.filter((i) => at(i) + width / 2 < size.width * title.share) : [];
    const under = label ? scale.items.filter((i) => at(i) + width > size.width - label.width - 40) : [];
    return Math.max(24, Math.min(
      84,
      (floor - headroom) / highest(scale.items),
      title && left.length ? (floor - title.height) / highest(left) : Infinity,
      label && under.length ? (floor - label.height) / highest(under) : Infinity,
    ));
  }, [narrow, floor, headroom, title, label, scale, places, width, size.width]);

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
  const view = useRef({ left: 0, width: size.width });
  useLayoutEffect(() => { view.current.width = size.width; names.current.forEach((fit) => fit()); }, [size.width]);
  const saying = useRef(0);
  const say = useCallback((text: string) => {
    clearTimeout(saying.current);
    saying.current = window.setTimeout(() => { if (voice.current) voice.current.textContent = text; }, 120);
  }, []);
  const acts = useRef<Acts>({ onSelect, onHold, onRelease, onCount, onLift, comesBack, say });
  useLayoutEffect(() => { acts.current = { onSelect, onHold, onRelease, onCount, onLift, comesBack, say }; });
  useLayoutEffect(() => {
    if (!layer.current || !belted) return;
    const now = createYard(layer.current);
    yard.current = now;
    return () => { now.end(); yard.current = null; };
  }, [belted]);
  useLayoutEffect(() => {
    yard.current?.place(beltTop, () => view.current.left + view.current.width + 20, { seams: seams.current, rollers: rollers.current });
  }, [beltTop, full, belted]);

  // The card stands on the right. When the chosen stack is there, it moves to the left of it, so that nothing is in the way
  // of a tower that is pulled up or of what the trolley brings.
  const chosenPlace = selectedId === undefined ? undefined : places.get(selectedId);
  useLayoutEffect(() => {
    const element = card?.current;
    if (!element) return;
    const lane = chosenPlace === undefined || !label ? Infinity : chosenPlace - view.current.left - 30;
    const room = size.width - 28 - (label?.width ?? 0);
    element.style.setProperty('--aside', `${lane + 30 + width + 20 < room || lane > size.width ? 0 : Math.min(0, lane - (size.width - 28))}px`);
  });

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
    <div className={`${styles.frame} ${middle ? styles.middle : ''} ${narrow ? styles.narrow : ''}`}>
      <div
        className={styles.scroller}
        ref={scroller}
        role="group"
        aria-label={onRelease ? 'Stock floor. The left and right arrows go from stack to stack. Up and down pull one, and Enter saves it.' : 'Stock floor. The left and right arrows go from stack to stack.'}
        onScroll={(e) => {
          view.current.left = e.currentTarget.scrollLeft;
          names.current.forEach((fit) => fit());
          if (wide) setLeft(e.currentTarget.scrollLeft);
        }}
      >
        <div className={styles.floor} style={{ width: full }}>
          <div className={styles.zone} style={{ top: floor - line, height: narrow ? line : undefined }} />
          {narrow && <div className={styles.apron} style={{ top: floor }} />}
          <div className={styles.ground} style={{ top: floor }} />
          {rest && restAt !== undefined && <RackBlock count={rest.count} onOpen={rest.onOpen} style={{ left: restAt, width: REST, bottom: size.height - floor }} />}
          {items.map((item) => places.has(item.id) && (
            <Stack
              key={item.id}
              item={item}
              x={places.get(item.id)!}
              width={width}
              line={line}
              floor={floor}
              selected={item.id === selectedId}
              cue={cue && item.id === selectedId}
              reachable={selectedId === undefined || !places.has(selectedId) || item.id === selectedId}
              selects={!!onSelect}
              pulls={!!onRelease}
              lifts={!!onLift}
              acts={acts}
              hands={hands}
              counts={counts}
              view={view}
              names={names}
              onStep={step}
              yard={yard}
            />
          ))}
          {groups.map((group, i) => !group.plain && spans[i]?.width > 0 && (
            <div key={group.name} className={styles.group} style={{ left: spans[i].x, width: spans[i].width - 4, top: captionTop }}><span>{group.name}</span></div>
          ))}
          {belted && <Belt top={beltTop} width={full} seams={seams} rollers={rollers} />}
          <div className={styles.air} ref={layer} aria-hidden="true" />
          <div className={styles.counts} ref={setCounts} style={{ top: floor + 5 }} aria-hidden="true" />
        </div>
      </div>
      <div className={`${styles.level} ${narrow || wide ? styles.flag : thin ? styles.oneLine : ''}`} style={{ top: floor - line + (narrow || wide ? 0 : thin ? (line - 17) / 2 : 6) }}>Reorder level</div>
      <p ref={voice} aria-live="polite" className={styles.voice} />
      {wide && !narrow && (
        <button type="button" className={styles.next} aria-label={atEnd ? 'Back to the first stacks' : 'Show the next stacks'} onClick={() => scroller.current?.scrollTo({ left: atEnd ? 0 : left + size.width * 0.8, behavior: wantsStillness() ? 'instant' : 'smooth' })}>
          {atEnd ? <ChevronLeft size={24} strokeWidth={2.6} /> : <ChevronRight size={24} strokeWidth={2.6} />}
        </button>
      )}
    </div>
  );
});

export default Scene;
