import { drawingOf } from './goods';
import { wantsStillness } from './stack';

/** Where one drawn piece of a stack is: its middle, its size and its turn. */
export interface Pose { x: number; y: number; width: number; height: number; turn: number }
export interface PieceOf { stack: number; sku: string; index: number }

type State = 'air' | 'rest' | 'back' | 'hung' | 'drop';
interface Body extends PieceOf, Pose {
  element: HTMLElement;
  state: State;
  vx: number;
  vy: number;
  spin: number;
  bounces: number;
  flat: number;
  /** For a way that is known from the start: back to the stack. */
  from?: Pose;
  to?: Pose;
  since: number;
  lasts: number;
  onLand?: () => void;
}
interface Crane { element: HTMLElement; hung: Body[]; x: number; top: number; since: number; released: number; height: number }

const GRAVITY = 2600;
/** A heap that gets higher than this slides apart. */
const HEAP = 46;
const BELT_SPEED = 620;
/** Boxes that nobody can take back lie there this long before the belt starts. */
const LINGER_MS = 2_400;
const LOWER_MS = 520;
const APART_MS = 46;
const HANG = 30;
const MOST_LOOSE = 60;
const near = (angle: number, step: number) => Math.round(angle / step) * step;
const ease = (t: number) => 1 - (1 - t) ** 3;

/**
 * The loose pieces in front of the stacks: they fall on the belt, lie there in a heap, and are carried off or hop back.
 * They live outside React, because each is there for a moment and no count depends on where it is.
 */
export function createYard(layer: HTMLElement) {
  const bodies = new Map<string, Body>();
  const cranes = new Set<Crane>();
  let ground = 0;
  let right = () => layer.clientWidth;
  let seams: SVGPathElement | null = null;
  let kept = false; // Someone may still take them back.
  let quietSince = 0;
  let speed = 0;
  let run = 0;
  let frame = 0;
  let last = 0;

  const key = (stack: number, index: number) => `${stack}:${index}`;
  const paint = (b: Body) => { b.element.style.transform = `translate3d(${b.x - b.width / 2}px, ${b.y - b.height / 2}px, 0) rotate(${b.turn}rad)`; };
  const drop = (b: Body) => { b.element.remove(); bodies.delete(key(b.stack, b.index)); };
  const tall = (b: Pose, turn = b.turn) => (Math.abs(Math.cos(turn)) * b.height + Math.abs(Math.sin(turn)) * b.width) / 2;

  function make(piece: PieceOf, pose: Pose, state: State): Body {
    const known = bodies.get(key(piece.stack, piece.index));
    if (known) drop(known);
    if (bodies.size >= MOST_LOOSE) for (const old of bodies.values()) if (old.state === 'rest') { drop(old); break; }
    const element = document.createElement('div');
    element.style.cssText = `position:absolute;left:0;top:0;width:${pose.width}px;height:${pose.height}px;will-change:transform`;
    element.innerHTML = `<svg width="${pose.width}" height="${pose.height}" overflow="visible" style="display:block">${drawingOf(piece.sku)(pose.width, pose.height, piece.index)}</svg>`;
    layer.append(element);
    const body: Body = { ...piece, ...pose, element, state, vx: 0, vy: 0, spin: 0, bounces: 0, flat: 0, since: performance.now(), lasts: 0 };
    bodies.set(key(piece.stack, piece.index), body);
    paint(body);
    return body;
  }

  /** How high the boxes lie where this one comes down. */
  function heapAt(b: Pose, x = b.x, share = 0.62) {
    let height = 0;
    for (const other of bodies.values()) {
      if (other.state === 'rest' && Math.abs(other.x - x) < ((other.width + b.width) / 2) * share) height = Math.max(height, ground - other.y + other.height * 0.42);
    }
    return height;
  }

  function fall(b: Body, dt: number) {
    b.vy += GRAVITY * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < b.width / 2) b.vx = Math.abs(b.vx);
    if (b.bounces) b.spin += (b.flat - b.turn) * 190 * dt - b.spin * 15 * dt;
    b.turn += b.spin * dt;
    if (b.vy < 0) return;
    const heap = heapAt(b);
    const floor = ground - heap;
    if (b.y + tall(b) < floor) return;
    if (heap > HEAP && b.bounces < 4) { // It rolls off the others.
      b.y = floor - tall(b);
      b.vx = (Math.sign(b.vx) || 1) * (130 + 40 * b.bounces);
      b.vy = -210;
      b.spin = Math.sign(b.vx) * 5;
      b.flat = near(b.turn + b.spin * 0.2, Math.PI);
      b.bounces++;
      return;
    }
    const slope = (heapAt(b, b.x - b.width / 3, 0.4) - heapAt(b, b.x + b.width / 3, 0.4)) / b.width;
    if (b.bounces < 2 && b.vy > 160) {
      b.y = floor - tall(b);
      b.vy *= -0.27;
      b.vx *= 0.45;
      b.flat = near(b.turn, Math.PI) + Math.max(-0.3, Math.min(0.3, slope)) + Math.sin(b.index * 7.3 + b.stack) * 0.05;
      b.bounces++;
      return;
    }
    b.state = 'rest';
    b.y = floor - tall(b, b.flat) + 1;
    b.turn = b.flat;
    b.vx = 0;
  }

  function travel(b: Body, now: number) {
    const t = Math.min(1, Math.max(0, (now - b.since) / b.lasts));
    const { from, to } = b as { from: Pose; to: Pose };
    const up = Math.max(26, (from.y - to.y) * 0.18);
    b.x = from.x + (to.x - from.x) * ease(t);
    b.y = from.y + (to.y - from.y) * ease(t) - up * 4 * t * (1 - t);
    b.turn = from.turn + (to.turn - from.turn) * ease(t);
    if (t < 1) return;
    drop(b);
    b.onLand?.();
  }

  function lower(crane: Crane, now: number) {
    const t = now - crane.since;
    const down = Math.min(1, t / LOWER_MS);
    const swing = Math.sin(t / 95) * 7 * Math.exp(-t / 260);
    const all = crane.hung.length;
    // One after another, from the lowest.
    while (crane.released < all && t > LOWER_MS + crane.released * APART_MS) {
      const b = crane.hung[crane.released++];
      if (b.state !== 'hung') continue;
      b.state = 'drop';
      b.vy = 60;
    }
    const gone = t - LOWER_MS - all * APART_MS - 120;
    const y = (crane.top - HANG) * ease(down) - (1 - ease(down)) * (crane.height + 60) - (gone > 0 ? ((gone / 1000) ** 2) * 2400 : 0);
    crane.element.style.transform = `translate3d(${crane.x + swing}px, ${y}px, 0)`;
    for (const b of crane.hung) {
      if (b.state !== 'hung') continue;
      b.x = b.to!.x + swing;
      b.y = b.to!.y - HANG - (crane.top - HANG - y);
      paint(b);
    }
    if (gone > 0 && y < -80) { crane.element.remove(); cranes.delete(crane); }
  }

  function step(now: number) {
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;
    let moving = cranes.size > 0;
    let lying = 0;
    for (const crane of cranes) lower(crane, now);
    for (const b of bodies.values()) {
      if (b.state === 'air') fall(b, dt);
      else if (b.state === 'back') travel(b, now);
      else if (b.state === 'drop') {
        b.vy += GRAVITY * dt;
        b.y += b.vy * dt;
        b.x += (b.to!.x - b.x) * Math.min(1, dt * 30);
        if (b.y >= b.to!.y) { drop(b); b.onLand?.(); }
      } else if (b.state === 'rest') { lying++; if (speed) b.x += speed * dt; }
      if (b.state === 'rest') { if (b.x - b.width > right()) drop(b); } else { moving = true; quietSince = now; }
      if (b.element.isConnected) paint(b);
    }
    const carries = lying > 0 && !kept && now - quietSince > LINGER_MS * (speed ? 0 : 1);
    speed = carries ? Math.min(BELT_SPEED, speed + 1100 * dt) : Math.max(0, speed - 2600 * dt);
    if (speed) { run += speed * dt; seams?.setAttribute('stroke-dashoffset', (-run).toFixed(1)); }
    if (moving || speed || (lying && !kept)) frame = requestAnimationFrame(step);
    else frame = 0;
  }
  function wake() {
    if (frame) return;
    last = performance.now();
    quietSince = last;
    frame = requestAnimationFrame(step);
  }

  return {
    place(at: number, end: () => number, belt: SVGPathElement | null) {
      const moved = at - ground;
      ground = at;
      right = end;
      seams = belt;
      if (moved) for (const b of bodies.values()) if (b.state === 'rest') { b.y += moved; paint(b); }
    },
    /** They stay as long as the change can be taken back. Then the belt runs. */
    keep(on: boolean) {
      if (kept === on) return;
      kept = on;
      if (!on && bodies.size) { wake(); quietSince = -Infinity; }
    },
    /** A piece comes off its stack. One that is on its way back turns round. */
    shed(piece: PieceOf, pose: Pose, vx: number, vy: number) {
      if (wantsStillness()) return;
      const known = bodies.get(key(piece.stack, piece.index));
      const b = known?.state === 'back' ? known : make(piece, pose, 'air');
      const mess = Math.sin(piece.index * 7.3 + piece.stack);
      b.state = 'air';
      b.onLand = undefined;
      b.bounces = 0;
      const spread = Math.abs(Math.sin(piece.index * 91.7 + piece.stack * 3.1) * 43.7) % 1;
      b.vx = vx * (0.45 + 1.5 * spread);
      b.vy = vy;
      b.spin = Math.sign(vx) * (4.2 + 2.6 * mess);
      wake();
    },
    /** A piece goes back to its place on the stack: from the heap, or from the end of the belt when it had gone. */
    recall(piece: PieceOf, to: Pose, wait: number, onLand: () => void) {
      if (wantsStillness()) { onLand(); return; }
      const known = bodies.get(key(piece.stack, piece.index));
      const b = known ?? make(piece, { ...to, x: right() + 30, y: ground - to.height / 2 }, 'back');
      b.state = 'back';
      b.from = { x: b.x, y: b.y, width: b.width, height: b.height, turn: b.turn };
      b.to = { ...to, turn: near(b.turn, Math.PI * 2) };
      b.since = performance.now() + wait;
      b.lasts = Math.min(460, 210 + Math.hypot(b.x - to.x, b.y - to.y) * 0.6);
      b.onLand = onLand;
      wake();
    },
    /** A crane brings pieces, the lowest first in the list, and lets them go over the stack. */
    deliver(pieces: (PieceOf & { to: Pose })[], onLand: () => void) {
      if (wantsStillness() || !pieces.length) { pieces.forEach(onLand); return; }
      const { x, width } = pieces[0].to;
      const top = pieces.at(-1)!.to;
      const element = document.createElement('div');
      element.style.cssText = 'position:absolute;left:0;top:0;will-change:transform';
      const w = width + 14;
      element.innerHTML = `<svg width="1" height="1" overflow="visible" style="display:block;color:var(--ink)"><g transform="translate(${-w / 2} -26)" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">`
        + `<path d="M${w / 2} -1600V-6" stroke-width="2.4"/><path d="M${w / 2 - 7} -16h14v12h-14z" fill="var(--g-steel)"/><path d="M${w / 2} -4L4 14M${w / 2} -4L${w - 4} 14" fill="none"/>`
        + `<path d="M0 14H${w}V22H0Z" fill="var(--g-orange)"/><path d="M2 22v9l4 -3v-6zM${w - 2} 22v9l-4 -3v-6z" fill="var(--g-black)"/></g></svg>`;
      layer.append(element);
      const height = pieces.at(0)!.to.y - top.y + top.height;
      const crane: Crane = { element, hung: [], x, top: top.y - top.height / 2, since: performance.now(), released: 0, height };
      crane.hung = pieces.map((piece) => {
        const b = make(piece, { ...piece.to, y: -2000 }, 'hung');
        b.to = piece.to;
        b.onLand = onLand;
        return b;
      });
      cranes.add(crane);
      wake();
    },
    /** Whether some of its pieces still lie in front of it. */
    holds: (stack: number) => [...bodies.values()].some((b) => b.stack === stack && (b.state === 'rest' || b.state === 'air')),
    /** Someone takes hold of a stack: what was still on its way there is there now. */
    settle(stack: number) {
      for (const b of [...bodies.values()]) if (b.stack === stack && b.state !== 'air' && b.state !== 'rest') drop(b);
    },
    end() {
      cancelAnimationFrame(frame);
      frame = 0;
      layer.replaceChildren();
      bodies.clear();
      cranes.clear();
    },
  };
}

export type Yard = ReturnType<typeof createYard>;
