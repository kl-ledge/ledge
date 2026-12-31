import { doingOf, heirsOf, liveHelpers, taskClosed, type BackgroundCommand, type Helper, type Project, type Projects, type Session, type Task } from '@ledge/protocol';
import { botState } from '@ledge/ui/bots/poseFor';
import { taskOf } from '../../nav/agents';
import { restingWithWork } from '../../session/background';
import { sceneOf, sheetState, type AtelierScene, type RigRoomInfo } from '../layout';

/** What the constellation shows, from the Atelier's scene: pure, its places are `place.ts`'s. */

export type BoardState = 'work' | 'approval' | 'question' | 'free' | 'starting' | 'error' | 'offline';
export interface BoardAgent {
  session: Session;
  /** First session of the relay chain: keeps the place. */
  seat: string;
  /** The ids of its relay chain, its own among them. */
  chain: readonly string[];
  /** Its zone's key. */
  zone: string;
  state: BoardState;
  topic: string | null;
  /** What it is running now, one line. */
  doing: string | null;
  /** Its turn is over and these still run, oldest first: it counts at work. */
  scripts: readonly BackgroundCommand[];
  helpers: readonly Helper[];
}
/** `key`: a project's id, `rig:<name>` or `NO_PROJECT`; `project` is null for « Sans projet » only (a rig's carries its name and colour). */
export interface BoardZone { key: string; project: Project | null; rig?: RigRoomInfo; agents: BoardAgent[] }

/** « Sans projet »'s key, the word the project filter uses for it. */
export const NO_PROJECT = 'none';

const NO_SCRIPTS: readonly BackgroundCommand[] = [];
/** The commands still running once an agent's turn is over, unless what it asked comes first. Only what its tool reports (Claude Code). */
export const scriptsOf = (s: Session): readonly BackgroundCommand[] => (s.asks ? NO_SCRIPTS : restingWithWork(s)?.commands ?? NO_SCRIPTS);

export function stateOf(s: Session): BoardState {
  // Even while its helpers still work: what it asked waits on the user.
  if (!s.offline && s.state === 'idle' && s.asks) return 'question';
  if (scriptsOf(s).length > 0) return 'work';
  const state = sheetState(botState(s), s.offline);
  return state === 'working' ? 'work' : state === 'done' ? 'free' : state;
}

/** Whole minutes since a date, at the board's clock. */
export const minutesSince = (at: string, now: number): number => Math.max(0, Math.floor((now - (Date.parse(at) || now)) / 60_000));

/** What the user is waited for, whatever the agent does meanwhile: one back at work keeps the question it asked. */
export function badgeOf(agent: Pick<BoardAgent, 'state' | 'session'>): 'approval' | 'question' | null {
  if (agent.state === 'approval' || agent.state === 'question') return agent.state;
  return agent.state === 'work' && agent.session.asks ? 'question' : null;
}

/** The bar's counters: at work, waiting for the user, free. */
export const COUNTS = ['work', 'wait', 'free'] as const;
export type Count = typeof COUNTS[number];
/** Whether a counter counts this agent. One back at work with its question unanswered is in two; an error, a start or a lost machine in none. */
export const countedIn = (agent: Pick<BoardAgent, 'state' | 'session'>, count: Count): boolean => (count === 'wait' ? badgeOf(agent) !== null : agent.state === count);
/** The agents shown, by counter; their helpers are not counted. */
export function tallyOf(zones: readonly Pick<BoardZone, 'agents'>[]): Record<Count, number> {
  const agents = zones.flatMap(z => z.agents), of = (count: Count) => agents.filter(a => countedIn(a, count)).length;
  return { work: of('work'), wait: of('wait'), free: of('free') };
}

/** The open task a session holds: a taken one first, then the latest (as its page's header picks it). */
const heldTask = (id: string, tasks: readonly Task[]): Task | undefined => tasks.filter(t => t.owner === id && !taskClosed(t))
  .sort((a, b) => Number(b.state === 'taken') - Number(a.state === 'taken') || b.updatedAt.localeCompare(a.updatedAt))[0];

const startOf = (s: Session): number => Date.parse(s.startedAt) || 0;
const byStart = (a: Session, b: Session): number => startOf(a) - startOf(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The board's seats, session id → seat, for the next `boardOf`. The sessions shown are enough: a relay's chain holds the one before.
 * With `previous`, the map given to that `boardOf`, the sessions a filter hides keep theirs; a seat another session now holds is
 * dropped, so the map never gives one twice. A deleted session's entry stays, and `boardOf` ignores it.
 */
export function seatsOf(zones: readonly BoardZone[], previous?: ReadonlyMap<string, string>): Map<string, string> {
  const now = new Map(zones.flatMap(z => z.agents.map(a => [a.session.id, a.seat] as const)));
  const held = new Set(now.values());
  return new Map([...[...(previous ?? [])].filter(([, seat]) => !held.has(seat)), ...now]);
}

/** Any session id of a relay chain on the board → the session drawn for it; an id that is not a key has no circle. */
export const drawnOf = (zones: readonly BoardZone[]): Map<string, string> =>
  new Map(zones.flatMap(z => z.agents.flatMap(a => a.chain.map(id => [id, a.session.id] as const))));

/** The sessions that follow one another in a seat, oldest first and the last heir at the end; `shown`: the one the board draws. */
interface Chain { members: Session[]; shown: Session }

/** The relay chains with a session on the board: one circle each, the last one's that has not ended, else the last one's. */
function chainsOf(onBoard: readonly Session[], sessions: readonly Session[], projectIdOf: (s: Session) => string | null): Chain[] {
  const known = new Map([...onBoard, ...sessions].map(s => [s.id, s]));
  const heirs = heirsOf([...known.values()], id => projectIdOf(known.get(id)!));
  const heirOf = (s: Session) => heirs.get(s.id) ?? s.id;
  const inOrder = (all: readonly Session[], heir: string) => [...all].sort((a, b) => Number(a.id === heir) - Number(b.id === heir) || byStart(a, b));
  const byHeir = (all: Iterable<Session>) => {
    const groups = new Map<string, Session[]>();
    for (const s of all) {
      const group = groups.get(heirOf(s));
      if (group) group.push(s);
      else groups.set(heirOf(s), [s]);
    }
    return groups;
  };
  const members = byHeir(known.values());
  return [...byHeir(onBoard)].map(([heir, group]) => {
    const shown = inOrder(group, heir);
    return { members: inOrder(members.get(heir)!, heir), shown: shown.filter(s => s.state !== 'exited').at(-1) ?? shown.at(-1)! };
  });
}

/**
 * Shown session id → its seat, never the same for two chains. A chain keeps the seat one of its sessions had on the previous board,
 * the oldest one's first; else it takes its first session's id. When two want one seat, the chain whose shown session had it wins,
 * then one that had it through an earlier session, then the first started. A session of `sessions` the board hides keeps its own.
 */
function seatChains(chains: readonly Chain[], sessions: readonly Session[], before: ReadonlyMap<string, string>): Map<string, string> {
  const claims = chains.map(({ members, shown }) => {
    const had = members.flatMap(s => before.get(s.id) ?? []);
    return { shown, first: members[0]!, wants: [...had, ...members.map(s => s.id)], rank: had.length === 0 ? 2 : had[0] === before.get(shown.id) ? 0 : 1 };
  }).sort((a, b) => a.rank - b.rank || byStart(a.first, b.first));
  const drawn = new Set(chains.flatMap(c => c.members.map(s => s.id)));
  const taken = new Set(sessions.flatMap(s => (drawn.has(s.id) ? [] : before.get(s.id) ?? [])));
  const seats = new Map<string, string>();
  for (const { shown, wants } of claims) {
    let seat = wants.find(id => !taken.has(id));
    // A relieved session that was resumed finds its own id held by its heir: it gets a new one.
    for (let n = 2; seat === undefined; n++) if (!taken.has(`${shown.id}#${n}`)) seat = `${shown.id}#${n}`;
    taken.add(seat);
    seats.set(shown.id, seat);
  }
  return seats;
}

type Room = Pick<BoardZone, 'key' | 'project' | 'rig'> & { sessions: Session[] };
const roomsOf = (scene: AtelierScene): Room[] => [
  ...scene.rooms.map(r => ({ key: r.project.id, project: r.project, ...(r.rig ? { rig: r.rig } : {}), sessions: r.tables.flatMap(t => t.mains) })),
  ...(scene.unassigned.length > 0 ? [{ key: NO_PROJECT, project: null, sessions: scene.unassigned }] : [])
];

/**
 * The board's zones, the most populated first and « Sans projet » last.
 *
 * `sessions`: every session known, the archived ones included, since a relay is followed through those that ended. `held`: the
 * session read in the popup, kept in its zone once the scene dropped it. `projects`: names the zone of a `held` that was alone in
 * its project; without it that session goes to « Sans projet ». `seats`: the previous board's (`seatsOf`), so that a seat outlives
 * the deletion of the session that gave it its id.
 */
export function boardOf(scene: AtelierScene, o: {
  sessions: readonly Session[]; tasks: readonly Task[]; projectIdOf(s: Session): string | null; helpers: boolean;
  held?: Session | null; /** The rigs have zones of their own (default), for `held`'s. */ byRig?: boolean; projects?: Projects | null; seats?: ReadonlyMap<string, string>;
}): BoardZone[] {
  const rooms = roomsOf(scene);
  const { held } = o;
  if (held && !rooms.some(r => r.sessions.some(s => s.id === held.id))) {
    const own = scene.rooms.filter(r => !r.rig).map(r => r.project);
    const [room] = roomsOf(sceneOf([held], o.projects ?? { projects: own, rules: [] }, o.projectIdOf, 'all', o.byRig));
    // A seat has no zone while the rigs have none.
    const there = room && rooms.find(r => r.key === room.key);
    if (there) there.sessions = [...there.sessions, held];
    else if (room) rooms.push(room);
  }

  const chains = chainsOf(rooms.flatMap(r => r.sessions), o.sessions, o.projectIdOf);
  const seats = seatChains(chains, o.sessions, o.seats ?? new Map());
  const chainIds = new Map(chains.map(c => [c.shown.id, c.members.map(s => s.id)]));

  const agentOf = (session: Session, seat: string, zone: string): BoardAgent => {
    const doing = doingOf(session);
    return {
      session, seat, chain: chainIds.get(session.id)!, zone, state: stateOf(session),
      topic: (heldTask(session.id, o.tasks)?.title ?? taskOf(session)) || null,
      doing: doing ? doing.label || doing.tool : null, scripts: scriptsOf(session),
      helpers: o.helpers ? liveHelpers(session) : []
    };
  };
  return rooms
    .map(({ sessions, ...zone }) => ({ ...zone, agents: sessions.flatMap(s => { const seat = seats.get(s.id); return seat === undefined ? [] : [agentOf(s, seat, zone.key)]; }) }))
    .filter(z => z.agents.length > 0)
    .sort((a, b) => Number(a.key === NO_PROJECT) - Number(b.key === NO_PROJECT) || b.agents.length - a.agents.length);
}
