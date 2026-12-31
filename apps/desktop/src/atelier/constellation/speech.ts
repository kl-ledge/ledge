import type { Session, TaskTransmission } from '@ledge/protocol';
import { BUBBLE_MS, isRecent, type MessageClock, type Recent } from '../MessageLayer';
import type { Taken } from './links';
import type { Spot } from './place';

/** What is being said on the board, and where its bubbles stand. Pure. */

/** The most bubbles at once: the oldest leaves. */
export const SAYS_MAX = 3;

/** A message, or a task handed over, less than BUBBLE_MS old. */
export interface Said {
  key: string;
  /** The session it comes from, drawn or not. */
  speaker: string;
  /** The agent drawn for it; undefined when it is not on the board. */
  from: string | undefined;
  /** The agents drawn it goes to. */
  to: readonly string[];
  /** Who it goes to, in words. */
  names: string;
  text: string;
  op: TaskTransmission['op'] | null;
  at: number;
}

const nameOf = (s: Session): string => s.label ?? s.name;

/** Everything said lately, the oldest first, also by those a filter hides. `drawn`: any session of a relay → the one drawn. */
export function saidOf({ sessions, clock, tasks, drawn, recipientsOf }: {
  sessions: readonly Session[]; clock: MessageClock; tasks: readonly Recent[]; drawn: ReadonlyMap<string, string>; recipientsOf(s: Session): readonly string[];
}): Said[] {
  const known = new Map(sessions.map(s => [s.id, s]));
  const ends = (speaker: string, ids: readonly string[]) => {
    const from = drawn.get(speaker);
    return { speaker, from, to: [...new Set(ids.flatMap(id => drawn.get(id) ?? []))].filter(id => id !== from) };
  };
  /** `then`: the name the message itself gives, for one Ledge does not know. */
  const words = (ids: readonly string[], then: string) => ids.flatMap(id => known.get(id) ?? []).map(nameOf).join(', ') || then.replace(/^@projet:/i, '');
  const messages = sessions.filter(s => isRecent(s, clock, BUBBLE_MS)).map((s): Said => {
    const m = s.lastMessage!, ids = recipientsOf(s);
    return { key: `${s.id}\n${m.id}`, ...ends(s.id, ids), names: words(ids, m.to), text: m.summary, op: null, at: clock.timeOf(s)! };
  });
  const handed = tasks.map(({ task, tr, at }): Said => ({
    key: `${task.id}#${tr.index}`, ...ends(tr.from, [tr.to]), names: words([tr.to], tr.toName), text: tr.op === 'pass' && tr.note ? tr.note : task.title, op: tr.op, at
  }));
  return [...messages, ...handed].sort((a, b) => a.at - b.at);
}

/** Those that get a bubble: an agent's last word only, the newest SAYS_MAX. One of `held`, pointed at or focused, keeps its place whatever
 *  is said meanwhile. */
export function bubblesOf(said: readonly Said[], held: readonly Said[] = []): (Said & { from: string })[] {
  const last = new Map<string, Said & { from: string }>();
  for (const one of [...said, ...held]) if (one.from !== undefined) last.set(one.from, { ...one, from: one.from });
  const all = [...last.values()].sort((a, b) => a.at - b.at);
  const kept = new Set(held.map(h => h.key));
  while (all.length > SAYS_MAX) all.splice(Math.max(0, all.findIndex(b => !kept.has(b.key))), 1);
  return all;
}

export interface Rect { x0: number; y0: number; x1: number; y1: number }
/** An agent as a bubble sees it, in board units. */
export interface Standing extends Spot {
  /** Its circle first, its helpers', and its label last. */
  taken: readonly Taken[];
  /** Its state's tag, in its label. */
  badge: Rect | null;
  /** It waits for the user. */
  waits: boolean;
}
/** Where a bubble stands from its agent, the best first. Over or under it: in the middle, or from an edge of its circle. */
const SIDES = ['over', 'over-right', 'over-left', 'right', 'left', 'under', 'under-right', 'under-left'] as const;
export type Side = (typeof SIDES)[number];

/** Between a bubble and its agent, between two bubbles, and between one and the stage's edge. */
const GAP = 8, APART = 4, EDGE = 6;
/** What standing over something costs: a whole board of labels is worth less than one circle or tag, and so on. */
const CIRCLE = 1e3, WAITING = 1e6, BLOCKED = 1e9;

const rectOf = (t: Taken): Rect => ('r' in t ? { x0: t.x - t.r, y0: t.y - t.r, x1: t.x + t.r, y1: t.y + t.r } : t);
const boxOf = (all: readonly Rect[]): Rect => all.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
const meet = (a: Rect, b: Rect, gap = 0): boolean => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;
const over = (a: Rect, t: Taken): boolean => ('r' in t ? Math.hypot(t.x - Math.max(a.x0, Math.min(a.x1, t.x)), t.y - Math.max(a.y0, Math.min(a.y1, t.y))) < t.r : meet(a, t));

/** Where each bubble's corner goes, in the stage's points, and the side it is on: null at the edge, its agent being out of sight. */
export type Placed = { at: Spot; side: Side | null };

/**
 * Whole in the stage, and never on its own agent: null when there is no such place. A bubble with a `side` keeps it as long as it holds
 * there. Another takes the one that covers no agent waiting for the user, then the fewest circles and tags, then the fewest labels; off
 * the other bubbles and `fixed` (Ledge's corner, the zoom bar, the popup) if it can.
 */
export function placeBubbles({ bubbles, agents, camera, stage, fixed }: {
  bubbles: readonly { from: string; w: number; h: number; side: Side | null }[]; agents: ReadonlyMap<string, Standing>;
  camera: Spot & { s: number }; stage: { w: number; h: number }; fixed: readonly Rect[];
}): (Placed | null)[] {
  const taken = [...fixed];
  const shown = ({ x0, y0, x1, y1 }: Rect): Rect => ({ x0: x0 * camera.s + camera.x, y0: y0 * camera.s + camera.y, x1: x1 * camera.s + camera.x, y1: y1 * camera.s + camera.y });
  const one = bubbles.map(({ from, w, h, side }) => {
    const agent = agents.get(from)!, own = agent.taken.map(t => shown(rectOf(t))), ring = own[0]!, box = boxOf(own), x = agent.x * camera.s + camera.x;
    const at = (spot: Spot): Rect => ({ x0: spot.x, y0: spot.y, x1: spot.x + w, y1: spot.y + h });
    const inX = (v: number) => Math.max(EDGE, Math.min(stage.w - EDGE - w, v)), inY = (v: number) => Math.max(EDGE, Math.min(stage.h - EDGE - h, v));
    const whole = (spot: Spot) => spot.x >= EDGE && spot.y >= EDGE && spot.x + w <= stage.w - EDGE && spot.y + h <= stage.h - EDGE;
    const middle = inX(x - w / 2), above = box.y0 - GAP - h;
    const on = (s: Side): Spot | null => {
      let spot: Spot;
      if (s === 'right' || s === 'left') {
        // From the foot of the circle up, off what the agent has at that height.
        const y = inY(Math.min((ring.y0 + ring.y1 - h) / 2, ring.y1 - h)), level = own.filter(p => p.y0 < y + h && y < p.y1);
        if (level.length === 0) return null;
        const { x0, x1 } = boxOf(level);
        spot = { x: s === 'right' ? x1 + GAP : x0 - GAP - w, y };
      } else {
        const left = s.endsWith('right') ? inX(ring.x0) : s.endsWith('left') ? inX(ring.x1 - w) : middle;
        // Slid along the edge, it may no longer be over its agent.
        if (x < left || x > left + w) return null;
        spot = { x: left, y: s.startsWith('over') ? above : box.y1 + GAP };
      }
      return whole(spot) ? spot : null;
    };
    const blocked = (spot: Spot) => taken.some(b => meet(at(spot), b, APART));
    const costOf = (spot: Spot) => {
      const b = at(spot), under: Rect = { x0: (b.x0 - camera.x) / camera.s, y0: (b.y0 - camera.y) / camera.s, x1: (b.x1 - camera.x) / camera.s, y1: (b.y1 - camera.y) / camera.s };
      let cost = blocked(spot) ? BLOCKED : 0;
      for (const [id, other] of agents) {
        if (id === from) continue;
        const hit = other.taken.map(t => over(under, t));
        // Its tag may be wider than its label.
        const tag = other.badge !== null && meet(under, other.badge);
        if (!tag && !hit.includes(true)) continue;
        const label = hit.pop();
        cost += (other.waits ? WAITING : 0) + CIRCLE * (hit.filter(Boolean).length + (tag ? 1 : 0)) + (label ? 1 : 0);
      }
      return cost;
    };
    const cheapest = (all: readonly Placed[]) => all.map(p => ({ p, cost: costOf(p.at) })).reduce<{ p: Placed; cost: number } | null>((best, next) => (best && best.cost <= next.cost ? best : next), null);
    return {
      keep(): Placed | null {
        const spot = side && on(side);
        return spot && !blocked(spot) ? { at: spot, side } : null;
      },
      choose(): Placed | null {
        const sides = SIDES.flatMap((s): Placed[] => { const spot = on(s); return spot ? [{ at: spot, side: s }] : []; });
        const best = cheapest(sides);
        if (best && best.cost < BLOCKED) return best.p;
        // At the edge its agent is behind, past what stands there, or in a corner.
        const y = inY(above), right = stage.w - EDGE - w, foot = stage.h - EDGE - h;
        const edges = [{ x: middle, y }, ...taken.flatMap(b => [{ x: b.x1 + GAP, y }, { x: b.x0 - GAP - w, y }, { x: middle, y: b.y1 + GAP }, { x: middle, y: b.y0 - GAP - h }]),
          { x: EDGE, y: EDGE }, { x: right, y: EDGE }, { x: EDGE, y: foot }, { x: right, y: foot }]
          .filter(spot => whole(spot) && !own.some(p => meet(at(spot), p))).map((spot): Placed => ({ at: spot, side: null }));
        return edges.find(p => costOf(p.at) < WAITING) ?? edges.find(p => !blocked(p.at)) ?? cheapest([...sides, ...edges])?.p ?? null;
      },
      take(p: Placed | null) { if (p) taken.push(at(p.at)); return p; }
    };
  });
  // Those that keep their side first: a new one moves none of them.
  const kept = one.map(b => b.take(b.keep()));
  return one.map((b, i) => kept[i] ?? b.take(b.choose()));
}
