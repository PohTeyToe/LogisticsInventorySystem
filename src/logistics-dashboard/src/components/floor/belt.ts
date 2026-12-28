import { boxSvg, type Box } from './boxes';
import { wantsStillness } from './stack';

/** Where a box is: its middle, its size and its turn. */
export interface Pose { x: number; y: number; width: number; height: number; turn: number }
interface Loose extends Pose {
  stack: number;
  index: number;
  element: HTMLElement;
  state: 'falls' | 'sinks' | 'rides' | 'returns';
  vy: number;
  spin: number;
  /** How it lies in the end. */
  flat: number;
  drift: number;
  bounced: boolean;
  /** The way back to its stack: from where, to where, and between which moments. */
  from: Pose;
  to: Pose;
  leaves: number;
  lands: number;
}
interface Parts { seams: SVGPathElement | null; rollers: SVGGElement | null; whole: SVGSVGElement | null }

const GRAVITY = 2_600;
const SPEED = 360;
const MOST = 40;
/** How long a bundle takes from its stack to the belt. */
export const SINK_MS = 460;
const part = (t: number) => Math.min(1, Math.max(0, t));

/**
 * The belt under the floor. It stands still until something lies on it, takes that out of sight, and stands still again.
 * It lives outside React, because no count depends on where a box is.
 */
export function createBelt(layer: HTMLElement) {
  const boxes = new Map<string, Loose>();
  let ground = 0;
  let right = () => layer.clientWidth;
  let parts: Parts = { seams: null, rollers: null, whole: null };
  let speed = 0;
  let run = 0;
  let frame = 0;
  let last = 0;

  const key = (stack: number, index: number) => `${stack}:${index}`;
  const paint = (b: Loose) => { b.element.style.transform = `translate3d(${b.x - b.width / 2}px, ${b.y - b.height / 2}px, 0) rotate(${b.turn}deg)`; };
  const gone = (b: Loose) => { b.element.remove(); boxes.delete(key(b.stack, b.index)); };

  function make(stack: number, index: number, pose: Pose, svg: string) {
    const known = boxes.get(key(stack, index));
    if (known) gone(known);
    const [oldest] = boxes.values();
    if (boxes.size >= MOST) gone(oldest);
    const element = document.createElement('i');
    element.dataset.loose = String(stack);
    element.style.cssText = 'position:absolute;left:0;top:0;will-change:transform';
    element.innerHTML = `<svg width="${pose.width}" height="${pose.height}" overflow="visible" style="display:block">${svg}</svg>`;
    layer.append(element);
    // Each one falls a little differently, and always in front of its own stack.
    const chance = Math.abs(Math.sin(index * 91.7 + stack * 3.1) * 43.7) % 1;
    const box: Loose = {
      ...pose, stack, index, element, state: 'falls', vy: -120, spin: 210 + 160 * chance, flat: (chance - 0.5) * 9, drift: (chance - 0.5) * 34, bounced: false,
      from: pose, to: pose, leaves: 0, lands: 0,
    };
    boxes.set(key(stack, index), box);
    paint(box);
    return box;
  }

  function fall(b: Loose, dt: number) {
    b.vy += GRAVITY * dt;
    b.y += b.vy * dt;
    b.x += b.drift * dt;
    b.turn += b.spin * dt;
    const floor = ground - b.height / 2;
    if (b.y < floor) return;
    b.y = floor;
    b.turn = b.flat;
    if (b.bounced || b.vy < 200) { b.state = 'rides'; return; }
    b.bounced = true;
    b.spin = 0;
    b.vy *= -0.2;
  }

  /** Along the belt until it is under its stack, and up to its place. It is there at the moment it was told, however slow the device is. */
  function comeBack(b: Loose, now: number) {
    const t = part((now - b.leaves) / (b.lands - b.leaves));
    const { from, to } = b;
    const lies = from.y >= ground - from.height;
    const along = lies ? part(t / 0.6) : 1;
    const up = lies ? part((t - 0.6) / 0.4) : t;
    const start = lies ? to.x : from.x;
    b.x = from.x + (start - from.x) * (1 - (1 - along) ** 2) + (to.x - start) * up;
    b.y = from.y + (to.y - from.y) * (1 - (1 - up) ** 2) - (up > 0 ? 26 * 4 * up * (1 - up) : 0);
    b.turn = from.turn * (1 - up);
    if (t >= 1) gone(b);
  }

  function step(now: number) {
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;
    let lying = false;
    let back = 0;
    for (const b of [...boxes.values()]) {
      const { x } = b;
      if (b.state === 'falls') fall(b, dt);
      else if (b.state === 'sinks') {
        lying = true; // It runs already when the bundle comes.
        const t = part((now - b.leaves) / SINK_MS);
        b.y = b.from.y + (b.to.y - b.from.y) * t * t * (3 - 2 * t);
        if (t >= 1) b.state = 'rides';
      }
      else if (b.state === 'rides') {
        lying = true;
        b.x += Math.max(0, speed) * dt;
        if (b.x - b.width / 2 > right()) { gone(b); continue; }
      } else { comeBack(b, now); back = Math.min(back, b.x - x); }
      paint(b);
    }
    speed = back ? 0 : lying ? Math.min(SPEED, speed + 1_100 * dt) : Math.max(0, speed - 1_600 * dt);
    const moved = back || speed * dt;
    if (moved) {
      run += moved;
      parts.seams?.setAttribute('stroke-dashoffset', (-run).toFixed(1));
      parts.rollers?.setAttribute('transform', `rotate(${((run / 5) * 57.3).toFixed(0)} 20 15)`);
    }
    parts.whole?.toggleAttribute('data-runs', !!moved || lying);
    frame = boxes.size || speed ? requestAnimationFrame(step) : 0;
  }
  function wake() {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  }

  return {
    place(at: number, end: () => number, all: Parts) {
      ground = at;
      right = end;
      parts = all;
    },
    /** A box leaves its stack. */
    drop(stack: number, sku: string, box: Box, x: number, turn: number) {
      if (wantsStillness()) return;
      make(stack, box.index, { x: x + box.width / 2, y: box.base - box.height / 2, width: box.width - 3, height: box.height, turn }, boxSvg(sku, box));
      wake();
    },
    /** Part of a stack is set down on the belt, upright and in one piece. */
    sink(stack: number, index: number, svg: string, width: number, height: number, x: number, top: number) {
      const pose: Pose = { x: x + width / 2, y: top + height / 2, width, height, turn: 0 };
      Object.assign(make(stack, index, pose, svg), { state: 'sinks', to: { ...pose, y: ground - height / 2 }, leaves: performance.now() });
      wake();
    },
    /** The hand has turned round: these are on their stack again. Tells which of them are on their way there. */
    recall(stack: number, below: number, box: (index: number) => Box, x: number, within: number) {
      const now = performance.now();
      const found: number[] = [];
      for (const b of boxes.values()) {
        if (b.stack !== stack || b.index >= below || b.state === 'returns') continue;
        const { base, height, width } = box(b.index);
        Object.assign(b, { state: 'returns', from: { ...b }, to: { ...b, x: x + width / 2, y: base - height / 2, turn: 0 }, leaves: now, lands: now + within });
        found.push(b.index);
      }
      if (found.length) wake();
      return found;
    },
    /** Undo: the boxes come back the way they went, from where they are or from where they rode out of sight. */
    bring(stack: number, sku: string, list: { box: Box; at: number }[], x: number) {
      const now = performance.now();
      list.forEach(({ box, at }, i) => {
        const to: Pose = { x: x + box.width / 2, y: box.base - box.height / 2, width: box.width - 3, height: box.height, turn: 0 };
        const b = boxes.get(key(stack, box.index)) ?? make(stack, box.index, { ...to, x: right() + box.width * (0.6 + i), y: ground - box.height / 2 }, boxSvg(sku, box));
        Object.assign(b, { state: 'returns', from: { ...b }, to, leaves: now, lands: now + at });
      });
      wake();
    },
    /** What was still on its way to this stack is there now. */
    settle(stack: number) {
      for (const b of [...boxes.values()]) if (b.stack === stack && b.state === 'returns') gone(b);
    },
    /** Nothing lies on it any more. */
    clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      speed = 0;
      parts.whole?.removeAttribute('data-runs');
      boxes.forEach((b) => b.element.remove());
      boxes.clear();
    },
  };
}

export type BeltYard = ReturnType<typeof createBelt>;
