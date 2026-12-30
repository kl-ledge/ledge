import type { Session } from '@ledge/protocol';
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

/** A session started, or a message sent, this long ago is still news; older, it was only learnt late. */
const FRESH_MS = 60_000;

/** A shot, and what tells news from a filter, a file moved or a machine that comes back. */
export interface Sight {
  shot: BoardShot;
  /** The filter and the grouping. */
  view: string;
  /** The sessions no filter hides: those the board could draw. */
  known: ReadonlySet<string>;
  /** The machines with a session that is online. */
  online: ReadonlySet<string>;
  /** The sessions whose machine is out of reach. */
  offline: ReadonlySet<string>;
  /** The day's links came. */
  linked: boolean;
}

const machineOf = (s: Session): string => s.machineId ?? '';
export const sightOf = (o: { shot: BoardShot; view: string; order: readonly Session[]; linked: boolean }): Sight => ({
  shot: o.shot, view: o.view, linked: o.linked,
  known: new Set(o.order.map(s => s.id)),
  online: new Set(o.order.flatMap(s => (s.offline ? [] : [machineOf(s)]))),
  offline: new Set(o.order.flatMap(s => (s.offline ? [s.id] : [])))
});

/** The changes that happened just now. The board opening, a filter, a session filed elsewhere and a machine's return change what is drawn too: nothing plays then. */
export function newsOf(before: Sight | null, after: Sight, { sessions, lines, now }: { sessions: readonly Session[]; lines: readonly BoardLink[]; now: number }): Change[] {
  if (!before || before.view !== after.view) return [];
  const fresh = (at: number) => Math.abs(now - at) < FRESH_MS;
  const byId = new Map(sessions.map(s => [s.id, s]));
  const byKey = new Map(lines.map(l => [l.key, l]));
  const changes = changesOf(before.shot, after.shot);
  const arriving = changes.flatMap(c => (c.kind === 'arrive' ? byId.get(after.shot.seats.get(c.seat)!) ?? [] : []));
  // A machine nobody saw online brings its whole list; the first agent launched there comes alone, and has just started.
  const returned = new Set(arriving.filter(s => !before.online.has(machineOf(s)) && !fresh(Date.parse(s.startedAt))).map(machineOf));
  const news = new Set(arriving.filter(s => !before.known.has(s.id) && !returned.has(machineOf(s))).map(s => s.id));
  return changes.filter(c => {
    if (c.kind === 'arrive') return news.has(after.shot.seats.get(c.seat)!);
    if (c.kind === 'connect') {
      const line = byKey.get(c.key);
      // Several messages at once are a day learnt late, not a first one.
      return before.linked === after.linked && line !== undefined && line.count <= 1 && fresh(line.count > 0 ? line.at : Date.parse(line.task?.updatedAt ?? ''));
    }
    const was = before.shot.seats.get(c.seat)!;
    return !before.offline.has(was) && (c.kind === 'relay' || !after.known.has(was));
  });
}
