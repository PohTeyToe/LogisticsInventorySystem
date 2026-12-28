import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { StockMovement } from '../../types';
import { pastOf, provenChanges } from './past';
import type { SceneItem } from './plan';
import type { Stage } from './Scene';
import { wantsStillness } from './stack';

const PLAYED_KEY = 'logistics-floor-played';
const played = () => { try { return !!sessionStorage.getItem(PLAYED_KEY); } catch { return true; } };

/**
 * Plays once, by itself, how the stock got to where it is. It is a picture on top of the floor: the stacks keep their real
 * counts underneath, nothing is saved, and the first touch or key ends it.
 */
export function usePast(stage: RefObject<Stage | null>, floor: RefObject<HTMLElement | null>, items: SceneItem[], movements: StockMovement[] | undefined, mayStart: boolean) {
  const [day, setDay] = useState<number>();
  const [first, setFirst] = useState(() => !played() && !wantsStillness());
  const playing = day !== undefined;
  const ending = useRef<() => void>(undefined);

  const stop = useCallback(() => {
    ending.current?.();
    ending.current = undefined;
    setDay(undefined);
  }, []);
  const play = useCallback(() => {
    const on = stage.current;
    if (!on || !movements || ending.current) return;
    setFirst(false);
    try { sessionStorage.setItem(PLAYED_KEY, 'yes'); } catch { /* Then it plays again after a reload. */ }
    const past = pastOf(movements, items, on.inView(), on.unitsPerPiece);
    if (!past) return;
    past.start.forEach((quantity, id) => on.show(id, quantity));
    setDay(past.steps[0].day);
    // By the clock, so that a slow device leaves something out instead of taking longer.
    const began = performance.now();
    let next = 0;
    let timer = 0;
    const go = () => {
      const passed = performance.now() - began;
      for (; past.steps[next]?.at <= passed; next++) {
        const { id, to, crane, day: now } = past.steps[next];
        if (id !== undefined && to !== undefined) (crane ? on.crane : on.show)(id, to);
        if (now) setDay(now);
      }
      if (passed >= past.ends) stop();
      else timer = window.setTimeout(go, Math.max(0, (past.steps[next]?.at ?? past.ends) - (performance.now() - began)));
    };
    ending.current = () => { clearTimeout(timer); on.clear(); };
    go();
  }, [stage, movements, items, stop]);

  // Before anything is painted, so that nobody sees today jump back. In a tab that nobody has looked at yet, it waits.
  const latest = useRef(play);
  useLayoutEffect(() => { latest.current = play; });
  const starts = first && mayStart && !!movements;
  useLayoutEffect(() => {
    if (!starts) return;
    const begin = () => { if (!document.hidden) latest.current(); };
    begin();
    document.addEventListener('visibilitychange', begin);
    return () => document.removeEventListener('visibilitychange', begin);
  }, [starts]);

  useEffect(() => {
    if (!playing) return;
    // First the true counts are on the floor, and then whatever was touched hears of it.
    const now = (e: Event) => { if (!(e.target as Element | null)?.closest?.('[data-past]')) flushSync(stop); };
    const touched = (e: Event) => { if (floor.current?.contains(e.target as Node)) now(e); };
    const away = () => { if (document.hidden) stop(); };
    window.addEventListener('pointerdown', touched, true);
    window.addEventListener('focusin', touched, true);
    window.addEventListener('keydown', now, true);
    document.addEventListener('visibilitychange', away);
    return () => {
      window.removeEventListener('pointerdown', touched, true);
      window.removeEventListener('focusin', touched, true);
      window.removeEventListener('keydown', now, true);
      document.removeEventListener('visibilitychange', away);
    };
  }, [playing, stop, floor]);
  useEffect(() => () => { ending.current?.(); ending.current = undefined; }, []);

  const known = !!movements && !wantsStillness() && provenChanges(movements, items).length >= 3;
  return { day, playing, play, stop, first, known };
}
