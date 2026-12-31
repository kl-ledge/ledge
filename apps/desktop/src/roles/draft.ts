import { useSyncExternalStore } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import type { NavAction } from '../nav/state';
import { sameTarget, sourceOf, writtenTo, type RoleDraft } from './model';
import { askRole, type RoleAnswered } from './useRoles';

/* The one role page with unsaved changes (Settings › Rôles). It is kept here and not in the page, which goes away with its tab: what is
   about to leave it (the nav, Escape, a closed tab, a link) asks first, and a tab shown again finds the text as it was left. */
let draft: RoleDraft | null = null;
const subs = new Set<() => void>();

/** Why the draft cannot be saved, as its page says it: asked again when something leaves the page. */
let blocked: string | null = null;
export const setBlocked = (why: string | null): void => { blocked = why; };
export const draftBlocked = (): string | null => (draft ? blocked : null);

export const currentDraft = (): RoleDraft | null => draft;
export function setDraft(d: RoleDraft | null): void { draft = d; for (const s of [...subs]) s(); }
export const dropDraft = (): void => setDraft(null);
export const useDraft = (): RoleDraft | null => useSyncExternalStore(s => { subs.add(s); return () => { subs.delete(s); }; }, currentDraft, currentDraft);

/** Writes the draft; it goes once written, and stays when it was refused. */
export async function saveDraft(client: DaemonClient): Promise<RoleAnswered> {
  const d = draft, target = d && writtenTo(d);
  if (!d || !target) return null;
  const r = await askRole(client, rid => ({ type: 'role.save', rid, target, source: sourceOf(d), base: d.base }));
  if (r && r.reason === undefined && draft === d) dropDraft();
  return r;
}

/** Whether an action takes the Settings page off the role being written. Without a section it comes back to where it was. */
export const leavesDraft = (a: NavAction): boolean => draft !== null && a.type === 'settings' && a.section !== undefined
  && !(a.section === 'roles' && (draft.target === null ? a.role === 'new' : a.role !== 'new' && sameTarget(a.role, draft.target)));
