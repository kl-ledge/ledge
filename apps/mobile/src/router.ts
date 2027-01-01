import { useSyncExternalStore } from 'react';

/** Hash routes of the phone app. The sign-in, a changed key and a new version are not routes: the link's state shows them (App.tsx). `#/thread/<sid>` and `#/request/<sid>/<key>` are also the entry points of a shared link. */
export type Route =
  /** « Agents », the app's home (`#/sessions`; `#/`, any unknown address and the old `#/agents`, `#/atoi`, `#/chat`, `#/sessions/waiting`,
   *  `#/sessions/working`, `#/prs`, `#/prs/<id>` and `#/pr/<id>` lead there). */
  | { name: 'sessions' }
  /** « Routines » (`#/routines`), opened from Réglages: the PC's routines, read-only (docs/mockups/ledge-routines.html, card 17);
   *  `#/routines/<id>` scrolls to that routine's card and rings it (« Voir » of a failure, card 29). */
  | { name: 'routines'; routine?: string }
  /** « OpenRig » (`#/rigs`): the missions board, or the rigs of a PC that does not send its missions. */
  | { name: 'rigs' }
  /** « Équipes » (`#/teams`), OpenRig's agents by rig; on a tablet `#/teams/<sid>` has an agent's session open beside them. */
  | { name: 'teams'; sessionId?: string }
  /** A mission (`#/mission/<id>`) on one of its tabs (`#/mission/<id>/agents`); on a tablet, `#/mission/<id>/agents/<sid>` has one of its
   *  agents' session in its place. */
  | { name: 'mission'; id: string; tab?: MissionTab; sessionId?: string }
  /** The Atelier; on a tablet, with a PC that sends its projects (`daemon.atelier`), `#/atelier/<sid>` has a session's panel open over it, `#/atelier/<sid>/request/<key>`
   *  one of its requests, to decide there. */
  | { name: 'atelier'; sessionId?: string; requestKey?: string }
  | { name: 'thread'; sessionId: string }
  | { name: 'terminal'; sessionId: string }
  | { name: 'request'; sessionId: string; key: string }
  /** An OpenRig ask in full (`#/ask/<qitem>`), opened from its push or its card in the Rigs tab's « Demandes » (#40 D1, card 3). */
  | { name: 'ask'; id: string }
  /** Réglages, its list of sections; `#/connection/<section>` is a section's page (rework of 2027-01-01), `link` being
   *  « Connexion et sécurité », which the host pill and whatever needs the passkey open straight. */
  | { name: 'connection'; section?: SettingsPage }
  /** A rig of the Rigs tab (`#/rigs/<rig>`), the kernel and its daemon (`#/kernel`), and Max's goals (`#/max`, `#/max/<goalId>` one of them as a
   *  thread): docs/mockups/ledge-mobile-refonte/m4-rigs.html. */
  | { name: 'rig'; rig: string }
  | { name: 'kernel' }
  | { name: 'max'; goalId?: string }
  /** « Nouvelle session » (`#/new`): launches an agent on the PC (m2-sessions.html §9, m2-lancement.html). */
  | { name: 'launch' };

/** A mission's tabs but « Activité », the first one, which its address does not name. */
export const MISSION_TABS = ['tasks', 'agents', 'deliverables'] as const;
export type MissionTab = (typeof MISSION_TABS)[number];
/** Réglages' pages; « Routines », its sixth section, keeps its own route. */
const SETTINGS_PAGES = ['usage', 'notifications', 'appearance', 'projects', 'link'] as const;
export type SettingsPage = typeof SETTINGS_PAGES[number];

/** Every route, as the Ledge guide (docs/guides/ledge-guide.md) must describe them: a Record, so a new route fails to compile until it is listed here. */
const ROUTE_NAME: Record<Route['name'], true> = { sessions: true, routines: true, rigs: true, teams: true, mission: true, atelier: true, thread: true, terminal: true, request: true, ask: true, connection: true, rig: true, kernel: true, max: true, launch: true };
export const ROUTE_NAMES = Object.keys(ROUTE_NAME) as Route['name'][];

const SIMPLE = ['sessions', 'routines', 'rigs', 'teams', 'connection', 'kernel', 'max'] as const;
/** Routes whose address is not their name. */
const NEW = 'new';

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  try {
    if (parts[0] === 'request' && parts.length === 3) return { name: 'request', sessionId: decodeURIComponent(parts[1]!), key: decodeURIComponent(parts[2]!) };
    if (parts[0] === 'ask' && parts.length === 2) return { name: 'ask', id: decodeURIComponent(parts[1]!) };
    if ((parts[0] === 'thread' || parts[0] === 'terminal') && parts.length === 2) return { name: parts[0], sessionId: decodeURIComponent(parts[1]!) };
    if (parts[0] === 'atelier' && parts.length === 4 && parts[2] === 'request') return { name: 'atelier', sessionId: decodeURIComponent(parts[1]!), requestKey: decodeURIComponent(parts[3]!) };
    if (parts[0] === 'atelier' && parts.length <= 2) return parts[1] ? { name: 'atelier', sessionId: decodeURIComponent(parts[1]) } : { name: 'atelier' };
    if (parts[0] === 'teams' && parts.length === 2) return { name: 'teams', sessionId: decodeURIComponent(parts[1]!) };
    if (parts[0] === 'mission' && parts.length >= 2 && parts.length <= 4) {
      const tab = MISSION_TABS.find(t => t === parts[2]);
      return { name: 'mission', id: decodeURIComponent(parts[1]!), ...(tab ? { tab } : {}), ...(tab === 'agents' && parts[3] ? { sessionId: decodeURIComponent(parts[3]) } : {}) };
    }
    const page = parts[0] === 'connection' && parts.length === 2 ? SETTINGS_PAGES.find(s => s === parts[1]) : undefined;
    if (page) return { name: 'connection', section: page };
    if (parts[0] === 'rigs' && parts.length === 2) return { name: 'rig', rig: decodeURIComponent(parts[1]!) };
    if (parts[0] === 'routines' && parts.length === 2) return { name: 'routines', routine: decodeURIComponent(parts[1]!) };
    if (parts[0] === 'max' && parts.length === 2) return { name: 'max', goalId: decodeURIComponent(parts[1]!) };
  } catch { /* malformed escape: fall through to Agents */ }
  if (parts[0] === 'agents' && parts.length === 1) return { name: 'sessions' };
  if (parts[0] === NEW && parts.length === 1) return { name: 'launch' };
  const simple = SIMPLE.find((n) => n === parts[0]);
  if (simple && parts.length === 1) return { name: simple };
  return { name: 'sessions' };
}

export function href(r: Route): string {
  if (r.name === 'request') return `#/request/${encodeURIComponent(r.sessionId)}/${encodeURIComponent(r.key)}`;
  if (r.name === 'ask') return `#/ask/${encodeURIComponent(r.id)}`;
  if (r.name === 'thread' || r.name === 'terminal') return `#/${r.name}/${encodeURIComponent(r.sessionId)}`;
  if (r.name === 'atelier') return !r.sessionId ? '#/atelier'
    : r.requestKey ? `#/atelier/${encodeURIComponent(r.sessionId)}/request/${encodeURIComponent(r.requestKey)}` : `#/atelier/${encodeURIComponent(r.sessionId)}`;
  if (r.name === 'connection' && r.section) return `#/connection/${r.section}`;
  if (r.name === 'rig') return `#/rigs/${encodeURIComponent(r.rig)}`;
  if (r.name === 'routines' && r.routine) return `#/routines/${encodeURIComponent(r.routine)}`;
  if (r.name === 'max' && r.goalId) return `#/max/${encodeURIComponent(r.goalId)}`;
  if (r.name === 'teams' && r.sessionId) return `#/teams/${encodeURIComponent(r.sessionId)}`;
  if (r.name === 'mission') return ['#/mission', encodeURIComponent(r.id), ...(r.sessionId ? ['agents', encodeURIComponent(r.sessionId)] : r.tab ? [r.tab] : [])].join('/');
  if (r.name === 'launch') return `#/${NEW}`;
  return `#/${r.name}`;
}

export const navigate = (r: Route): void => { globalThis.location.hash = href(r); };

/*
 * Where the user came from, so « Retour » steps back when that is the parent screen, instead of adding an entry. Each history entry of the app
 * carries its position (`history.state.ledge`, 0 for the one the app was opened on); `trail` holds the address seen at
 * each position since the page loaded. A reload forgets them: each entry keeps the address before it (`from`), so « Retour » still knows it.
 */
interface Mark { ledge: number; /** The address of the entry before. */ from?: string; /** The mission, the team or the Atelier's map this screen was opened from, where « Retour » leads, even after a reload. */ up?: string }
const isMark = (v: unknown): v is Mark => typeof (v as Mark | null)?.ledge === 'number';
let position = 0;
let trail: (string | undefined)[] = [];
let replacing = false;

const mark = (at: number, up?: string) => {
  try { globalThis.history.replaceState({ ...(globalThis.history.state as object | null), ledge: at, from: trail[at - 1], ...(up ? { up } : {}) }, ''); } catch { /* the entry stays unmarked */ }
};
const upHere = (): string | undefined => { const s: unknown = globalThis.history?.state; return isMark(s) && typeof s.up === 'string' ? s.up : undefined; };

/** What a screen opened from a mission, the teams or the map is about: its session, or OpenRig itself. Its own sub-screens keep the way back. */
const subjectOf = (r: Route): string | null => {
  switch (r.name) {
    case 'thread': case 'terminal': case 'request': return `s:${r.sessionId}`;
    case 'rig': case 'kernel': case 'max': return 'rigs';
    case 'ask': return `a:${r.id}`;
    default: return null;
  }
};
/** The mission, the team or the map `to` was opened from, when it was: the screen before it, or the one that screen had itself. */
function upFrom(before: string | undefined, beforeUp: string | undefined, to: Route): string | undefined {
  const subject = subjectOf(to);
  if (before === undefined || subject === null) return undefined;
  const from = parseRoute(before);
  if (from.name === 'mission') return href({ name: 'mission', id: from.id, ...(from.tab ? { tab: from.tab } : {}) });
  if (from.name === 'teams' || from.name === 'atelier') return href({ name: from.name });
  return subjectOf(from) === subject ? beforeUp : undefined;
}
let up: string | undefined;
/** A tab's button was tapped: the screen it leads to keeps the way back it had, whatever is shown now. */
let tabbed: { up: string | undefined } | null = null;

/** The address before the entry at `position`, as that entry kept it, when this page has not seen it. */
const recall = (m: Mark) => { if (position > 0 && typeof m.from === 'string') trail[position - 1] ??= m.from; };

function track(): void {
  const here = globalThis.location.hash;
  const state: unknown = globalThis.history.state;
  if (isMark(state)) { position = state.ledge; recall(state); up = upHere(); }
  else {
    up = tabbed ? tabbed.up : upFrom(trail[position], up, parseRoute(here));
    if (!replacing) { position += 1; trail = trail.slice(0, position); }
    mark(position, up);
  }
  replacing = false;
  tabbed = null;
  trail[position] = here;
}

if (typeof globalThis.addEventListener === 'function' && globalThis.history && globalThis.location) {
  const state: unknown = globalThis.history.state;
  position = isMark(state) ? state.ledge : 0;
  up = upHere();
  if (isMark(state)) recall(state);
  else mark(0);
  trail[position] = globalThis.location.hash;
  globalThis.addEventListener('hashchange', track);
}

/** Goes to `r` in place of the current entry (a redirect, not a step the user took). */
export const replaceRoute = (r: Route): void => { replacing = true; globalThis.location.replace(href(r)); };

/** Goes to where a tab was left, `from` being where that screen had been opened from. */
export function openTab(address: string, from?: string): void {
  if (address === globalThis.location.hash) return;
  tabbed = { up: from };
  globalThis.location.hash = address;
}
const inSettings = (r: Route): boolean => r.name === 'connection' || r.name === 'routines';

/** `before` is the parent screen itself: the very same address. */
const isParent = (before: Route, parent: Route): boolean => href(before) === href(parent);

/** The mission, the teams or the map this screen was opened from, if it was. */
export const openedFrom = (): Route | null => (up === undefined ? null : parseRoute(up));

/**
 * The screen « Retour » leads to: always `parent`, the one above this screen, wherever the user came from. Réglages opens over any
 * screen, so its parent is the last one seen outside it; what was opened from a mission, the teams or the Atelier's map goes back there. `inApp` when that is a step back in the app's history, `known` when that
 * step's address is known (a reload forgets it).
 */
export function backTarget(parent: Route): { route: Route; known: boolean; inApp: boolean } {
  const here = parseRoute(globalThis.location.hash);
  if (here.name === 'connection' && !here.section) {
    for (let at = position - 1; at >= 0; at -= 1) {
      const address = trail[at];
      if (address === undefined) return at === position - 1 ? { route: parent, known: false, inApp: true } : { route: parent, known: false, inApp: false };
      const route = parseRoute(address);
      if (!inSettings(route)) return { route, known: true, inApp: at === position - 1 };
    }
    return { route: parent, known: false, inApp: false };
  }
  if (up !== undefined && (parent.name === 'sessions' || parent.name === 'rigs')) parent = parseRoute(up);
  const address = position > 0 ? trail[position - 1] : undefined;
  const before = address === undefined ? null : parseRoute(address);
  // « Connexion et sécurité » opened straight from another screen (a launch, a decision to confirm) goes back to it.
  if (before && here.name === 'connection' && here.section === 'link' && !inSettings(before)) return { route: before, known: true, inApp: true };
  return before && isParent(before, parent) ? { route: before, known: true, inApp: true } : { route: parent, known: false, inApp: false };
}

/** Whether this entry is not the screen's own, but one left by what covered it (src/mockups/layers.ts): a step back would not leave the screen. */
function strayed(): boolean {
  const s = globalThis.history.state as { layer?: unknown; stray?: unknown } | null;
  return s?.stray === true || (typeof s?.layer === 'number' && s.layer > 0);
}

/** « Retour »: to the parent screen, by a step back when it is the one before, else in place of this screen. */
export function goBack(parent: Route): void {
  const to = backTarget(parent);
  if (to.inApp && !strayed()) globalThis.history.back();
  else replaceRoute(to.route);
}

const subscribe = (fn: () => void) => { globalThis.addEventListener('hashchange', fn); return () => globalThis.removeEventListener('hashchange', fn); };
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => globalThis.location.hash, () => '');
  return parseRoute(hash);
}

/** Where the app may be sent from outside: what a push payload's `url` may be (the same shape PushPayloadSchema checks). */
const OPENABLE = /^\/#\/[A-Za-z0-9/%._~-]*$/;

/** A notification led to the address already shown, which changes nothing for the browser: what covers the screen closes all the same. */
export const REOPENED = 'ledge.reopened';

/** The service worker's `{ type: 'ledge.open', url }` after a notification tap: goes to `url`; any other message is ignored. */
export function openFromWorker(data: unknown): void {
  if (typeof data !== 'object' || data === null) return;
  const m = data as { type?: unknown; url?: unknown };
  if (m.type !== 'ledge.open' || typeof m.url !== 'string' || !OPENABLE.test(m.url)) return;
  if (m.url.slice(1) === globalThis.location.hash) globalThis.dispatchEvent(new Event(REOPENED));
  else globalThis.location.hash = m.url.slice(1);
}
