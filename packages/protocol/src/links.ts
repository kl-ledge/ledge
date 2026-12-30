import { z } from 'zod';
import { projectNameKey } from './projects.js';
import type { Session } from './session.js';

/** The most links one message carries. */
export const LINKS_MAX = 5000;

/** Two sessions that wrote to each other: `a < b` (string order), `n` messages today, both ways, `at` the last one. */
export const SessionLinkSchema = z.object({ a: z.string().min(1), b: z.string().min(1), n: z.number().int().positive(), at: z.string().datetime() })
  .refine(link => link.a < link.b, 'a link names its two sessions in string order');
export type SessionLink = z.infer<typeof SessionLinkSchema>;

/** The day's links, as the daemon publishes them; `day` is its local date. */
export const LinksMessageSchema = z.object({ type: z.literal('links'), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), links: z.array(SessionLinkSchema).max(LINKS_MAX) });

type Heir = Pick<Session, 'id' | 'name' | 'state' | 'startedAt' | 'machineId' | 'archivedAt' | 'exitedAt' | 'handover' | 'relieves'>;

/** The index of the first of these sorted times later than `time`; their count when none is. */
function firstAfter(times: readonly number[], time: number): number {
  let low = 0, high = times.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (times[middle]! > time) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * Session id → the id now holding its seat; only relieved sessions are keys. A relief Ledge launched is followed although
 * the name changes; else an ended session is replaced by the first one of the same name, project and machine launched
 * after it closed. Both the daemon and Desktop call this, so that they give the same seats.
 */
export function heirsOf(sessions: readonly Heir[], projectOf: (id: string) => string | null): Map<string, string> {
  // Everything below walks the sessions in id order, so that a tie never depends on the order they came in.
  const byId = [...sessions].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const known = new Map(byId.map(s => [s.id, s]));
  const ended = (s: Heir) => s.state === 'exited' || s.archivedAt !== undefined;
  // The daemon marks a handover `done` after closing the old session, even when that failed: a live one was resumed, or never
  // closed. Either way it keeps its own seat.
  const resumed = (s: Heir) => !ended(s) && s.handover?.state === 'done';
  const next = new Map<string, string>();
  for (const s of byId) {
    const to = s.handover?.to;
    if (to !== undefined && known.has(to) && !resumed(s)) next.set(s.id, to);
  }
  for (const s of byId) {
    const relieved = known.get(s.relieves?.id ?? '');
    if (relieved && !resumed(relieved) && !next.has(relieved.id)) next.set(relieved.id, s.id);
  }
  // The sessions of one name, project and machine, by start: `starts` holds the same times, for the search below.
  interface Seat { sessions: Heir[]; starts: number[] }
  const seats = new Map<string, Seat>();
  const seatOf = new Map<string, Seat>();
  const byStart = byId.map(s => ({ s, start: Date.parse(s.startedAt) })).sort((x, y) => x.start - y.start);
  for (const { s, start } of byStart) {
    const key = JSON.stringify([projectNameKey(s.name), projectOf(s.id), s.machineId ?? null]);
    let seat = seats.get(key);
    if (!seat) seats.set(key, seat = { sessions: [], starts: [] });
    seat.sessions.push(s);
    seat.starts.push(start);
    seatOf.set(s.id, seat);
  }
  for (const s of sessions) {
    if (next.has(s.id) || !ended(s)) continue;
    const closed = Date.parse(s.exitedAt ?? s.archivedAt ?? s.startedAt);
    const seat = seatOf.get(s.id)!;
    let at = firstAfter(seat.starts, closed);
    // Its own start may read later than its end, when the clock was set back.
    if (seat.sessions[at]?.id === s.id) at++;
    const successor = seat.sessions[at];
    if (successor) next.set(s.id, successor.id);
  }

  // Each session's last heir, null when its chain comes back on itself: a cycle has none. Kept for every session walked through,
  // so that a long chain is followed once.
  const last = new Map<string, string | null>();
  const heirs = new Map<string, string>();
  for (const id of next.keys()) {
    const walked = new Set<string>();
    let at = id;
    while (!last.has(at) && !walked.has(at)) {
      walked.add(at);
      const to = next.get(at);
      if (to === undefined) last.set(at, at);
      else at = to;
    }
    const heir = last.get(at) ?? null;
    for (const w of walked) last.set(w, heir);
    if (heir !== null) heirs.set(id, heir);
  }
  return heirs;
}

/** Links under the ids that remain: added up, self links dropped, `a < b` kept. */
export function mergeLinks(links: readonly SessionLink[], heirs: ReadonlyMap<string, string>): SessionLink[] {
  const merged = new Map<string, SessionLink>();
  for (const link of links) {
    const x = heirs.get(link.a) ?? link.a;
    const y = heirs.get(link.b) ?? link.b;
    if (x === y) continue;
    const [a, b] = x < y ? [x, y] : [y, x];
    const key = JSON.stringify([a, b]);
    const before = merged.get(key);
    merged.set(key, { a, b, n: (before?.n ?? 0) + link.n, at: before && Date.parse(before.at) > Date.parse(link.at) ? before.at : link.at });
  }
  return [...merged.values()];
}
