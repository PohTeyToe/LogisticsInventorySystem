import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { wantsStillness } from './stack';

export interface Edge {
  /** A stack goes through the yellow here. The edge swings like a string, and the wave rocks the stacks beside it. */
  strike: (at: number, force: number) => void;
  /** The yellow climbs this high at a stack that is near it. */
  cling: (at: number, height: number) => void;
}

const LASTS = 1.5;
const FAST = 760; // Pixels a second.

/** The upper edge of the yellow, on a line 40 px below the top of its drawing. */
export function useEdge(width: number, floor: RefObject<HTMLElement | null>, goods: string) {
  const path = useRef<SVGPathElement>(null);
  const size = useRef(width);
  useEffect(() => { size.current = width; }, [width]);
  const parts = useMemo(() => {
    let frame = 0;
    let struck = { at: 0, force: 0, since: -Infinity };
    let held = { at: 0, height: 0 };
    const draw = (now: number) => {
      const t = (now - struck.since) / 1000;
      const waves = t < LASTS;
      const wide = size.current;
      let d = `M0 40H${wide}V80H0Z`;
      if (waves || held.height) {
        d = '';
        for (let x = 0; x <= wide + 12; x += 12) {
          const away = Math.abs(x - struck.at);
          const wave = waves ? struck.force * Math.exp(-((away / (90 + t * FAST)) ** 2)) * Math.exp(-3.2 * t) * Math.cos(t * 30 - away / 60) : 0;
          const climb = held.height * Math.exp(-(((x - held.at) / 46) ** 2));
          d += `${d ? 'L' : 'M'}${x} ${Math.max(0, 40 + wave - climb).toFixed(1)}`;
        }
        d += 'V80H0Z';
      }
      path.current?.setAttribute('d', d);
      frame = waves ? requestAnimationFrame(draw) : 0;
    };
    const strike: Edge['strike'] = (at, force) => {
      if (!path.current || wantsStillness()) return;
      struck = { at, force, since: performance.now() };
      frame ||= requestAnimationFrame(draw);
      // Each stack goes up and down once as the wave comes by. The browser does this without drawing them again.
      floor.current?.querySelectorAll<HTMLElement>(goods).forEach((stack) => {
        const box = stack.parentElement!;
        const away = Math.abs(Number(box.dataset.x) + box.offsetWidth / 2 - at);
        const high = Math.abs(force) * 0.5 * Math.exp(-away / 115);
        if (away < 8 || high < 2 || !stack.animate) return;
        stack.animate(
          [{ transform: 'none' }, { transform: `translateY(${-high}px)`, easing: 'cubic-bezier(.5,0,.9,.6)' }, { transform: 'none', offset: 0.7 }, { transform: `translateY(${-high * 0.22}px)` }, { transform: 'none' }],
          { duration: 430, delay: (away / FAST) * 1000, easing: 'cubic-bezier(.1,.5,.4,1)' },
        );
      });
    };
    const cling: Edge['cling'] = (at, height) => {
      if (wantsStillness() || (!height && !held.height)) return;
      held = height ? { at, height } : { at: held.at, height: 0 };
      frame ||= requestAnimationFrame(draw);
    };
    return { edge: { strike, cling }, end: () => cancelAnimationFrame(frame) };
  }, [floor, goods]);
  useEffect(() => parts.end, [parts]);
  return { path, edge: parts.edge };
}
