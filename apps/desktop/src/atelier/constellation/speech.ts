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

/** Those that get a bubble: an agent's last word only, the newest SAYS_MAX. */
export function bubblesOf(said: readonly Said[]): (Said & { from: string })[] {
  const last = new Map<string, Said & { from: string }>();
  for (const one of said) {
    if (one.from === undefined) continue;
    last.delete(one.from);
    last.set(one.from, { ...one, from: one.from });
  }
  return [...last.values()].slice(-SAYS_MAX);
}

export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** The box around an agent, its moons and its label. */
export function boxOf(taken: readonly Taken[]): Rect {
  const all = taken.map(it => ('r' in it ? { x0: it.x - it.r, y0: it.y - it.r, x1: it.x + it.r, y1: it.y + it.r } : it));
  return { x0: Math.min(...all.map(b => b.x0)), y0: Math.min(...all.map(b => b.y0)), x1: Math.max(...all.map(b => b.x1)), y1: Math.max(...all.map(b => b.y1)) };
}

/** Between a bubble and its agent or another bubble, and between it and the stage's edge. */
const GAP = 8, EDGE = 6;
/** Pushed further than this over its agent by the bubbles in its way, one goes beside the agent instead. */
const FAR_OVER = 120;

/**
 * Where each bubble's corner goes, in the stage's points: over its agent; else over the bubble in its way, beside the agent, or under
 * it. Whole in the stage and off its own agent whenever there is room; off the other bubbles and `fixed` (Ledge's corner, the zoom
 * bar) if it can. The first ones choose first, so that a new one moves none.
 */
export function placeBubbles(bubbles: readonly { agent: Rect; /** The agent's middle. */ x: number; w: number; h: number }[], stage: { w: number; h: number }, fixed: readonly Rect[] = []): Spot[] {
  const taken = [...fixed];
  const apart = (a: Rect, b: Rect, gap: number) => a.x1 + gap <= b.x0 || b.x1 + gap <= a.x0 || a.y1 + gap <= b.y0 || b.y1 + gap <= a.y0;
  return bubbles.map(({ agent, x, w, h }) => {
    const boxAt = (at: Spot): Rect => ({ x0: at.x, y0: at.y, x1: at.x + w, y1: at.y + h });
    const inX = (at: number) => Math.max(EDGE, Math.min(stage.w - EDGE - w, at)), inY = (at: number) => Math.max(EDGE, Math.min(stage.h - EDGE - h, at));
    const left = inX(x - w / 2), over = agent.y0 - GAP - h, beside = inY((agent.y0 + agent.y1 - h) / 2);
    const higher = taken.map(b => ({ x: left, y: Math.min(b.y0 - GAP - h, over) })).sort((a, b) => b.y - a.y);
    const spots = [
      { x: left, y: over }, ...higher.filter(at => over - at.y <= FAR_OVER),
      { x: agent.x1 + GAP, y: beside }, { x: agent.x0 - GAP - w, y: beside }, { x: left, y: agent.y1 + GAP }, ...higher,
      // Its agent is out of sight: at the edge on that side, or past what stands there.
      { x: left, y: inY(over) }, ...taken.map(b => ({ x: b.x1 + GAP, y: inY(over) })), ...taken.map(b => ({ x: b.x0 - GAP - w, y: inY(over) })), ...taken.map(b => ({ x: left, y: b.y1 + GAP }))
    ].filter(at => at.x === inX(at.x) && at.y === inY(at.y) && apart(boxAt(at), agent, 0));
    const at = spots.find(spot => taken.every(b => apart(boxAt(spot), b, GAP / 2))) ?? spots[0] ?? { x: left, y: inY(over) };
    taken.push(boxAt(at));
    return at;
  });
}
