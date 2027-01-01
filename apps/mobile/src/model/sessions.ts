import { copy } from '../copy';
import { liveHelpers, sortSessions, type PhoneProject, type PhoneSession, type PhoneSessionOrder } from '@ledge/protocol';
import type { DotState } from '../ui/kit/marks';
import { askedInWords } from '../agents/standing';
import { requestsOf } from './requests';

/*
 * The PC's sessions in groups, by project then by rig. The home's rows are in src/agents, the Atelier's map in src/atelier.
 */

/** A request of this session waits on the person, or its last reply ends with a question to them. */
export const waitsOnYou = (s: PhoneSession): boolean =>
  s.pending !== undefined || s.state === 'waiting_permission' || s.state === 'waiting_input' || askedInWords(s) !== undefined;

/** Inside a group: those waiting on you first, then at work, then free, then ended (§1). */
function rank(s: PhoneSession): number {
  if (waitsOnYou(s)) return 0;
  if (s.state === 'working') return 1;
  if (s.state === 'exited') return 3;
  return 2;
}

export interface SessionGroup {
  /** `project:<name>` or `rig:<name>`: two groups never share one. */
  id: string;
  kind: 'project' | 'rig';
  /** The project's name, or the rig's. */
  name: string;
  sessions: PhoneSession[];
  /** Issue #16: a project group's project id (null: « Sans projet »), what `session.order` names; absent for a rig. */
  project?: string | null;
}

/** The project a session is in, as the person named it: `session.project` is only its folder's name, and a worktree has its own.
 *  The folder stands in for it out of any project, and with a PC that does not send its projects. */
export const projectName = (s: PhoneSession, projects: readonly PhoneProject[]): string => projects.find(p => p.id === s.projectId)?.name ?? s.project;

/** Issue #16: the PC keeps an order (`daemon.sessionOrder`): its projects in their order, and each one's sessions as the person put them. */
export interface KeptOrder { projects: readonly PhoneProject[]; order: PhoneSessionOrder }

/**
 * The sessions by project, then OpenRig's seats by rig, as Desktop's side bar groups them. The groups keep the
 * order the PC lists their first session in; inside a group, `rank` then the PC's order. `known`: the PC's projects, which
 * gather their worktrees; what is in none of them is under « Sans projet ».
 */
export function sessionGroups(sessions: readonly PhoneSession[], kept?: KeptOrder | null, known: readonly PhoneProject[] = kept?.projects ?? []): SessionGroup[] {
  // Issue #16 (card 7, design-ux d49d1c6e): with a kept order, a project group is in the person's order, not by state; the
  // projects in theirs; rigs as before.
  if (kept) sessions = sortSessions(sessions, { projectIds: kept.projects.map(p => p.id), order: kept.order, projectOf: s => s.projectId ?? null, keyOf: s => s.id });
  const projects = new Map<string, SessionGroup>();
  const rigs = new Map<string, SessionGroup>();
  for (const s of sessions) {
    const inNone = !s.projectId && known.length > 0;
    const [map, kind, name] = s.rig ? [rigs, 'rig' as const, s.rig.name] : [projects, 'project' as const, inNone ? copy.pairs.unassigned : projectName(s, known)];
    const key = s.rig ? name : inNone ? '' : s.projectId ?? name;
    let g = map.get(key);
    if (!g) map.set(key, g = { id: `${kind}:${name}`, kind, name, sessions: [], ...(kind === 'project' ? { project: s.projectId ?? null } : {}) });
    g.sessions.push(s);
  }
  const sorted = (g: SessionGroup): SessionGroup => ({ ...g, sessions: g.sessions.map((s, i) => [s, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([s]) => s) });
  return [...[...projects.values()].map(g => (kept ? g : sorted(g))), ...[...rigs.values()].map(sorted)];
}

/** A row's dot: red a permission, amber a question, blue at work, green free, grey ended. */
export function dotOf(s: PhoneSession): DotState {
  const pending = requestsOf([s])[0];
  if (pending) return pending.kind === 'question' ? 'ask' : 'perm';
  if (s.state === 'waiting_permission') return 'perm';
  if (s.state === 'waiting_input' || askedInWords(s) !== undefined) return 'ask';
  if (s.state === 'working') return 'work';
  if (s.state === 'exited') return 'done';
  return 'idle';
}

/** Its sub-agents still at work: the « +2 » next to its name (Q21); the finished ones are not counted (#47, `liveHelpers`). */
export const activeHelpers = (s: PhoneSession): number => liveHelpers(s).length;
