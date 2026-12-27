import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/** Farther than a click that slips. */
const PICKED_UP = 7;

export interface Carried { id: number; x: number; y: number; over?: number }

/** Carrying a stack to a building with the mouse or a finger. The buildings are the elements with `data-bay`. */
export function useCarry(onDrop: (id: number, warehouseId: number) => void) {
  const [carried, setCarried] = useState<Carried>();
  const from = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
  const drop = useRef(onDrop);
  useEffect(() => { drop.current = onDrop; });

  const onLift = useCallback((id: number, e: ReactPointerEvent) => {
    e.preventDefault(); // No text selection, and no scrolling from the handle.
    from.current = { id, x: e.clientX, y: e.clientY };
  }, []);

  useEffect(() => {
    const bayAt = (x: number, y: number) => {
      const bay = document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-bay]');
      return bay ? Number(bay.dataset.bay) : undefined;
    };
    const move = (e: PointerEvent) => {
      const start = from.current;
      if (!start) return;
      setCarried((now) => (now || Math.hypot(e.clientX - start.x, e.clientY - start.y) > PICKED_UP
        ? { id: start.id, x: e.clientX, y: e.clientY, over: bayAt(e.clientX, e.clientY) } : now));
    };
    const stop = (e: PointerEvent) => {
      const start = from.current;
      from.current = undefined;
      setCarried((now) => {
        if (now && start && e.type === 'pointerup') {
          const bay = bayAt(e.clientX, e.clientY);
          if (bay !== undefined) setTimeout(() => drop.current(start.id, bay));
        }
        return undefined;
      });
    };
    const leave = (e: KeyboardEvent) => { if (e.key === 'Escape') { from.current = undefined; setCarried(undefined); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', leave);
    };
  }, []);

  return { carried, onLift };
}
