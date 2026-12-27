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
    // Someone who leaves by hand is let go. An element that is taken away is not left by hand.
    const leave = (e: FocusEvent) => { if (usable(e.target as Element) && !element.contains(e.relatedTarget as Node | null)) last.current = null; };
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
