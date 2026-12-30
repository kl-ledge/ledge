import { doingOf, heirsOf, liveHelpers, taskClosed, type Helper, type Project, type Projects, type Session, type Task } from '@ledge/protocol';
import { botState } from '@ledge/ui/bots/poseFor';
import { taskOf } from '../../nav/agents';
import { sceneOf, sheetState, type AtelierScene, type RigRoomInfo } from '../layout';

/** What the constellation shows, from the Atelier's scene: pure, its places are `place.ts`'s. */

export type BoardState = 'work' | 'approval' | 'question' | 'free' | 'starting' | 'error' | 'offline';
export interface BoardAgent {
  session: Session;
  /** First session of the relay chain: keeps the place. */
  seat: string;
  /** Its zone's key. */
  zone: string;
  state: BoardState;
  topic: string | null;
  /** What it is running now, one line. */
  doing: string | null;
  helpers: readonly Helper[];
}
/** `key`: a project's id, `rig:<name>` or `NO_PROJECT`; `project` is null for « Sans projet » only (a rig's carries its name and colour). */
export interface BoardZone { key: string; project: Project | null; rig?: RigRoomInfo; agents: BoardAgent[] }

/** « Sans projet »'s key, the word the project filter uses for it. */
export const NO_PROJECT = 'none';

function stateOf(s: Session): BoardState {
  // Even while its helpers still work: what it asked waits on the user.
  if (!s.offline && s.state === 'idle' && s.asks) return 'question';
  const state = sheetState(botState(s), s.offline);
  return state === 'working' ? 'work' : state === 'done' ? 'free' : state;
}

/** What the user is waited for, whatever the agent does meanwhile: one back at work keeps the question it asked. */
export function badgeOf(agent: Pick<BoardAgent, 'state' | 'session'>): 'approval' | 'question' | null {
  if (agent.state === 'approval' || agent.state === 'question') return agent.state;
  return agent.state === 'work' && agent.session.asks ? 'question' : null;
}

/** The open task a session holds: a taken one first, then the latest (as its page's header picks it). */
const heldTask = (id: string, tasks: readonly Task[]): Task | undefined => tasks.filter(t => t.owner === id && !taskClosed(t))
  .sort((a, b) => Number(b.state === 'taken') - Number(a.state === 'taken') || b.updatedAt.localeCompare(a.updatedAt))[0];

const startOf = (s: Session): number => Date.parse(s.startedAt) || 0;
const byStart = (a: Session, b: Session): number => startOf(a) - startOf(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The sessions' seats: session id → the first session of its relay chain, and → the session now holding it. */
function seatsOf(sessions: readonly Session[], projectIdOf: (s: Session) => string | null) {
  const known = new Map(sessions.map(s => [s.id, s]));
  const heirs = heirsOf(sessions, id => { const s = known.get(id); return s ? projectIdOf(s) : null; });
  const first = new Map<string, Session>();
  for (const [id, heir] of heirs) {
    const s = known.get(id)!, before = first.get(heir);
    if (!before || byStart(s, before) < 0) first.set(heir, s);
  }
  const heirOf = (id: string) => heirs.get(id) ?? id;
  return { heirOf, seatOf: (id: string) => first.get(heirOf(id))?.id ?? id };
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
 * its project; without it that session goes to « Sans projet ».
 */
export function boardOf(scene: AtelierScene, o: {
  sessions: readonly Session[]; tasks: readonly Task[]; projectIdOf(s: Session): string | null; helpers: boolean;
  held?: Session | null; projects?: Projects | null;
}): BoardZone[] {
  const rooms = roomsOf(scene);
  const { held } = o;
  if (held && !rooms.some(r => r.sessions.some(s => s.id === held.id))) {
    const own = scene.rooms.filter(r => !r.rig).map(r => r.project);
    const [room] = roomsOf(sceneOf([held], o.projects ?? { projects: own, rules: [] }, o.projectIdOf, 'all'));
    const there = rooms.find(r => r.key === room!.key);
    if (there) there.sessions = [...there.sessions, held];
    else rooms.push(room!);
  }

  const { heirOf, seatOf } = seatsOf(held && !o.sessions.some(s => s.id === held.id) ? [...o.sessions, held] : o.sessions, o.projectIdOf);
  // One circle per seat: a relieved session still shown gives way to the one that took its seat, else to the latest of its chain.
  const holder = new Map<string, Session>();
  for (const s of rooms.flatMap(r => r.sessions)) {
    const seat = seatOf(s.id), other = holder.get(seat);
    if (!other || heirOf(s.id) === s.id || (heirOf(other.id) !== other.id && byStart(s, other) > 0)) holder.set(seat, s);
  }

  const agentOf = (session: Session, zone: string): BoardAgent => {
    const doing = doingOf(session);
    return {
      session, seat: seatOf(session.id), zone, state: stateOf(session),
      topic: (heldTask(session.id, o.tasks)?.title ?? taskOf(session)) || null,
      doing: doing ? doing.label || doing.tool : null,
      helpers: o.helpers ? liveHelpers(session) : []
    };
  };
  return rooms
    .map(({ sessions, ...zone }) => ({ ...zone, agents: sessions.filter(s => holder.get(seatOf(s.id)) === s).map(s => agentOf(s, zone.key)) }))
    .filter(z => z.agents.length > 0)
    .sort((a, b) => Number(a.key === NO_PROJECT) - Number(b.key === NO_PROJECT) || b.agents.length - a.agents.length);
}
