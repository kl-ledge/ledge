import { asksUser, NO_ASKERS, type Askers } from '../../tasks/requests';
import { isArchived, type Helper, type Projects, type Session } from '@ledge/protocol';
import { fold, taskOf } from '../../nav/agents';

const UNASSIGNED = 'Sans projet';

/** A session's branch, `main` as any other, or null when it is unknown. */
export function branchOf(s: Pick<Session, 'branch'>): string | null {
  return s.branch?.trim() || null;
}

export interface ProjectGroup {
  id: string | null;
  name: string;
  repo?: string;
  /** The project's sessions in their order (issue #16: the person's). */
  sessions: Session[];
}

/** What a project lists: a session, or the block of a branch that several of its sessions share, under one heading. */
export type TreeItem = { branch: null; sessions: [Session] } | { branch: string; sessions: Session[] };

/** The items of a project whose tree shows `sessions`, in their order: grouped, a branch two of them share is one block, placed at the
 *  first of them (docs/superpowers/specs/2026-12-31-sidebar-projects-design.md, point 5). */
export function treeItems(sessions: readonly Session[], grouped: boolean): TreeItem[] {
  const byBranch = new Map<string, Session[]>();
  if (grouped) for (const s of sessions) {
    const b = branchOf(s);
    if (b) byBranch.set(b, [...(byBranch.get(b) ?? []), s]);
  }
  const items: TreeItem[] = [];
  for (const s of sessions) {
    const branch = branchOf(s);
    const shared = branch ? byBranch.get(branch) : undefined;
    if (!branch || !shared || shared.length < 2) items.push({ branch: null, sessions: [s] });
    else if (shared[0] === s) items.push({ branch, sessions: shared });
  }
  return items;
}

function projectGroup(id: string | null, name: string, sessions: readonly Session[]): ProjectGroup {
  const repo = sessions.find(s => s.repo)?.repo;
  return { id, name, ...(repo !== undefined ? { repo } : {}), sessions: [...sessions] };
}

/** A live agent (docs/mockups/ledge-projects-eye.html): neither ended nor archived — working, waiting, in error, at rest or offline. */
export const isLive = (s: Session): boolean => s.state !== 'exited' && !isArchived(s);

/** The projects the tree shows by the eye (docs/mockups/ledge-projects-eye.html). Pressed: those with a live agent, and how many of
 *  the others it hides. Released: every project of the registry, those without a session included; « Sans projet » only with
 *  sessions. A project still shows while a session is dragged (to be dropped on it) and while it is the filter. */
export function eyeGroups(groups: readonly ProjectGroup[], hideDone: boolean, keep: { dragging: boolean; filter?: string | null | undefined }): { shown: ProjectGroup[]; hidden: number } {
  const kept = (g: ProjectGroup) => (g.id !== null && keep.dragging) || (g.id !== null && keep.filter === g.id);
  // « Sans projet » is no project of the registry: without a session it is nowhere, neither shown nor counted.
  const real = groups.filter(g => g.id !== null || g.sessions.length > 0);
  const shown = real.filter(g => kept(g) || !hideDone || g.sessions.some(isLive));
  return { shown, hidden: hideDone ? real.length - shown.length : 0 };
}

export function treeModel(
  sessions: readonly Session[],
  projects: Projects | null,
  projectIdOf: (s: Session) => string | null
): ProjectGroup[] {
  if (!projects) return [projectGroup(null, UNASSIGNED, sessions)];
  const groups = projects.projects.map(p => projectGroup(p.id, p.name, sessions.filter(s => projectIdOf(s) === p.id)));
  const loose = sessions.filter(s => projectIdOf(s) === null);
  if (loose.length) groups.push(projectGroup(null, UNASSIGNED, loose));
  return groups;
}

export type AttnKind = 'approval' | 'question' | 'error';

export interface AttnItem {
  session: Session;
  helper?: Helper;
  kind: AttnKind;
  since: string;
}

const attnKind = (state: Session['state']): AttnKind | null => {
  switch (state) {
    case 'waiting_permission': return 'approval';
    case 'waiting_input': return 'question';
    case 'error': return 'error';
    default: return null;
  }
};

/** Yes / No on a one-line card: a permission or a diff. A plan is read on its page.
 *  Offline and read-only (`hook_only`) are refused by `decisions.decide`. */
export function quickDecide(s: Pick<Session, 'offline' | 'source' | 'pending'>): boolean {
  if (s.offline || s.source === 'hook_only' || !s.pending) return false;
  const k = s.pending.kind;
  return k === 'permission' || k === 'diff';
}

export function attentionOf(
  sessions: readonly Session[],
  waits: ReadonlyMap<string, { since: string }>,
  askers: Askers = NO_ASKERS
): AttnItem[] {
  const items: AttnItem[] = [];
  for (const session of sessions) {
    if (session.offline) continue;
    const kind = attnKind(session.state) ?? (asksUser(session, askers) ? 'question' : null);
    if (!kind) continue;
    const helperId = session.pending?.helperId;
    const helper = helperId ? session.helpers?.find(h => h.id === helperId) : undefined;
    items.push({
      session,
      ...(helper !== undefined ? { helper } : {}),
      kind,
      since: waits.get(session.id)?.since ?? askers.get(session.id) ?? session.lastActivityAt
    });
  }
  return items.sort((a, b) => (a.since < b.since ? -1 : a.since > b.since ? 1 : 0));
}

export function filterArchived(
  archived: readonly Session[],
  q: string,
  projectName: (s: Session) => string
): Session[] {
  const query = fold(q.trim());
  if (!query) return [...archived];
  return archived.filter(s =>
    fold([s.name, taskOf(s), projectName(s)].join('\n')).includes(query)
  );
}
