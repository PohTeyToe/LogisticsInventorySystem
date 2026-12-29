import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { createBelt, type BeltYard } from './belt';
import { createCrane, type Crane } from './crane';
import type { FloorGroup, SceneItem } from './plan';
import RackBlock from './RackBlock';
import Stack, { COUNT, type Acts, type Hands, type Player } from './Stack';
import { isLow, levels, wantsStillness } from './stack';
import type { Told } from './usePast';
import styles from './Scene.module.css';

/** For a run through what has been. It only changes what is drawn. */
export interface Stage {
  /** From the first stack on. */
  begin: () => void;
  show: (id: number, quantity: number) => void;
  /** The same count, brought by the crane. */
  crane: (id: number, quantity: number) => void;
  /** The same count, after the rest has left on the belt. Tells how long that takes. */
  take: (id: number, quantity: number) => number;
  /** The next stacks. */
  more: () => void;
  /** Today again. */
  clear: () => void;
}

interface SceneProps {
  items: SceneItem[];
  /** The groups from left to right. */
  groups: (FloorGroup & { /** The yellow already says it. */ plain?: boolean })[];
  selectedId?: number;
  /** Something about these is on its way to the server, so nobody can pull them. */
  locked?: Set<number>;
  /** Nobody has chosen that one. It only shows where to begin. */
  cue?: boolean;
  onSelect?: (id: number) => void;
  /** A hand takes a stack and pulls it down (-1) or up (1), or lets go of it (0). */
  onHold?: (id: number, way: number, keyed: boolean) => void;
  /** Let go this many units away from the stock that the hand had in it. With this, the stacks can be pulled. Tells whether it counts. */
  onRelease?: (id: number, by: number, stock: number) => boolean;
  /** The units that a stack shows at this moment. Nothing when it is not on the floor any more. */
  onCount?: (id: number, quantity: number | undefined) => void;
  /** Goods are in the air, and this many are still there without them. Nothing when they have landed. */
  onAir?: (id: number, quantity: number | undefined) => void;
  /** Whether what comes to this stack now was only just taken off. */
  comesBack?: (id: number) => boolean;
  /** The whole stack is picked up to be carried away, instead of pulled up and down. */
  onLift?: (id: number, e: PointerEvent) => void;
  /** Products that are not drawn, because they are far from the yellow. */
  rest?: { count: number; onOpen: () => void };
  /** Room to leave above the tallest stack, for its grip and the hook of the crane. */
  headroom?: number;
  /** Shows the belt already, before anything can be pulled. */
  belt?: boolean;
  /** The numbers under all stacks, and not only where they matter for pulling them. */
  counted?: boolean;
  /** What the heading on the left takes. */
  title?: { share: number; height: number; /** So far to the right it reaches at rest, when a card can be there. */ words?: number };
  /** What a label on the right takes. */
  label?: { width: number; height: number };
  /** The card about the chosen stack. It stands beside it. */
  cardRef?: RefObject<HTMLElement | null>;
  stageRef?: RefObject<Stage | null>;
  /** The run is on. Nothing asks for a hand meanwhile. */
  playing?: boolean;
  /** What it tells, beside the stack that it is about. */
  told?: Told;
  /** Written over the grip, until somebody has chosen a stack. */
  invite?: string;
  /** The names stand under these, which are the first ones. */
  named?: Set<number>;
  /** How many stacks are farther to the right than the window. */
  onBeyond?: (stacks: number) => void;
  /** A phone: wide stacks with upright names, in a row that is swiped. */
  narrow?: boolean;
}

const GAP = 24;
const REST = 148;

type Sizes = { caption: number; pad: number; least: number };
/** `least` is the width at which a count can still be read. A floor that is too small for it is moved sideways. */
const WIDE: Sizes = { caption: 26, pad: 28, least: 27 };
const MIDDLE: Sizes = { caption: 28, pad: 20, least: 42 };
const NARROW: Sizes = { caption: 24, pad: 12, least: 58 };
/** The words "Reorder level" stand before the first stack, where nothing can be in front of them. */
const LANE = 62;
/** The belt under the numbers, with room for what lies on it. */
const BELT = { lane: 58, height: 22 };
/** The card beside a stack. This high at least, so that it does not have to move when it says more. */
const CARD = { height: 184, away: 16 };
/** The names under the lowest stacks, and how wide those are for that. */
const NAME = { height: 58, least: 70, most: 88 };
/** On a phone, the reorder level is as high as this part of the floor. What the run shows still fits, and the crane above it. */
const THIRD = 0.28;
/** What is told beside a stack. */
const TOLD = { width: 250, narrow: 150, height: 118, away: 14 };

/** How much wider the name of a group is than its stacks and the gap after them. Nothing follows the last one. */
function shortage(groups: SceneProps['groups'], width: number) {
  const letters = (group: SceneProps['groups'][number]) => group.name.length * 6.9;
  return groups.map((group, i) => (i === groups.length - 1 || group.plain || !group.ids.length ? 0 : Math.max(0, letters(group) + 8 - group.ids.length * width - GAP)));
}

/** With what is outlined on them. A floor of low stacks does not make them look tall. */
const highest = (list: SceneItem[]) => Math.max(3.4, ...list.map((i) => levels(i.quantity + i.ordered, i.reorderLevel)));

/** Products as stacks on one floor. All stacks share one scale: how often the stock covers the reorder level. */
const Scene = memo(function Scene({
  items, groups, selectedId, locked, cue = false, onSelect, onHold, onRelease, onCount, onAir, comesBack, onLift, rest, belt: withBelt = false, counted = false, headroom = 110, title, label, cardRef, stageRef, playing = false, told, invite, named, onBeyond, narrow = false,
}: SceneProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const crane = useRef<Crane>(null);
  const belt = useRef<BeltYard>(null);
  const rolling = useRef<SVGSVGElement>(null);
  const voice = useRef<HTMLParagraphElement>(null);
  const hands = useRef<Hands>({});
  const players = useRef(new Map<number, Player>());
  const names = useRef(new Map<number, () => void>());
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
  const { caption: captionHeight, pad, least } = narrow ? NARROW : middle ? MIDDLE : WIDE;
  const caption = groups.every((group) => group.plain) ? 0 : captionHeight;
  const blocks = groups.length + (rest ? 1 : 0);
  const nameCount = named?.size ?? 0;
  const wideName = narrow ? 0 : Math.min(NAME.most, Math.max(NAME.least, size.width * 0.06)); // On a phone all of them are wide enough.
  const free = size.width - pad * 2 - LANE - GAP * Math.max(blocks - 1, 0) - (rest ? REST : 0) - nameCount * wideName;
  const each = (room: number) => Math.min(66, Math.max(least, room / Math.max(items.length - (narrow ? 0 : nameCount), 1)));
  // Narrower stacks leave some captions more to ask for. Twice is close enough.
  const asks = (at: number) => shortage(groups, at).reduce((sum, more) => sum + more, 0);
  // On a phone the last stack at the edge is cut in half, so that everybody sees that there are more.
  const across = size.width - pad - LANE;
  const whole = Math.max(2, Math.floor(across / least - 0.5));
  const width = narrow && items.length > whole ? Math.max(least / 2, across / (whole + 0.5)) : each(free - asks(each(free - asks(each(free)))));
  const { places, spans, restAt, total } = useMemo(() => {
    const short = shortage(groups, width);
    const at = new Map<number, number>();
    let x = pad + LANE;
    const ranges: { x: number; width: number }[] = [];
    for (const group of groups) {
      const from = x;
      for (const id of group.ids) { at.set(id, x); x += wideName && named?.has(id) ? wideName : width; }
      x += short[ranges.length];
      ranges.push({ x: from, width: x - from });
      if (group.ids.length) x += GAP;
    }
    const last = rest ? x : undefined;
    if (last !== undefined) x += REST + GAP;
    return { places: at, spans: ranges, restAt: last, total: x - GAP + pad };
  }, [groups, width, wideName, named, pad, rest]);
  const widthOf = useCallback((id: number) => (wideName && named?.has(id) ? wideName : width), [named, wideName, width]);

  const full = Math.max(total, size.width);
  const wide = full > size.width + 1;
  const works = !!onRelease;
  const belted = works || withBelt;
  const beltTop = size.height - 4 - BELT.height - (wide && !narrow ? 50 : 0); // The button to the next stacks is below it.
  const floor = belted ? beltTop + BELT.height - BELT.lane - COUNT - caption - (nameCount ? NAME.height : 0) : size.height - (COUNT + caption + (wide && !narrow ? 58 : 14));
  const captionTop = floor + COUNT + 2;

  // The scale is measured from the stock that was there when these stacks were put here, so that it stays put while they
  // shrink and grow. Only a stack that would not fit any more makes a new one.
  const [scale, setScale] = useState<{ order: string; items: SceneItem[] }>({ order: '', items });
  const order = groups.map((group) => group.ids.join()).join('|');
  if (scale.order !== order || scale.items.length !== items.length) setScale({ order, items });
  const phone = narrow && belted;
  const line = useMemo(() => {
    if (phone) return Math.max(28, floor * THIRD); // The low stacks matter there. The tall ones run out of it at the top.
    const at = (i: SceneItem) => places.get(i.id) ?? 0;
    const left = title ? scale.items.filter((i) => at(i) + widthOf(i.id) / 2 < size.width * title.share) : [];
    const under = label ? scale.items.filter((i) => at(i) + widthOf(i.id) > size.width - label.width - 40) : [];
    return Math.max(28, Math.min(
      84,
      (floor - headroom) / highest(scale.items),
      title && left.length ? (floor - title.height) / highest(left) : Infinity,
      label && under.length ? (floor - label.height) / highest(under) : Infinity,
    ));
  }, [phone, floor, headroom, title, label, scale, places, widthOf, size.width]);
  if (!phone && scale.items !== items && highest(items) > highest(scale.items) && highest(items) * line > floor - headroom + 1) setScale({ order, items });

  const neighbours = useRef({ places, onSelect });
  useLayoutEffect(() => { neighbours.current = { places, onSelect }; });
  const step = useCallback((from: number, by: number) => {
    const row = [...neighbours.current.places].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    const to = row[row.indexOf(from) + by];
    if (to === undefined) return;
    neighbours.current.onSelect?.(to);
    scroller.current?.querySelector<HTMLElement>(`[data-stack="${to}"] button`)?.focus({ preventScroll: true });
  }, []);

  const atEnd = left >= full - size.width - 8;
  const view = useRef({ left: 0, width: size.width });
  useLayoutEffect(() => { view.current.width = size.width; names.current.forEach((fit) => fit()); }, [size.width]);
  const saying = useRef(0);
  const say = useCallback((text: string) => {
    clearTimeout(saying.current);
    saying.current = window.setTimeout(() => { if (voice.current) voice.current.textContent = text; }, 120);
  }, []);
  const acts = useRef<Acts>({ onSelect, onHold, onRelease, onCount, onAir, onLift, comesBack, say });
  useLayoutEffect(() => { acts.current = { onSelect, onHold, onRelease, onCount, onAir, onLift, comesBack, say }; });
  useLayoutEffect(() => {
    if (!layer.current || !works) return;
    const now = createCrane(layer.current);
    const under = createBelt(layer.current);
    crane.current = now;
    belt.current = under;
    return () => { now.end(); under.clear(); crane.current = null; belt.current = null; };
  }, [works]);

  useLayoutEffect(() => {
    const whole = rolling.current;
    belt.current?.place(beltTop, () => view.current.left + view.current.width, { whole, seams: whole?.querySelector('[data-seams]') ?? null, rollers: whole?.querySelector('[data-rollers]') ?? null });
  }, [beltTop, full, works]);

  useLayoutEffect(() => {
    if (!stageRef) return;
    stageRef.current = {
      begin: () => { belt.current?.clear(); scroller.current?.scrollTo?.({ left: 0, behavior: 'instant' }); },
      show: (id, quantity) => players.current.get(id)?.show(quantity),
      crane: (id, quantity) => players.current.get(id)?.crane(quantity),
      take: (id, quantity) => players.current.get(id)?.take(quantity) ?? 0,
      more: () => scroller.current?.scrollBy?.({ left: size.width * 0.7, behavior: wantsStillness() ? 'instant' : 'smooth' }),
      clear: () => players.current.forEach((player) => player.show(undefined)), // What lies on the belt rides out.
    };
  });

  // Beside its stack and over the ones next to it, which stand still meanwhile.
  const toldAt = told && places.get(told.id);
  const saysAt = useMemo(() => {
    if (toldAt === undefined) return undefined;
    const from = toldAt + widthOf(told!.id) + TOLD.away;
    const wide = narrow ? Math.min(TOLD.narrow, size.width - from - 8) : TOLD.width;
    const covered = items.filter((i) => { const x = places.get(i.id) ?? 0; return x + widthOf(i.id) > from && x < from + wide; }).map((i) => levels(i.quantity, i.reorderLevel) * line);
    return { left: from, width: wide, top: Math.max(0, floor - Math.max(line, ...covered) - 10 - TOLD.height), minHeight: TOLD.height };
  }, [toldAt, told, widthOf, narrow, size.width, items, places, floor, line]);
  const beyond = [...places].filter(([id, x]) => x + widthOf(id) > left + size.width + 1).length;
  useEffect(() => { onBeyond?.(beyond); }, [onBeyond, beyond]);

  // The card stands over the neighbours of the chosen stack, as close to its top as they allow, and never in its own lane,
  // where it is pulled up and the crane comes down. It stays put while the stack goes up and down.
  const settled = useRef(items);
  useLayoutEffect(() => { settled.current = items; });
  useLayoutEffect(() => {
    const element = cardRef?.current;
    const lane = selectedId === undefined ? undefined : places.get(selectedId);
    if (!element || lane === undefined) return;
    if (!title) { element.removeAttribute('style'); return; }
    const x = lane - view.current.left;
    const wide = widthOf(selectedId!);
    const tops = settled.current.map((i) => ({ width: widthOf(i.id), x: (places.get(i.id) ?? 0) - view.current.left, top: floor - levels(i.quantity + i.ordered, i.reorderLevel) * line }));
    const wideCard = element.offsetWidth || 344;
    const height = Math.max(CARD.height, element.offsetHeight);
    const free = (left: number) => {
      const covered = tops.filter((stack) => stack.x + stack.width > left - 4 && stack.x < left + wideCard + 4).map((stack) => stack.top);
      return { left, top: Math.min(floor - line, ...covered) - 12 - height, least: left < size.width * (title.words ?? title.share) ? title.height : 14 };
    };
    const [after, before] = [x + wide + CARD.away, x - CARD.away - wideCard];
    const inside = (left: number) => left >= 8 && left + wideCard <= size.width - 8;
    // Beside the stack. In a low window its neighbours reach up to the heading, and then it goes just as far away as it takes
    // to cover none of them.
    const beside = [after, before].filter(inside).map(free).sort((a, b) => b.top - a.top);
    const farther = Array.from({ length: Math.ceil(size.width / 20) }, (_, i) => 12 + i * 20)
      .filter((left) => inside(left) && (left >= after || left <= before)).map(free)
      .sort((a, b) => Math.abs(a.left - x) - Math.abs(b.left - x));
    const spots = [...beside, ...farther];
    const room = (spot: { top: number; least: number }) => spot.top - spot.least;
    // Where there is no such place, the one that comes closest to it, up beside the heading. It then hides a little of a few
    // tops, and no whole stack.
    const high = spots.filter((spot) => spot.least < title.height);
    const best = spots.find((spot) => room(spot) >= 0) ?? (high.length ? high : spots).reduce((a, b) => (room(b) > room(a) ? b : a), { left: 12, top: -Infinity, least: title.height });
    element.style.setProperty('left', `${best.left}px`);
    element.style.setProperty('top', `${Math.max(best.top, best.least)}px`);
  }, [cardRef, selectedId, cue, places, widthOf, floor, line, title, size.width]);

  // Brings the chosen stack into view, unless it already is.
  const chosenAt = selectedId === undefined ? undefined : places.get(selectedId);
  const chosenWidth = selectedId === undefined ? width : widthOf(selectedId);
  useEffect(() => {
    const element = scroller.current;
    if (chosenAt === undefined || cue || !element?.scrollTo || full <= size.width + 1) return;
    const { scrollLeft, clientWidth } = element;
    // Just as far as it takes, so that things keep their place.
    const [first, last] = [chosenAt + chosenWidth + 14 - clientWidth, chosenAt - 14];
    if (scrollLeft >= first && scrollLeft <= last) return;
    element.scrollTo({ left: scrollLeft < first ? first : last, behavior: wantsStillness() ? 'instant' : 'smooth' });
  }, [chosenAt, chosenWidth, cue, full, size.width]);

  return (
    <div className={`${styles.frame} ${middle ? styles.middle : ''} ${narrow ? styles.narrow : ''} ${playing ? styles.playing : ''}`}>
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
          <div className={`${styles.level} ${left > 6 ? styles.gone : ''}`} style={{ left: pad, width: LANE - 8, top: floor - line + 2 }}>Reorder level</div>
          {rest && restAt !== undefined && <RackBlock count={rest.count} onOpen={rest.onOpen} style={{ left: restAt, width: REST, bottom: size.height - floor }} />}
          {items.map((item) => places.has(item.id) && (
            <Stack
              key={item.id}
              item={item}
              x={places.get(item.id)!}
              width={widthOf(item.id)}
              line={line}
              floor={floor}
              selected={item.id === selectedId}
              cue={cue && item.id === selectedId}
              reachable={selectedId === undefined || !places.has(selectedId) || item.id === selectedId}
              selects={!!onSelect}
              pulls={!!onRelease}
              lifts={!!onLift}
              locked={!!locked?.has(item.id)}
              actsRef={acts}
              handsRef={hands}
              view={view}
              names={names}
              players={players}
              onStep={step}
              craneRef={crane}
              belt={belt}
              roof={title && places.get(item.id)! < size.width * title.share ? title.height : 0}
              counted={counted}
              named={!!named?.has(item.id)}
              invite={!playing && item.id === selectedId ? invite : undefined}
              lit={told?.id === item.id && told.left !== undefined && isLow({ ...item, quantity: told.to })}
            />
          ))}
          {groups.map((group, i) => !group.plain && spans[i]?.width > 0 && (
            <div key={group.name} className={styles.group} style={{ left: spans[i].x, width: spans[i].width - 4, top: captionTop }}><span>{group.name}</span></div>
          ))}
          {belted && (
            <svg ref={rolling} className={styles.belt} style={{ top: beltTop }} width={full} height={BELT.height} aria-hidden="true">
              <defs>
                <pattern id="rollers" width="40" height="22" patternUnits="userSpaceOnUse">
                  <g data-rollers><circle cx="20" cy="15" r="5" /><path d="M20 10.5V19.5M15.5 15H24.5" /></g>
                </pattern>
              </defs>
              <path d={`M0 7H${full}V22H0Z`} fill="url(#rollers)" />
              <path d={`M0 0H${full}V6H0Z`} className={styles.band} />
              <path d={`M0 3H${full}`} className={styles.seams} strokeDasharray="3 57" data-seams />
            </svg>
          )}
          {told && saysAt && (
            <p className={styles.told} style={saysAt} aria-hidden="true">
              <time>{new Date(told.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</time>
              <b>{told.text}</b>
              {told.left && <b className={styles.left}>{told.left}</b>}
            </p>
          )}
          <div className={styles.air} ref={layer} aria-hidden="true" />
        </div>
      </div>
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
