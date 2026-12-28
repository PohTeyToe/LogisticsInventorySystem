import { drawingOf } from './goods';
import { wantsStillness } from './stack';

/** Where one drawn piece of a stack is: its middle, its size and its turn. */
export interface Pose { x: number; y: number; width: number; height: number; turn: number }
export interface PieceOf { stack: number; sku: string; index: number }
/** What a crane brings: the drawing, and where its left upper corner has to be in the end. */
export interface Load { stack: number; x: number; y: number; width: number; height: number; svg: string }

type State = 'slid' | 'air' | 'rest' | 'ride' | 'back';
interface Body extends PieceOf, Pose {
  element: HTMLElement;
  state: State;
  vx: number;
  vy: number;
  spin: number;
  bounces: number;
  flat: number;
  /** The way back to the stack. */
  from?: Pose;
  to?: Pose;
  since: number;
  lasts: number;
  onLand?: () => void;
}
interface Crane { stack: number; element: HTMLElement; load: Element; y: number; high: number; since: number; onLand?: () => void; onGone: () => void }

const GRAVITY = 2600;
/** A heap that gets higher than this slides apart. */
const HEAP = 40;
const BELT_SPEED = 520;
const HOME_SPEED = 1_400;
/** The boxes lie still for a moment before the belt takes them. */
const LINGER_MS = 700;
const DOWN_MS = 1_000;
const REST_MS = 260;
const UP_MS = 700;
const MOST_LOOSE = 60;
const near = (angle: number, step: number) => Math.round(angle / step) * step;
const ease = (t: number) => 1 - (1 - t) ** 3;
const glide = (t: number) => t * t * (3 - 2 * t);
const part = (t: number) => Math.min(1, Math.max(0, t));

/**
 * What is not on a stack: pieces that fall on the belt and ride out of sight, where they wait to be taken back, and what a
 * crane brings. It lives outside React, because all of it is there for a moment and no count depends on where it is.
 */
export function createYard(layer: HTMLElement) {
  const bodies = new Map<string, Body>();
  const cranes = new Set<Crane>();
  let ground = 0;
  let right = () => layer.clientWidth;
  let belt: { seams: SVGPathElement | null; rollers: SVGGElement | null } = { seams: null, rollers: null };
  let held = false; // A hand is on a stack, so the belt waits.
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
    const body: Body = { stack: piece.stack, sku: piece.sku, index: piece.index, ...pose, element, state, vx: 0, vy: 0, spin: 0, bounces: 0, flat: 0, since: performance.now(), lasts: 0 };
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
    if (heap > HEAP && b.bounces < 5) { // It rolls off the others.
      b.y = floor - tall(b);
      b.vx = (Math.sign(b.vx) || 1) * (150 + 40 * b.bounces);
      b.vy = -210;
      b.spin = Math.sign(b.vx) * 5;
      b.flat = near(b.turn + b.spin * 0.2, Math.PI);
      b.bounces++;
      return;
    }
    const slope = (heapAt(b, b.x - b.width / 3, 0.4) - heapAt(b, b.x + b.width / 3, 0.4)) / b.width;
    if (b.bounces < 2 && b.vy > 160) {
      b.y = floor - tall(b);
      b.vy *= -0.22;
      b.vx *= 0.4;
      b.flat = near(b.turn, Math.PI) + Math.max(-0.3, Math.min(0.3, slope)) + Math.sin(b.index * 7.3 + b.stack) * 0.04;
      b.bounces++;
      return;
    }
    b.state = 'rest';
    b.y = floor - tall(b, b.flat) + 1;
    b.turn = b.flat;
    b.vx = 0;
  }

  /** From where it is now to its place on the stack. */
  function hop(b: Body, wait = 0) {
    b.state = 'back';
    b.from = { x: b.x, y: b.y, width: b.width, height: b.height, turn: b.turn };
    b.to = { ...b.to!, turn: near(b.turn, Math.PI * 2) };
    b.since = performance.now() + wait;
    b.lasts = Math.min(460, 210 + Math.hypot(b.x - b.to.x, b.y - b.to.y) * 0.6);
  }
  function travel(b: Body, now: number) {
    const t = part((now - b.since) / b.lasts);
    const { from, to } = b as { from: Pose; to: Pose };
    const up = Math.max(26, (from.y - to.y) * 0.18);
    b.x = from.x + (to.x - from.x) * ease(t);
    b.y = from.y + (to.y - from.y) * ease(t) - up * 4 * t * (1 - t);
    b.turn = from.turn + (to.turn - from.turn) * ease(t);
    if (t < 1) return;
    drop(b);
    b.onLand?.();
  }

  /** Down with the whole load, a rest, and up without it. */
  function lower(crane: Crane, now: number) {
    const t = now - crane.since;
    const y = t < DOWN_MS ? crane.high + (crane.y - crane.high) * glide(part(t / DOWN_MS)) : crane.y - (crane.y + 80) * glide(part((t - DOWN_MS - REST_MS) / UP_MS));
    crane.element.style.transform = `translate3d(0, ${y}px, 0)`;
    if (t >= DOWN_MS && crane.onLand) {
      const { onLand } = crane;
      crane.onLand = undefined;
      crane.load.remove(); // It is part of the stack now.
      onLand();
    }
    if (t > DOWN_MS + REST_MS + UP_MS) { crane.element.remove(); cranes.delete(crane); crane.onGone(); }
  }

  function step(now: number) {
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;
    let moving = cranes.size > 0;
    let lying = 0;
    let coming = 0;
    for (const crane of cranes) lower(crane, now);
    for (const b of bodies.values()) {
      if (b.state === 'slid') continue; // It is in a hand.
      if (b.state === 'air') fall(b, dt);
      else if (b.state === 'back') travel(b, now);
      else if (b.state === 'ride') {
        coming++;
        b.x += speed * dt;
        if (b.x <= b.to!.x + b.width) hop(b);
      } else { lying++; b.x += Math.max(speed, 0) * dt; }
      if (b.state === 'rest') { if (b.x - b.width > right()) drop(b); } else { moving = true; if (b.state === 'air') quietSince = now; }
      if (b.element.isConnected) paint(b);
    }
    const goal = coming ? -HOME_SPEED : lying && !held && now - quietSince > LINGER_MS ? BELT_SPEED : 0;
    const change = (coming ? 9_000 : goal ? 900 : 3_400) * dt;
    speed = Math.abs(goal - speed) <= change ? goal : speed + Math.sign(goal - speed) * change;
    if (speed) {
      run += speed * dt;
      belt.seams?.setAttribute('stroke-dashoffset', (-run).toFixed(1));
      belt.rollers?.setAttribute('transform', `rotate(${((run / 6.5) * 57.3).toFixed(0)} 20 18)`);
    }
    frame = moving || speed || (lying && !held) ? requestAnimationFrame(step) : 0;
  }
  function wake() {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  }

  return {
    place(at: number, end: () => number, parts: typeof belt) {
      const lowerBy = at - ground;
      ground = at;
      right = end;
      belt = parts;
      if (lowerBy) for (const b of bodies.values()) if (b.state === 'rest') { b.y += lowerBy; paint(b); }
    },
    /** While a hand is on a stack, what has fallen stays in front of it. */
    hold(on: boolean) {
      held = on;
      quietSince = performance.now();
      if (!on && bodies.size) wake();
    },
    /** The top piece, as far as a hand has pushed it over the edge. It is the one that then falls. */
    slide(piece: PieceOf, pose: Pose) {
      const known = bodies.get(key(piece.stack, piece.index));
      const b = known?.state === 'slid' ? known : make(piece, pose, 'slid');
      Object.assign(b, { x: pose.x, y: pose.y, turn: pose.turn });
      paint(b);
    },
    /** It is on the stack again. */
    unslide(piece: PieceOf) {
      const b = bodies.get(key(piece.stack, piece.index));
      if (b?.state === 'slid') drop(b);
    },
    /** A piece comes off its stack. One that is on its way back turns round. */
    shed(piece: PieceOf, pose: Pose, vx: number, vy: number) {
      if (wantsStillness()) return;
      const known = bodies.get(key(piece.stack, piece.index));
      const b = known?.state === 'back' || known?.state === 'slid' ? known : make(piece, pose, 'air');
      const spread = Math.abs(Math.sin(piece.index * 91.7 + piece.stack * 3.1) * 43.7) % 1;
      b.state = 'air';
      b.onLand = undefined;
      b.bounces = 0;
      b.vx = vx * (0.5 + 1.2 * spread);
      b.vy = vy;
      b.spin = Math.sign(vx) * 4;
      quietSince = performance.now();
      wake();
    },
    /** The hand has turned round: a piece that has just fallen goes back to its place. */
    recall(piece: PieceOf, to: Pose, onLand: () => void) {
      const b = bodies.get(key(piece.stack, piece.index));
      if (!b || wantsStillness()) { if (b) drop(b); onLand(); return; }
      b.to = to;
      b.onLand = onLand;
      hop(b);
      wake();
    },
    /** Undo: the pieces come back, on the belt when they had gone. */
    bringBack(pieces: (PieceOf & { to: Pose })[], onLand: () => void) {
      let gone = 0;
      let here = 0;
      for (const piece of pieces) {
        const known = bodies.get(key(piece.stack, piece.index));
        const b = known ?? make(piece, { ...piece.to, x: right() + piece.to.width * (0.6 + 1.05 * gone++), y: ground - piece.to.height / 2 }, 'ride');
        b.to = piece.to;
        b.onLand = onLand;
        if (known) hop(b, here++ * 45);
      }
      wake();
    },
    /** New goods, all at once. */
    deliver({ stack, x, y, width, height, svg }: Load, onLand: () => void, onGone: () => void) {
      const w = width + 12;
      const element = document.createElement('div');
      element.style.cssText = `position:absolute;left:${x}px;top:0;will-change:transform`;
      element.innerHTML = `<svg width="${width}" height="${height}" overflow="visible" style="display:block"><g data-load>${svg}</g>`
        + `<g transform="translate(${width / 2} -6)" stroke="var(--ink)" stroke-width="1.4" stroke-linejoin="round"><path d="M0 -2400V-28" stroke-width="2.4"/><path d="M-7 -30h14v11h-14z" fill="var(--g-steel)"/><path d="M0 -19L${4 - w / 2} -6M0 -19L${w / 2 - 4} -6" fill="none"/>`
        + `<path d="M${-w / 2} -7H${w / 2}V1H${-w / 2}Z" fill="var(--g-orange)"/><path d="M${2 - w / 2} 1v9l4 -3v-6zM${w / 2 - 2} 1v9l-4 -3v-6z" fill="var(--g-black)"/></g></svg>`;
      const crane: Crane = { stack, element, load: element.querySelector('[data-load]')!, y, high: -height - 60, since: performance.now(), onLand, onGone };
      element.style.transform = `translate3d(0, ${crane.high}px, 0)`;
      layer.append(element);
      cranes.add(crane);
      wake();
    },
    /** Someone takes hold of a stack: what was still on its way there is there now. */
    settle(stack: number) {
      for (const b of [...bodies.values()]) if (b.stack === stack && b.state !== 'air' && b.state !== 'rest') drop(b);
      for (const crane of [...cranes]) if (crane.stack === stack) { crane.element.remove(); cranes.delete(crane); }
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
