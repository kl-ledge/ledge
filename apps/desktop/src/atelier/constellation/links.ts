import { mergeLinks, taskClosed, type Session, type SessionLink, type Task } from '@ledge/protocol';
import { peerIdOf } from '../peer';
import type { Spot } from './place';

/** The lines between the constellation's agents: which exist, how fresh, their curve and where their count sits. Pure. */

/** A line stays hot this long after the pair's last message; one dated ahead of the clock (another machine's) is no hotter. */
export const HOT_MS = 600_000;

/** `a` and `b`: ids of the sessions drawn, `a < b`. `count`: today's messages, 0 and `at` 0 for a task nobody wrote about. `running` and
 *  `waiting`: the open tasks between the two, taken or not yet; `task`, the latest of them. */
export interface BoardLink { key: string; a: string; b: string; count: number; at: number; hot: boolean; task: Task | null; running: number; waiting: number }

/** `drawn`: any session id of a relay chain → the session drawn for it (`drawnOf`). */
export function boardLinks({ links, sessions, tasks, drawn, now }: {
  links: readonly SessionLink[] | null; sessions: readonly Session[]; tasks: readonly Task[]; drawn: ReadonlyMap<string, string>; now: number;
}): BoardLink[] {
  const lines = new Map<string, BoardLink>();
  const lineOf = (x: string, y: string): BoardLink => {
    const [a, b] = x < y ? [x, y] : [y, x];
    const key = `${a}\n${b}`;
    let line = lines.get(key);
    if (!line) lines.set(key, line = { key, a, b, count: 0, at: 0, hot: false, task: null, running: 0, waiting: 0 });
    return line;
  };
  /** The two circles a line joins; none when an end is not on the board, or both are one circle. */
  const between = (x: string, y: string): BoardLink | null => {
    const a = drawn.get(x), b = drawn.get(y);
    return a === undefined || b === undefined || a === b ? null : lineOf(a, b);
  };

  for (const { a, b, n, at } of mergeLinks((links ?? []).filter(l => drawn.has(l.a) && drawn.has(l.b)), drawn)) {
    Object.assign(lineOf(a, b), { count: n, at: Date.parse(at) });
  }

  // A daemon that sends no links, maybe beside one that does, still tells each session's last message.
  const published = new Set(lines.keys());
  const today = new Date(now).toDateString();
  for (const s of sessions) {
    const peer = peerIdOf(s);
    const sent = new Date(s.lastMessage?.at ?? 0);
    const line = peer === undefined || sent.toDateString() !== today ? null : between(s.id, peer);
    if (line && !published.has(line.key)) Object.assign(line, { count: 1, at: Math.max(line.at, sent.getTime()) });
  }

  for (const task of tasks) {
    const line = taskClosed(task) ? null : between(task.giver, task.owner);
    if (!line) continue;
    if (task.state === 'taken') line.running++; else line.waiting++;
    if (!line.task || task.updatedAt > line.task.updatedAt) line.task = task;
  }

  return [...lines.values()]
    .map(l => ({ ...l, hot: l.count > 0 && Math.abs(now - l.at) < HOT_MS }))
    .sort((x, y) => (x.key < y.key ? -1 : 1));
}

/** A quadratic curve; `mid` is its control point. */
export interface Curve { from: Spot; mid: Spot; to: Spot }

/** What a line leaves free around a circle. */
const RING_GAP = 6;
/** An agent nearer than this to the straight line is gone round, unless it stands this close to one of the ends. */
const CLEARANCE = 95, END_SHARE = 0.12;
/** How far the control point is pushed: the nearer the agent, the further. */
const DETOUR_REACH = 150, DETOUR_GAIN = 1.7;

/** From ring to ring, bent round the first of `others` standing on the way; pass none between two zones. */
export function curveOf(a: Spot & { r: number }, b: Spot & { r: number }, others: readonly Spot[]): Curve {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
  const ux = dx / d, uy = dy / d;
  const from = { x: a.x + ux * (a.r + RING_GAP), y: a.y + uy * (a.r + RING_GAP) };
  const to = { x: b.x - ux * (b.r + RING_GAP), y: b.y - uy * (b.r + RING_GAP) };
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  for (const other of others) {
    const along = ((other.x - a.x) * ux + (other.y - a.y) * uy) / d;
    // Signed: the line bends away from the side the agent stands on.
    const aside = (other.y - a.y) * ux - (other.x - a.x) * uy;
    if (along < END_SHARE || along > 1 - END_SHARE || Math.abs(aside) >= CLEARANCE) continue;
    const push = (aside >= 0 ? -1 : 1) * (DETOUR_REACH - Math.abs(aside)) * DETOUR_GAIN;
    return { from, mid: { x: mid.x - uy * push, y: mid.y + ux * push }, to };
  }
  return { from, mid, to };
}

/** The point at `t` (0 to 1) of the curve. */
export function pointOn({ from, mid, to }: Curve, t: number): Spot {
  const u = 1 - t;
  return { x: u * u * from.x + 2 * t * u * mid.x + t * t * to.x, y: u * u * from.y + 2 * t * u * mid.y + t * t * to.y };
}

/** Half the room a count takes, in board units. */
export const CHIP_HALF = { w: 32, h: 15 };
/** Where a count may sit along its line, the best first. */
const CHIP_PLACES = [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8];
/** How far beside its line it may stand when no place on it is free. The last ones pass a whole label: between two agents one over the
 *  other, there is no other place. Enlarged with the names, the furthest is 93 px of the screen at any zoom out: about the width of a
 *  name, past which it would stand by another agent. */
const CHIP_SHIFTS = [18, 26, 36, 48, 62, 76, 92, 108];
/** Against something covered (1, and up to 1 more for the part covered), the distance from the middle only breaks ties... */
const OFF_CENTRE_COST = 0.5;
/** ...and so does a step aside. */
const SHIFT_COST = 1 / 150;

/** What a count keeps off: a label or another count, or a circle. */
export type Taken = { x0: number; y0: number; x1: number; y1: number } | { x: number; y: number; r: number };

/** How much of a box is covered: 0 clear of it, up to 1. */
function coverOf(x: number, y: number, half: { w: number; h: number }, it: Taken): number {
  if ('r' in it) {
    const near = Math.hypot(Math.max(0, Math.abs(it.x - x) - half.w), Math.max(0, Math.abs(it.y - y) - half.h));
    return near < it.r ? Math.min(1, (it.r - near) / (2 * half.h)) : 0;
  }
  const w = Math.min(x + half.w, it.x1) - Math.max(x - half.w, it.x0), h = Math.min(y + half.h, it.y1) - Math.max(y - half.h, it.y0);
  return w > 0 && h > 0 ? w * h / (4 * half.w * half.h) : 0;
}

/** In how many straight pieces a curve is measured. */
const PIECES = 12;
/** From a point to a curve. */
function apart(p: Spot, c: Curve): number {
  let nearest = Infinity, a = c.from;
  for (let i = 1; i <= PIECES; i++) {
    const b = pointOn(c, i / PIECES), dx = b.x - a.x, dy = b.y - a.y;
    const along = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(a.x + along * dx - p.x, a.y + along * dy - p.y));
    a = b;
  }
  return nearest;
}

interface Place { spot: Spot; cost: number }
/** The place at `t` of the line, `shift` beside it, and what it covers of `taken`: under 1, nothing. */
function placeAt(c: Curve, taken: readonly Taken[], scale: number, width: number, t: number, shift: number): Place {
  const half = { w: width * scale, h: CHIP_HALF.h * scale };
  const on = pointOn(c, t), before = pointOn(c, t - 0.01), after = pointOn(c, t + 0.01);
  const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
  const spot = shift === 0 ? on : { x: on.x - (after.y - before.y) / length * shift * scale, y: on.y + (after.x - before.x) / length * shift * scale };
  // One thing more covered is worse than any part of one; with as many, the smaller part covered wins.
  const cost = taken.reduce((sum, it) => { const part = coverOf(spot.x, spot.y, half, it); return part > 0 ? sum + 1 + part : sum; }, Math.abs(t - 0.5) * OFF_CENTRE_COST + Math.abs(shift) * SHIFT_COST);
  return { spot, cost };
}
const onLine = (c: Curve, taken: readonly Taken[], scale: number, width: number): Place =>
  CHIP_PLACES.map(t => placeAt(c, taken, scale, width, t, 0)).reduce((best, next) => (next.cost < best.cost ? next : best));

const besideLine = (c: Curve, taken: readonly Taken[], scale: number, width: number): Place[] =>
  CHIP_SHIFTS.flatMap(shift => CHIP_PLACES.flatMap(t => [placeAt(c, taken, scale, width, t, -shift), placeAt(c, taken, scale, width, t, shift)]));

/** The place of the line's count that covers none of `taken` (labels, circles, counts already placed), nearest the middle: on the line,
 *  or beside it when nothing is free there, but only where no other of `lines` is nearer: it would be read as that one's. Null when
 *  there is none. `scale`: how much the count is enlarged, once zoomed out; `width`: half of this one's own. */
export function chipSpot(c: Curve, taken: readonly Taken[], scale = 1, width = CHIP_HALF.w, lines: readonly Curve[] = []): Spot | null {
  const on = onLine(c, taken, scale, width);
  if (on.cost < 1) return on.spot;
  const free = besideLine(c, taken, scale, width).filter(p => p.cost < 1).sort((p, q) => p.cost - q.cost);
  return free.find(({ spot }) => { const own = apart(spot, c); return lines.every(l => l === c || apart(spot, l) > own); })?.spot ?? null;
}
/** For a count that must show, free place or not: on its line, where it covers the least. */
export const chipOn = (c: Curve, taken: readonly Taken[], scale = 1, width = CHIP_HALF.w): Spot => onLine(c, taken, scale, width).spot;
/** For a task's count, which always shows: on its line or beside it, where it covers the least, even if another line is nearer. */
export const chipNear = (c: Curve, taken: readonly Taken[], scale = 1, width = CHIP_HALF.w): Spot =>
  [onLine(c, taken, scale, width), ...besideLine(c, taken, scale, width)].reduce((best, next) => (next.cost < best.cost ? next : best)).spot;
