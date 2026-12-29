import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { StockMovement } from '../../types';
import { CRANE } from './crane';
import { PLAYED_KEY, beginning, storyOf, wasPlayed, type Chapter } from './past';
import type { SceneItem } from './plan';
import type { Stage } from './Scene';
import { wantsStillness } from './stack';

/** What is being told, beside its stack. `left` comes when that is done. */
export type Told = Chapter & { left?: string };

/** To look at the floor, to read what happens before it does, and to see what it has come to. */
const LOOK_MS = 900;
const READ_MS = 450;
const REST_MS = 400;
const LEFT_MS = 1_000;

/**
 * Tells once, by itself, why the lowest stacks are low. It is a picture on top of the floor: the stacks keep their real
 * counts underneath, nothing is saved, and the first touch or key ends it.
 */
export function usePast(stageRef: RefObject<Stage | null>, floorRef: RefObject<HTMLElement | null>, items: SceneItem[], movements: StockMovement[] | undefined, mayStart: boolean, late: boolean) {
  const [playing, setPlaying] = useState(false);
  const [told, setTold] = useState<Told>();
  const [first, setFirst] = useState(() => !wasPlayed() && !wantsStillness());
  if (first && late) setFirst(false); // Somebody has seen today already.
  const story = useMemo(() => (movements && !wantsStillness() ? storyOf(movements, items) : []), [movements, items]);
  const timer = useRef(0);
  const running = useRef(false);
  /** What comes next, while somebody has paused it. */
  const held = useRef<(() => void) | null>(null);
  const [paused, setPaused] = useState(false);
  const pausedNow = useRef(false);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    running.current = false;
    held.current = null;
    pausedNow.current = false;
    setPaused(false);
    stageRef.current?.clear();
    setPlaying(false);
    setTold(undefined);
  }, [stageRef]);
  /** What is moving comes to its end first, and then it stands still. */
  const pause = useCallback(() => {
    pausedNow.current = !pausedNow.current;
    setPaused(pausedNow.current);
    const next = held.current;
    if (pausedNow.current || !next) return;
    held.current = null;
    next();
  }, []);
  const play = useCallback(() => {
    const on = stageRef.current;
    setFirst(false);
    if (!on || !story.length || running.current) return;
    try { sessionStorage.setItem(PLAYED_KEY, 'yes'); } catch { /* Then it plays again after a reload. */ }
    running.current = true;
    on.begin();
    beginning(story).forEach((quantity, id) => on.show(id, quantity));
    setPlaying(true);
    const then = (ms: number, next: () => void) => { timer.current = window.setTimeout(() => { if (pausedNow.current) held.current = next; else next(); }, ms); };
    /** Each one is over before the next begins. */
    const tell = (i: number) => {
      const chapter = story[i];
      if (!chapter) { stop(); return; }
      const { id, from, to } = chapter;
      setTold(chapter);
      if (to > from) {
        on.crane(id, to);
        then(CRANE.all + REST_MS, () => tell(i + 1));
      } else {
        then(READ_MS, () => then(on.take(id, to), () => {
          setTold({ ...chapter, left: to ? `${to.toLocaleString()} left.` : 'None left.' });
          then(LEFT_MS, () => tell(i + 1));
        }));
      }
    };
    then(LOOK_MS, () => tell(0));
  }, [stageRef, story, stop]);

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
    const touched = (e: Event) => { if (floorRef.current?.contains(e.target as Node)) now(e); };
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
  }, [playing, stop, floorRef]);
  useEffect(() => () => { clearTimeout(timer.current); running.current = false; }, []);

  return { playing, told, play, stop, paused, pause, first, known: story.length > 0 };
}
