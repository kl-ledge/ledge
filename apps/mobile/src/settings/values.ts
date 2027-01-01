import type { PhoneHarnessUsage, UsageWindow } from '@ledge/protocol';
import { copy } from '../copy';
import type { LinkState } from '../link/link';
import { routinesEntry } from '../model/routines';
import { shownUsage } from '../model/usage';
import { olderThan } from '../state/pc';
import type { MobileState } from '../state/store';
import type { ThemeChoice } from '../theme';
import { windowLabel } from '../ui/Limits';

/** Réglages' sections, in their order; each is a page of its own. */
export const SECTIONS = ['usage', 'notifications', 'appearance', 'projects', 'routines', 'link'] as const;
export type Section = typeof SECTIONS[number];

type Known = Pick<MobileState, 'daemon' | 'device' | 'routines'>;

/** Whether the PC sent what a section's page shows; the look and the link need nothing of it. */
export function hasSection(section: Section, s: Known): boolean {
  switch (section) {
    case 'usage': return !!s.daemon?.usage || (!!s.daemon?.settings && !!s.device?.prefs);
    case 'notifications': return !!s.device?.push;
    case 'projects': return !!s.daemon?.projectEdit && !!s.daemon.atelier;
    case 'routines': return s.routines !== null;
    case 'appearance': case 'link': return true;
  }
}

/** The sections this PC can feed: an older one sends no limits, no projects to edit, no push or no routines, and their row goes. */
export const sectionsOf = (s: Known, now: number): Section[] =>
  SECTIONS.filter(k => hasSection(k, s) && (k !== 'routines' || routinesEntry(s.routines ?? [], now).count > 0));

/** The limit closest to its end among those read lately; null when none is. */
export function highest(usage: readonly PhoneHarnessUsage[], now: number, fresh: boolean): { harness: PhoneHarnessUsage['harness']; window: UsageWindow } | null {
  const all = shownUsage(usage, now, fresh).flatMap(h => (h.status === 'ok' ? h.windows.map(window => ({ harness: h.harness, window })) : []));
  return all.reduce<(typeof all)[number] | null>((top, x) => (top && top.window.pct >= x.window.pct ? top : x), null);
}

export const linkWords = (s: LinkState): string => (s === 'ready' ? copy.connection.states.online : s === 'handshaking' ? copy.connection.states.connecting : copy.connection.states.offline);

/** What a section's row says it is set to now; '' when nothing is known. */
export function valueOf(section: Section, x: { state: MobileState; now: number; theme: ThemeChoice; linkState: LinkState; appVersion: string | null }): string {
  const { state, now } = x;
  const V = copy.settings.value;
  switch (section) {
    case 'usage': {
      const top = state.usage && highest(state.usage, now, state.fresh);
      if (!top) return '';
      return V.usage(copy.limits.harnessShort[top.harness] ?? top.harness, V.windows[top.window.kind] ?? windowLabel(top.window), top.window.pct);
    }
    case 'notifications': {
      const push = state.device?.push;
      if (!push) return '';
      const until = state.device?.prefs?.quietUntil;
      return push === 'on' && until && Date.parse(until) > now ? V.push.paused : V.push[push];
    }
    case 'appearance': return V.theme[x.theme];
    case 'projects': {
      const live = new Set([...state.sessions.values()].filter(s => s.state !== 'exited').map(s => s.projectId));
      return V.projects(state.projects.filter(p => live.has(p.id)).length, state.projects.length);
    }
    case 'routines': return String(routinesEntry(state.routines ?? [], now).count);
    case 'link':
      return x.linkState === 'ready' && state.daemon && x.appVersion !== null && olderThan(state.daemon.version, x.appVersion) ? V.pcBehind : linkWords(x.linkState);
  }
}
