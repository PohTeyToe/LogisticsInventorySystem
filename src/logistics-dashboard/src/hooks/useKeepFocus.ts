import { useLayoutEffect, useRef, type RefObject } from 'react';

const usable = (element: Element | null | undefined): element is HTMLElement => element instanceof HTMLElement && element.isConnected && !element.matches(':disabled');

/**
 * When the button that was pressed goes away with the press, the focus falls back to the top of the page. This gives it to
 * what comes next instead: the first of `next`, in that order, that is here.
 */
export function useKeepFocus(area: RefObject<HTMLElement | null>, next: string[]) {
  const last = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const enter = (e: FocusEvent) => { last.current = e.target as Element; };
    // Someone who leaves by hand is let go. A browser also says so for an element that is just being taken away, and only a
    // moment later it is clear which of the two it was.
    const leave = (e: FocusEvent) => {
      const left = e.target as Element;
      queueMicrotask(() => { if (last.current === left && usable(left) && document.activeElement !== left) last.current = null; });
    };
    element.addEventListener('focusin', enter);
    element.addEventListener('focusout', leave);
    return () => { element.removeEventListener('focusin', enter); element.removeEventListener('focusout', leave); };
  }, [area]);
  // After every drawing, because any of them can take the button away.
  useLayoutEffect(() => {
    if (!last.current || usable(last.current)) return;
    const now = document.activeElement;
    if (now && now !== document.body && now !== last.current) { last.current = null; return; }
    const target = next.map((selector) => area.current?.querySelector(selector)).find(usable);
    if (target) target.focus({ preventScroll: true });
  });
}
