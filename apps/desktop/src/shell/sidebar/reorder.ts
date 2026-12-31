import { NO_PROJECT, placeSessions, sessionOrderKey, type Projects, type Session } from '@ledge/protocol';
import { treeItems, type ProjectGroup } from './model';

/**
 * Issue #16 (docs/mockups/ledge-reorder.html): putting projects and sessions in the order the person chooses. A session moves
 * within its group only: its project, or its branch when the tree gives that branch a heading (2A). The daemon keeps the order
 * (`sessions.order`, `projects.set` for the projects); nothing moves on screen before its `projects` broadcast.
 */
export type How = 'up' | 'down' | 'top';

/** Where a session can move: its project (null: « Sans projet »), what the announcement names, and the units it moves among, in the
 *  order shown. A unit is a session, or the whole block of a shared branch, which a session outside it steps over. */
export interface SessionGroup { project: string | null; label: string; units: readonly (readonly Session[])[] }

/** The group of session `id` as the tree shows it: the sessions `shown` refuses are left out, but not `id` itself. */
export function sessionGroup(groups: readonly ProjectGroup[], byBranch: boolean, id: string, unassigned: string, shown: (s: Session, project: string | null) => boolean = () => true): SessionGroup | null {
  const g = groups.find(x => x.sessions.some(s => s.id === id));
  if (!g) return null;
  const items = treeItems(g.sessions.filter(s => s.id === id || shown(s, g.id)), byBranch && g.id !== null);
  const own = items.find(i => i.sessions.some(s => s.id === id))!;
  if (own.branch !== null) return { project: g.id, label: own.branch, units: own.sessions.map(s => [s]) };
  return { project: g.id, label: g.id === null ? unassigned : g.name, units: items.map(i => i.sessions) };
}

/** Where the unit that holds session `id` is in its group, or -1. */
export const unitOf = (g: SessionGroup, id: string): number => g.units.findIndex(u => u.some(s => s.id === id));

/** The index `how` takes an item at `i` to among `n`, or null when it would not move. */
export function target(i: number, n: number, how: How): number | null {
  const to = how === 'up' ? i - 1 : how === 'down' ? i + 1 : 0;
  return to < 0 || to >= n || to === i ? null : to;
}

/** `list` with the item at `from` put at `to` (the index it ends at). */
export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x!);
  return next;
}

/** Where a drop lands: before or after row `over` of the same list, as the index the dragged item ends at. */
export function dropIndex(from: number, over: number, after: boolean): number {
  const at = over + (after ? 1 : 0);
  return at > from ? at - 1 : at;
}

/**
 * What `sessions.order` sends for a group put in a new order: the project's whole list (`all`, every session of the project in
 * its shown order, the ones the tree does not show included), the group's sessions in their new order, the others in place.
 */
export function orderIds(all: readonly Session[], moved: readonly Session[]): string[] {
  return placeSessions(all.map(sessionOrderKey), moved.map(sessionOrderKey));
}

export const projectKeyOf = (project: string | null): string => project ?? NO_PROJECT;

/** The projects' list with project `id` at index `to`. */
export function movedProjects(projects: Projects, id: string, to: number): Projects {
  const from = projects.projects.findIndex(p => p.id === id);
  return from < 0 ? projects : { ...projects, projects: moveTo(projects.projects, from, to) };
}

/** French ordinals as design-ux spelled them (2026-11-26): « 1re » (une session), « 1er » (un projet), then « 2e », « 3e »… */
export const ordinalFr = (i: number, feminine: boolean): string => (i === 1 ? (feminine ? '1re' : '1er') : `${i}e`);
