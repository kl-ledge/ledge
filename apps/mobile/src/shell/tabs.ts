import type { HumanAsk } from '@ledge/protocol';
import { href, openedFrom, type Route } from '../router';

/** The app's three tabs, in this order, on the phone's bar and the tablet's rail (rework of 2027-01-01). Réglages is apart. */
export type Tab = 'sessions' | 'atelier' | 'rigs';
export const TABS = ['sessions', 'atelier', 'rigs'] as const satisfies readonly Tab[];

/** The tab a screen belongs to: a session's request, a thread, a terminal or « Nouvelle session » to Agents, an OpenRig ask to
 *  OpenRig; none for Réglages and what opens from it. */
export function tabOf(r: Route): Tab | null {
  switch (r.name) {
    case 'sessions': case 'thread': case 'terminal': case 'launch': case 'request': return 'sessions';
    case 'rigs': case 'teams': case 'mission': return 'rigs';
    // An OpenRig ask is one of the tab's « Demandes » (#40 D1, card 3).
    case 'ask': return 'rigs';
    // A rig, the kernel and Max belong to OpenRig, even opened from Agents (m4-rigs.html, §11, Q48).
    case 'rig': case 'kernel': case 'max': return 'rigs';
    case 'atelier': return 'atelier';
    case 'connection': case 'routines': return null;
  }
}

/** The tab of the screen shown: the one it was opened from (a mission's agent is under OpenRig, one of the map under Atelier), else its own. */
export const tabOfScreen = (r: Route): Tab | null => tabOf(openedFrom() ?? r);

export const rootOf = (t: Tab): Route => ({ name: t });

/** The screen is its tab's first one, or « Équipes » beside « Missions »: nothing opened over or beside it. */
export const isRoot = (r: Route): boolean => (tabOf(r) === r.name || r.name === 'teams') && !((r.name === 'atelier' || r.name === 'teams') && r.sessionId);

/** Where each tab was left, since the page loaded, and what that screen was opened from: a tap on a tab goes back there. */
const left = new Map<Tab, { at: string; up: string | undefined }>();

/** The Atelier is not remembered: a session's panel opened over its floor closes once left, and the tab finds the floor. */
export function remember(r: Route): void {
  const t = tabOfScreen(r), from = openedFrom();
  if (t && t !== 'atelier') left.set(t, { at: href(r), up: from ? href(from) : undefined });
}

/** The address a tab's button leads to: the screen the tab was left on, or its root. */
export const tabHref = (t: Tab): string => left.get(t)?.at ?? href(rootOf(t));
export const tabUp = (t: Tab): string | undefined => left.get(t)?.up;

/** For the tests: forgets where the tabs were left. */
export const forgetTabs = (): void => left.clear();

/** A tab's badge: how many wait on the person there; nothing at zero, « 99+ » past 99. */
export const badgeOf = (n: number): string | null => (n <= 0 ? null : n > 99 ? '99+' : String(n));

/** OpenRig's badge: what it asks the person and is still open (a piece of news is no ask). */
export const rigsBadge = (asks: readonly Pick<HumanAsk, 'kind'>[]): string | null => badgeOf(asks.filter(a => a.kind !== 'update').length);
