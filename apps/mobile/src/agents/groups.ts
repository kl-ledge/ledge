import { LEDGE_GIVER, PROJECT_COLORS, type PhoneProject, type PhoneSession, type PhoneTask } from '@ledge/protocol';
import { sessionGroups, type KeptOrder } from '../model/sessions';
import { openDecisions } from '../model/tasks';
import { RANK, viewOf, waitsForYou, type AgentView } from './standing';

/*
 * « Agents », the home (rework of 2027-01-01): the PC's agents by project, those who wait on the person first.
 */

type Decisions = ReadonlyMap<string, PhoneTask>;
/**
 * The agents the home shows, counts in its banner and in its tab's badge. OpenRig's seats have their own place under « OpenRig » once
 * the PC sends its missions (`elsewhere`): only one that waits on the person still shows here, so that no request is out of sight.
 */
export const homeSessions = (sessions: readonly PhoneSession[], decisions: Decisions, elsewhere: boolean): PhoneSession[] =>
  sessions.filter(s => !s.rig || !elsewhere || waitsForYou(s, decisions.get(s.id)));

export interface HomeRow { session: PhoneSession; view: AgentView }
export interface HomeGroup {
  /** `project:<name>` or `rig:<name>`. */
  id: string;
  kind: 'project' | 'rig';
  name: string;
  /** The project's id, as `session.order` names it (null: no project); absent for a rig. */
  project?: string | null;
  /** The project's colour, when the PC sends its projects. */
  color?: string;
  rows: HomeRow[];
  /** All its sessions in the order the PC keeps, whatever their state: what a move is written from. */
  kept: string[];
}

/** The decision each session put to Ledge that is still open, the oldest one, by session: a session no longer listed included.
 *  Ledge's own items are the routines', which Routines answers; they come without their mark until the PC knows this phone reads them. */
export function decisionsOf(tasks: Iterable<PhoneTask>): Map<string, PhoneTask> {
  const out = new Map<string, PhoneTask>();
  for (const t of openDecisions(tasks)) if (t.giver && t.giver !== LEDGE_GIVER && !out.has(t.giver)) out.set(t.giver, t);
  return out;
}

/** The home's groups: the projects, then the rigs; in each, by state, then in the person's own order. */
export function homeGroups(sessions: readonly PhoneSession[], { now, projects, kept, decisions = new Map(), seatsElsewhere = false }: {
  now: number; projects: readonly PhoneProject[]; kept: KeptOrder | null; decisions?: Decisions;
  /** The PC sends its missions: OpenRig's seats are under « OpenRig ». */ seatsElsewhere?: boolean;
}): HomeGroup[] {
  const colors = new Map(projects.map(p => [p.id, PROJECT_COLORS[p.color]]));
  return sessionGroups(homeSessions(sessions, decisions, seatsElsewhere), kept, projects).map(g => {
    const color = g.project ? colors.get(g.project) : undefined;
    const rows = g.sessions.map(session => ({ session, view: viewOf(session, now, decisions.get(session.id)) }));
    return {
      id: g.id, kind: g.kind, name: g.name, ...(g.project !== undefined ? { project: g.project } : {}), ...(color ? { color } : {}),
      kept: g.sessions.map(s => s.id),
      rows: rows.map((r, i) => [r, i] as const).sort((a, b) => RANK[a[0].view.standing] - RANK[b[0].view.standing] || a[1] - b[1]).map(([r]) => r)
    };
  });
}

/** The decisions whose session is no longer listed (archived, deleted, or on another machine), the oldest first: nothing else on the home would show them. */
export const orphansOf = (decisions: Decisions, sessions: ReadonlyMap<string, unknown>): PhoneTask[] =>
  [...decisions].filter(([giver]) => !sessions.has(giver)).map(([, t]) => t);

/** How many wait on the person, for the banner and the tab's badge: the agents, and those no longer listed whose decision is still open.
 *  The badge leaves out the sessions whose permission OpenRig's own badge counts (`elsewhere`), unless a decision of theirs waits too. */
export const waitingCount = (sessions: ReadonlyMap<string, PhoneSession>, decisions: ReadonlyMap<string, PhoneTask>, elsewhere?: ReadonlySet<string>): number =>
  [...sessions.values()].filter(s => (!elsewhere?.has(s.id) || decisions.has(s.id)) && waitsForYou(s, decisions.get(s.id))).length + orphansOf(decisions, sessions).length;
