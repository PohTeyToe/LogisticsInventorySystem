/** What a crane brings: the drawing, and where its left upper corner has to be in the end. */
export interface Load { x: number; y: number; width: number; height: number; svg: string }
interface Job { load: Load; onLand: () => void; onGone: () => void }

const DOWN_MS = 1_000;
const REST_MS = 260;
const UP_MS = 700;
const ALL_MS = DOWN_MS + REST_MS + UP_MS;

/**
 * One crane for the whole floor: it comes down with a load, sets it down and goes up again, and then brings the next one.
 * It lives outside React, because it is there for a moment. What has landed is told by a clock and not by the picture,
 * because a window that nobody sees draws nothing.
 */
export function createCrane(layer: HTMLElement) {
  const waiting: Job[] = [];
  let now: { job: Job; element: HTMLElement; timers: number[] } | undefined;

  function next() {
    const job = waiting.shift();
    if (!job) return;
    const { x, y, width, height, svg } = job.load;
    const w = width + 12;
    const element = document.createElement('div');
    element.dataset.crane = '';
    element.style.cssText = `position:absolute;left:${x}px;top:0;will-change:transform;transform:translateY(${-height - 60}px)`;
    element.innerHTML = `<svg width="${width}" height="${height}" overflow="visible" style="display:block"><g data-load>${svg}</g>`
      + `<g transform="translate(${width / 2} -6)" stroke="var(--ink)" stroke-width="1.4" stroke-linejoin="round"><path d="M0 -2400V-28" stroke="var(--text-primary)" stroke-width="2.4"/><path d="M-7 -30h14v11h-14z" fill="var(--g-steel)"/><path d="M0 -19L${4 - w / 2} -6M0 -19L${w / 2 - 4} -6" fill="none" stroke="var(--text-primary)"/>`
      + `<path d="M${-w / 2} -7H${w / 2}V1H${-w / 2}Z" fill="var(--g-orange)"/><path d="M${2 - w / 2} 1v9l4 -3v-6zM${w / 2 - 2} 1v9l-4 -3v-6z" fill="var(--g-black)"/></g></svg>`;
    layer.append(element);
    const high = { transform: `translateY(${-height - 60}px)` };
    const low = { transform: `translateY(${y}px)` };
    element.animate?.(
      [{ ...high, easing: 'cubic-bezier(.4,0,.3,1)' }, { ...low, offset: DOWN_MS / ALL_MS }, { ...low, offset: (DOWN_MS + REST_MS) / ALL_MS, easing: 'cubic-bezier(.5,0,.8,.6)' }, { transform: 'translateY(-80px)' }],
      { duration: ALL_MS, fill: 'forwards' },
    );
    now = {
      job, element, timers: [
        window.setTimeout(() => { element.querySelector('[data-load]')!.remove(); job.onLand(); }, DOWN_MS), // It is part of the stack now.
        window.setTimeout(() => { stop(); job.onGone(); next(); }, ALL_MS),
      ],
    };
  }
  function stop() {
    now?.timers.forEach(clearTimeout);
    now?.element.remove();
    now = undefined;
  }

  return {
    /** The one that somebody is looking at goes before the others of the same order. Returns how to call it off. */
    deliver(load: Load, first: boolean, onLand: () => void, onGone: () => void) {
      const job = { load, onLand, onGone };
      if (first) waiting.unshift(job); else waiting.push(job);
      // Everything that came with this order is told in one go.
      queueMicrotask(() => { if (!now) next(); });
      return () => {
        const at = waiting.indexOf(job);
        if (at >= 0) waiting.splice(at, 1);
        if (now?.job === job) { stop(); next(); }
      };
    },
    end() {
      waiting.length = 0;
      stop();
    },
  };
}

export type Crane = ReturnType<typeof createCrane>;
