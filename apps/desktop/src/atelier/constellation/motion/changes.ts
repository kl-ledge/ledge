import type { Session, SessionLink, Task } from '@ledge/protocol';
import type { BoardLink } from '../links';

/** What changed on the board from one draw to the next, and which of it is news worth an animation. Pure. */

export type Change = { kind: 'arrive' | 'leave' | 'relay'; seat: string } | { kind: 'connect'; key: string; from: string; to: string };

/** `seats`: seat → the session drawn there. `links`: the lines' keys (`BoardLink.key`). `talkers`: a line's key → who wrote last on it. */
export interface BoardShot { seats: ReadonlyMap<string, string>; links: ReadonlySet<string>; talkers: ReadonlyMap<string, string> }

/** The two sessions of a line's key. */
export const endsOf = (key: string): [string, string] => key.split('\n') as [string, string];
/** Two seats as one name, whichever comes first. */
export const pairOf = (x: string, y: string): string => (x < y ? `${x}\n${y}` : `${y}\n${x}`);
/** Session drawn → its seat. */
export const seatsBySession = ({ seats }: Pick<BoardShot, 'seats'>): Map<string, string> => new Map([...seats].map(([seat, id]) => [id, seat]));

/** A line's seats: a relay changes the sessions of its key, never these. */
const seatsOfLine = (key: string, seatOf: ReadonlyMap<string, string>): [string, string] | null => {
  const [a, b] = endsOf(key).map(id => seatOf.get(id));
  return a === undefined || b === undefined ? null : [a, b];
};

/** The exits first, then the arrivals, the relays and the first contacts. An arriving agent draws its own lines: they are no contact. */
export function changesOf(before: BoardShot | null, after: BoardShot): Change[] {
  if (!before) return [];
  const had = seatsBySession(before), has = seatsBySession(after);
  const joined = new Set([...before.links].flatMap(key => { const seats = seatsOfLine(key, had); return seats ? [pairOf(...seats)] : []; }));
  return [
    ...[...before.seats.keys()].filter(seat => !after.seats.has(seat)).map((seat): Change => ({ kind: 'leave', seat })),
    ...[...after.seats.keys()].filter(seat => !before.seats.has(seat)).map((seat): Change => ({ kind: 'arrive', seat })),
    ...[...after.seats].filter(([seat, id]) => before.seats.has(seat) && before.seats.get(seat) !== id).map(([seat]): Change => ({ kind: 'relay', seat })),
    ...[...after.links].flatMap((key): Change[] => {
      const seats = seatsOfLine(key, has);
      if (!seats || !seats.every(seat => before.seats.has(seat)) || joined.has(pairOf(...seats))) return [];
      const [a, b] = endsOf(key), from = after.talkers.get(key) === b ? b : a;
      return [{ kind: 'connect', key, from, to: from === a ? b : a }];
    })
  ];
}

/** A task given this long ago is still news; older, it was only learnt late. One dated ahead of the clock counts from its arrival. */
const FRESH_MS = 60_000;

/** A shot, and what tells news from a filter, a file moved or a machine that comes back. */
export interface Sight {
  shot: BoardShot;
  /** The filter and the grouping. */
  view: string;
  /** The sessions no filter hides: those the board could draw. */
  known: ReadonlySet<string>;
  /** Every session drawn or that could be → its machine: one read in the popup stays after it closed. */
  homes: ReadonlyMap<string, string>;
  /** The machines whose sessions are there. */
  online: ReadonlySet<string>;
  /** The sessions whose machine is out of reach. */
  offline: ReadonlySet<string>;
  /** Every session's last message (`saidBy`). */
  said: ReadonlySet<string>;
}

const machineOf = (s: Session): string => s.machineId ?? 'local';
/** A session's last message, as one word. */
export const saidBy = (s: Session): string => `${s.id}\n${s.lastMessage?.id ?? ''}`;
export const sightOf = (o: { shot: BoardShot; view: string; order: readonly Session[]; shown: readonly Session[]; sessions: readonly Session[]; machines: readonly { id: string; ready: boolean }[] }): Sight => ({
  shot: o.shot, view: o.view,
  known: new Set(o.order.map(s => s.id)),
  homes: new Map([...o.order, ...o.shown].map(s => [s.id, machineOf(s)])),
  online: new Set(o.machines.flatMap(m => (m.ready ? [m.id] : []))),
  offline: new Set(o.order.flatMap(s => (s.offline ? [s.id] : []))),
  said: new Set(o.sessions.map(saidBy))
});

/** What the board has already seen today, drawn at rest or not. */
export interface Memory {
  /** The local date it is about. */
  day: string;
  /** The pairs of seats that have talked, a task given today included. */
  met: Set<string>;
  /** The pairs of seats that share a task, whenever it was given: they may still talk for the first time today. */
  sharing: Set<string>;
  /** Session → its latest exchange the board was told of, by its daemon's clock. */
  latest: Map<string, number>;
  /** The machines whose links of the day are known: what they add is new. */
  heard: Set<string>;
}
export const newMemory = (): Memory => ({ day: '', met: new Set(), sharing: new Set(), latest: new Map(), heard: new Set() });

/** A new day forgets the pairs; a machine out of reach will tell its whole day again. Before `newsOf`. */
export function refresh(memory: Memory, { online }: Sight, now: number): void {
  const day = new Date(now).toDateString();
  if (memory.day !== day) { memory.day = day; memory.met.clear(); memory.sharing.clear(); memory.latest.clear(); }
  for (const id of memory.heard) if (!online.has(id)) memory.heard.delete(id);
}

/** When a task last changed hands: when it was given, unless it was passed on since. */
const givenAt = (task: Task | null): string => task?.log.filter(e => e.op === 'give' || e.op === 'pass').at(-1)?.at ?? task?.at ?? '';

/** Keeps what this draw shows. After `newsOf`. */
export function remember(memory: Memory, { shot, homes, online }: Sight, lines: readonly BoardLink[], links: readonly SessionLink[] | null): void {
  const seatOf = seatsBySession(shot);
  for (const line of lines) {
    const seats = seatsOfLine(line.key, seatOf);
    if (!seats) continue;
    if (line.count === 0) memory.sharing.add(pairOf(...seats));
    // Yesterday's lines stay until their daemon counts anew: they say nothing of today. A task given today will be counted by it.
    if (new Date(line.count === 0 ? givenAt(line.task) : line.at).toDateString() === memory.day) memory.met.add(pairOf(...seats));
  }
  if (!links) return;
  // The links come merged: a machine that told none is only recognised when it is alone.
  if (online.size === 1) for (const id of online) memory.heard.add(id);
  for (const { a, b, at } of links) for (const id of [a, b]) memory.latest.set(id, Math.max(memory.latest.get(id) ?? 0, Date.parse(at)));
  for (const id of links.flatMap(l => [l.a, l.b])) { const machine = homes.get(id); if (machine !== undefined && online.has(machine)) memory.heard.add(machine); }
}

/** The changes that happened just now. The board opening, a filter, a session filed elsewhere, a machine's return or loss change what is drawn too: nothing plays then.
 *  `spoken`: a line's key → its latest message (`saidBy`). */
export function newsOf(before: Sight | null, after: Sight, { memory, spoken, lines, now }: { memory: Memory; spoken: ReadonlyMap<string, string>; lines: readonly BoardLink[]; now: number }): Change[] {
  if (!before || before.view !== after.view) return [];
  const byKey = new Map(lines.map(l => [l.key, l])), seatOf = seatsBySession(after.shot);
  const machine = (id: string) => after.homes.get(id) ?? before.homes.get(id) ?? '';
  return changesOf(before.shot, after.shot).filter(c => {
    if (c.kind === 'arrive') {
      const id = after.shot.seats.get(c.seat)!;
      return !before.known.has(id) && before.online.has(machine(id));
    }
    if (c.kind === 'connect') {
      const line = byKey.get(c.key), seats = seatsOfLine(c.key, seatOf), machines = endsOf(c.key).map(machine);
      if (!line || !seats || memory.met.has(pairOf(...seats)) || !machines.every(m => before.online.has(m))) return false;
      if (line.count === 0) return !memory.sharing.has(pairOf(...seats)) && Date.parse(line.task?.updatedAt ?? '') > now - FRESH_MS;
      // Its message was just sent, or a machine whose day was known adds a pair to it.
      const message = spoken.get(c.key);
      if (message !== undefined && !before.said.has(message)) return true;
      // Exchanges as old as what one of them was known for were on another line: a relieved session takes its own back from its heir.
      return machines.every(m => memory.heard.has(m)) && endsOf(c.key).every(id => line.at > (memory.latest.get(id) ?? 0));
    }
    const was = before.shot.seats.get(c.seat)!;
    return !before.offline.has(was) && (c.kind === 'relay' || (!after.known.has(was) && after.online.has(machine(was))));
  });
}
