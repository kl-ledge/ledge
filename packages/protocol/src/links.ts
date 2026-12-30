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
  // The daemon marks a handover `done` only once the old session is closed: a live one was resumed, and has its seat back.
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
  const seat = (s: Heir) => JSON.stringify([projectNameKey(s.name), projectOf(s.id), s.machineId ?? null]);
  const seats = new Map<string, Heir[]>();
  const byStart = [...byId].sort((x, y) => Date.parse(x.startedAt) - Date.parse(y.startedAt));
  for (const s of byStart) {
    const key = seat(s);
    const same = seats.get(key);
    if (same) same.push(s);
    else seats.set(key, [s]);
  }
  for (const s of sessions) {
    if (next.has(s.id) || !ended(s)) continue;
    const closed = Date.parse(s.exitedAt ?? s.archivedAt ?? s.startedAt);
    const successor = seats.get(seat(s))?.find(o => o.id !== s.id && Date.parse(o.startedAt) > closed);
    if (successor) next.set(s.id, successor.id);
  }

  const heirs = new Map<string, string>();
  for (const id of next.keys()) {
    const seen = new Set([id]);
    let last = id;
    let to = next.get(last);
    while (to !== undefined && !seen.has(to)) {
      seen.add(to);
      last = to;
      to = next.get(last);
    }
    // `to` is left only when the chain came back on itself: a cycle has no last heir.
    if (to === undefined) heirs.set(id, last);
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
