import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Move } from 'lucide-react';
import type { FloorGroup, SceneItem } from '../floor/plan';
import RackBlock from './RackBlock';
import { drawStack, measure, isLow, levels, wantsStillness } from '../floor/stack';
import styles from './WarehouseStacks.module.css';

interface Props {
  items: SceneItem[];
  groups: FloorGroup[];
  selectedId?: number;
  onSelect: (id: number) => void;
  onLift?: (id: number, e: PointerEvent) => void;
  rest?: { count: number; onOpen: () => void };
  headroom: number;
  title?: { height: number; share: number };
  label?: { height: number; width: number };
  narrow: boolean;
}
const COUNT = 26;
const GAP = 24;
const REST = 148;

type Sizes = { caption: number; pad: number; least: number };
/** `least` is the width at which a count can still be read. A floor that is too small for it is moved sideways. */
const WIDE: Sizes = { caption: 26, pad: 28, least: 27 };
const MIDDLE: Sizes = { caption: 28, pad: 20, least: 42 };
const NARROW: Sizes = { caption: 24, pad: 12, least: 58 };
/** The words "Reorder level" stand before the first stack, where nothing can be in front of them. */
const LANE = 62;
/** How much wider the name of a group is than its stacks and the gap after them. Nothing follows the last one. */
function shortage(groups: Props['groups'], width: number) {
  const letters = (group: Props['groups'][number]) => group.name.length * 6.9;
  return groups.map((group, i) =>
    i === groups.length - 1 || !group.ids.length ? 0 : Math.max(0, letters(group) + 8 - group.ids.length * width - GAP),
  );
}

/** With what is outlined on them. A floor of low stacks does not make them look tall. */
const highest = (list: SceneItem[]) => Math.max(3.4, ...list.map((i) => levels(i.quantity, i.reorderLevel)));

export default function WarehouseStacks({
  items,
  groups,
  selectedId,
  onSelect,
  onLift,
  rest,
  headroom,
  title,
  label,
  narrow,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1440, height: 720 });
  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (element.clientWidth) setSize({ width: element.clientWidth, height: element.clientHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const middle = !narrow && size.width <= 1100;
  const { caption: captionHeight, pad, least } = narrow ? NARROW : middle ? MIDDLE : WIDE;
  const caption = captionHeight;
  const blocks = groups.length + (rest ? 1 : 0);
  const free = size.width - pad * 2 - LANE - GAP * Math.max(blocks - 1, 0) - (rest ? REST : 0);
  const each = (room: number) => Math.min(66, Math.max(least, room / Math.max(items.length, 1)));
  // Narrower stacks leave some captions more to ask for. Twice is close enough.
  const asks = (at: number) => shortage(groups, at).reduce((sum, more) => sum + more, 0);
  // On a phone the last stack at the edge is cut in half, so that everybody sees that there are more.
  const across = size.width - pad - LANE;
  const whole = Math.max(2, Math.floor(across / least - 0.5));
  const width =
    narrow && items.length > whole
      ? Math.max(least / 2, across / (whole + 0.5))
      : each(free - asks(each(free - asks(each(free)))));
  const { places, spans, restAt, total } = useMemo(() => {
    const short = shortage(groups, width);
    const at = new Map<number, number>();
    let x = pad + LANE;
    const ranges: { x: number; width: number }[] = [];
    for (const group of groups) {
      const from = x;
      for (const id of group.ids) {
        at.set(id, x);
        x += width;
      }
      x += short[ranges.length];
      ranges.push({ x: from, width: x - from });
      if (group.ids.length) x += GAP;
    }
    const last = rest ? x : undefined;
    if (last !== undefined) x += REST + GAP;
    return { places: at, spans: ranges, restAt: last, total: x - GAP + pad };
  }, [groups, width, pad, rest]);
  const full = Math.max(total, size.width);
  const wide = full > size.width + 1;

  const floor = size.height - (COUNT + caption + (wide && !narrow ? 58 : 14));
  const captionTop = floor + COUNT + 2;
  const line = useMemo(() => {
    const at = (i: SceneItem) => places.get(i.id) ?? 0;
    const left = title ? items.filter((i) => at(i) + width / 2 < size.width * title.share) : [];
    const under = label ? items.filter((i) => at(i) + width > size.width - label.width - 40) : [];
    return Math.max(
      28,
      Math.min(
        84,
        (floor - headroom) / highest(items),
        title && left.length ? (floor - title.height) / highest(left) : Infinity,
        label && under.length ? (floor - label.height) / highest(under) : Infinity,
      ),
    );
  }, [floor, headroom, title, label, items, places, width, size.width]);
  const neighbours = useRef({ places, onSelect });
  useLayoutEffect(() => {
    neighbours.current = { places, onSelect };
  });
  const step = useCallback((from: number, by: number) => {
    const row = [...neighbours.current.places].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    const to = row[row.indexOf(from) + by];
    if (to === undefined) return;
    neighbours.current.onSelect?.(to);
    scroller.current?.querySelector<HTMLElement>(`[data-stack="${to}"] button`)?.focus({ preventScroll: true });
  }, []);

  const atEnd = left >= full - size.width - 8;
  const chosenAt = selectedId === undefined ? undefined : places.get(selectedId);
  const chosenWidth = selectedId === undefined ? width : width;
  useEffect(() => {
    const element = scroller.current;
    if (chosenAt === undefined || !element?.scrollTo || full <= size.width + 1) return;
    const { scrollLeft, clientWidth } = element;
    // Just as far as it takes, so that things keep their place.
    const [first, last] = [chosenAt + chosenWidth + 14 - clientWidth, chosenAt - 14];
    if (scrollLeft >= first && scrollLeft <= last) return;
    element.scrollTo({ left: scrollLeft < first ? first : last, behavior: wantsStillness() ? 'instant' : 'smooth' });
  }, [chosenAt, chosenWidth, full, size.width]);

  return (
    <div className={`${styles.frame} ${middle ? styles.middle : ''} ${narrow ? styles.narrow : ''}`}>
      <div
        className={styles.scroller}
        ref={scroller}
        role="group"
        aria-label={'Stock floor. The left and right arrows go from stack to stack.'}
        onScroll={(e) => {
          if (wide) setLeft(e.currentTarget.scrollLeft);
        }}
      >
        <div className={styles.floor} style={{ width: full }}>
          <div className={styles.zone} style={{ top: floor - line, height: narrow ? line : undefined }} />
          {narrow && <div className={styles.apron} style={{ top: floor }} />}
          <div className={styles.ground} style={{ top: floor }} />
          <div
            className={`${styles.level} ${left > 6 ? styles.gone : ''}`}
            style={{ left: pad, width: LANE - 8, top: floor - line + 2 }}
          >
            Reorder level
          </div>

          {rest && restAt !== undefined && (
            <RackBlock
              count={rest.count}
              onOpen={rest.onOpen}
              style={{ left: restAt, width: REST, bottom: size.height - floor }}
            />
          )}
          {items.map((item) => {
            const { id, sku, quantity, reorderLevel } = item;
            const x = places.get(id);
            if (x === undefined) return null;
            const gauge = measure(sku, quantity, reorderLevel, width, line);
            const drawn = drawStack(sku, quantity, gauge, width, id, floor + 12);
            const selected = id === selectedId;
            const body = Math.max(drawn.height, line * 0.8, 44);
            const summit = Math.min(floor, Math.max(52, floor - drawn.height));
            const low = isLow(item);
            const lift = (e: PointerEvent) => {
              if (e.button === 0) onLift?.(id, e);
            };
            return (
              <div
                key={id}
                className={styles.stack}
                style={{ transform: `translateX(${x}px)`, width, zIndex: selected ? 3 : undefined }}
                data-stack={id}
                data-low={low || undefined}
              >
                <button
                  type="button"
                  className={styles.hit}
                  style={{ top: Math.max(0, floor - body - 8), height: Math.min(floor, body + 8) + 26 }}
                  aria-pressed={selected}
                  tabIndex={selectedId === undefined || !places.has(selectedId) || selected ? 0 : -1}
                  aria-label={`${item.name}: ${quantity.toLocaleString()} in stock, reorder at ${reorderLevel.toLocaleString()}${low ? ', needs reordering' : ''}${item.incoming ? ', ' + item.incoming.toLocaleString() + ' on order' : ''}`}
                  onClick={() => onSelect(id)}
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse') lift(e);
                  }}
                  onKeyDown={(e) => {
                    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                    if (d) {
                      e.preventDefault();
                      step(id, d);
                    }
                  }}
                />
                <svg
                  className={styles.goods}
                  style={{ top: floor - drawn.height }}
                  width={width}
                  height={drawn.height}
                  overflow="visible"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: drawn.svg }}
                />
                <span className={styles.count} style={{ top: floor + 5 }} aria-hidden="true">
                  <b data-count={id}>{quantity.toLocaleString()}</b>
                </span>
                <span className={styles.tag} data-selected={selected || undefined} style={{ top: summit }} aria-hidden="true">
                  {item.name}
                  {onLift && <Move size={15} strokeWidth={2.6} />}
                </span>
                {onLift && selected && (
                  <span
                    className={styles.lift}
                    style={{ transform: `translateY(${summit}px)` }}
                    onPointerDown={lift}
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
          {groups.map(
            (group, i) =>
              spans[i]?.width > 0 && (
                <div
                  key={group.name}
                  className={styles.group}
                  style={{ left: spans[i].x, width: spans[i].width - 4, top: captionTop }}
                >
                  <span>{group.name}</span>
                </div>
              ),
          )}
        </div>
      </div>
      {wide && !narrow && (
        <button
          type="button"
          className={styles.next}
          aria-label={atEnd ? 'Back to the first stacks' : 'Show the next stacks'}
          onClick={() =>
            scroller.current?.scrollTo({
              left: atEnd ? 0 : left + size.width * 0.8,
              behavior: wantsStillness() ? 'instant' : 'smooth',
            })
          }
        >
          {atEnd ? <ChevronLeft size={24} strokeWidth={2.6} /> : <ChevronRight size={24} strokeWidth={2.6} />}
        </button>
      )}
    </div>
  );
}
