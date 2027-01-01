import { createContext, useContext, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { copy } from '../copy';
import type { Reach } from '../link/link';
import { href, navigate, openTab, type Route } from '../router';
import { useBusy } from '../useBusy';
import { Icon, type IconName } from '../ui/icons';
import { useBannerSlot, useWide } from '../ui/layout';
import { iconButtonClass } from '../ui/Button';
import { kitButtonClass } from '../ui/kit/Controls';
import { TABS, isRoot, rootOf, tabHref, tabUp, type Tab } from './tabs';

/*
 * The app's shell (rework of 2027-01-01): the three tabs, in a bar on a phone and a rail on a wide screen, each tab's head;
 * everywhere, the banner of a PC that does not answer and the loading state.
 */

/** How the PC looks from here: `online`, the state shown is the PC's now; `reconnecting`, the last known one while the link
 *  comes back; `offline`, the PC or the relay does not answer; `loading`, nothing known yet. */
export type Look = 'online' | 'reconnecting' | 'offline' | 'loading';

export interface ShellLink {
  /** The PC's name, as the pill shows it; null when not known. */
  pc: string | null;
  look: Look;
  reach: Reach;
  /** When the state shown was received (« 14:02 »), '' when never. */
  since: string;
  retry: () => void;
  /** Why Réglages carries a coral dot: a passkey to update (#40 D8), a routine that waits or failed. Empty: none. */
  settingsWhy?: readonly string[];
}

/** The coral dot on Réglages (D8): not counted, only seen; its label is the button's. */
function SettingsDot({ className }: { className: string }) {
  return <span data-settings-dot aria-hidden="true" className={`absolute size-2 rounded-full bg-primary ${className}`} />;
}

export function lookOf(fresh: boolean, synced: boolean, reach: Reach): Look {
  if (fresh) return 'online';
  if (reach === 'pc_offline' || reach === 'relay_unreachable') return 'offline';
  return synced ? 'reconnecting' : 'loading';
}

const Ctx = createContext<ShellLink>({ pc: null, look: 'online', reach: 'pc_online', since: '', retry: () => {} });
export const ShellProvider = Ctx.Provider;
export const useShell = (): ShellLink => useContext(Ctx);

/** The PC's name as the pill shows it: cut at 14 characters with « … ». */
export const hostName = (pc: string | null): string => {
  const name = pc ?? copy.host.unknown;
  return name.length > 14 ? `${name.slice(0, 13)}…` : name;
};

/** The Ledge mark: a black square, a white L, a red dot, the same in both themes (Desktop's LedgeMark). */
export function LedgeMark({ size = 24 }: { size?: number }) {
  return (
    <svg data-ledge-mark width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className="flex-none">
      <rect width="16" height="16" rx="3.5" fill="#0A0A0A" />
      <rect x="3" y="3" width="3" height="10" rx=".5" fill="#FAFAFA" />
      <rect x="7" y="10" width="6" height="3" rx=".5" fill="#FAFAFA" />
      <circle cx="10" cy="6" r="2" fill="#FF6467" />
    </svg>
  );
}

/** The name of Réglages' button, its dot's reasons included: the dot alone says nothing to a screen reader. */
const settingsName = (why: readonly string[] = []): string => (why.length ? copy.home.settings.label(copy.nav.settings, why) : copy.nav.settings);

/** Réglages, in the phone's Agents head; the tablet's rail has its own. */
export function SettingsLink() {
  const { settingsWhy } = useShell();
  const name = settingsName(settingsWhy);
  return (
    <a href={href({ name: 'connection' })} aria-label={name} title={name} className={iconButtonClass({ round: true, className: 'relative' })}>
      <Icon name="sliders" className="size-6" stroke={1.8} />
      {!!settingsWhy?.length && <SettingsDot className="top-2 right-2" />}
    </a>
  );
}

/** The badges, by tab. */
export type TabBadges = Partial<Record<Tab, string | null>>;

/** How many wait on the person in a tab; the tab's link says it in words (`tabName`). */
function Badge({ text, className }: { text: string | null | undefined; className: string }) {
  if (!text) return null;
  return <span data-badge="" className={`absolute h-[19px] min-w-[19px] rounded-full bg-primary px-[5px] text-center text-[12px] leading-[19px] font-bold text-primary-fg ${className}`}>{text}</span>;
}
/** A tab's name for a screen reader, its badge in words; undefined without one: the label says it. */
const tabName = (t: Tab, badge: string | null | undefined): string | undefined =>
  badge && t !== 'atelier' ? `${copy.nav[t]}, ${copy.home.badge[t === 'sessions' ? 'agents' : 'rigs'](badge)}` : undefined;

const ICON: Record<Tab, IconName> = { sessions: 'tabAgents', atelier: 'tabAtelier', rigs: 'tabRigs' };

/**
 * A tap on a tab: to the screen it was left on. On the tab already shown, its list back to the top, then, a second time, the
 * tab's first screen (after a thread or a request opened beside it).
 */
function useTabTap(route: Route) {
  return (t: Tab, lit: boolean) => (e: MouseEvent<HTMLAnchorElement>) => {
    // A new window or tab of the browser is the browser's.
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (!lit) { openTab(tabHref(t), tabUp(t)); return; }
    const list = document.querySelector<HTMLElement>('[data-tab-scroll]');
    if (list && list.scrollTop > 0) list.scrollTo({ top: 0, behavior: 'smooth' });
    else if (!isRoot(route)) navigate(rootOf(t));
  };
}

/** The phone's three tabs, under their own first screens only. A phone on its side shows them as a narrow rail (styles.css, `.tabbar`). */
export function TabBar({ route, active, badges }: { route: Route; active: Tab | null; badges: TabBadges }) {
  const tap = useTabTap(route);
  return (
    <nav aria-label={copy.nav.label} className="tabbar bleed grid flex-none grid-cols-3 border-t border-line bg-sidebar">
      {TABS.map(t => (
        <a key={t} href={tabHref(t)} onClick={tap(t, active === t)} aria-current={active === t ? 'page' : undefined} aria-label={tabName(t, badges[t])} className="tab relative flex flex-col items-center justify-start gap-[3px] text-[12.5px] leading-4 text-muted aria-[current=page]:font-semibold aria-[current=page]:text-fg">
          <Icon name={ICON[t]} className="size-6" stroke={1.8} />
          {copy.nav[t]}
          <Badge text={badges[t]} className="top-0 left-1/2 ml-[7px]" />
        </a>
      ))}
    </nav>
  );
}

/** The tablet's rail: the same three tabs, then, apart at the bottom, Réglages with its dot. */
export function Rail({ route, active, badges }: { route: Route; active: Tab | 'settings' | null; badges: TabBadges }) {
  const tap = useTabTap(route);
  const { settingsWhy } = useShell();
  return (
    <nav aria-label={copy.nav.label} className="rail">
      {TABS.map(t => (
        <a key={t} href={tabHref(t)} onClick={tap(t, active === t)} aria-current={active === t ? 'page' : undefined} aria-label={tabName(t, badges[t])} className="rb">
          <Icon name={ICON[t]} className="size-6" stroke={1.8} />
          {copy.nav[t]}
          <Badge text={badges[t]} className="top-1 left-1/2 ml-[7px]" />
        </a>
      ))}
      <span className="flex-1" />
      <a href={href({ name: 'connection' })} aria-current={active === 'settings' ? 'page' : undefined} aria-label={settingsWhy?.length ? settingsName(settingsWhy) : undefined} className="rb">
        <Icon name="sliders" className="size-6" stroke={1.8} />
        {copy.nav.settings}
        {!!settingsWhy?.length && <SettingsDot className="top-2 left-1/2 ml-3" />}
      </a>
    </nav>
  );
}

/**
 * The banner at the top of a tab's content when the PC or the relay does not answer: what is shown is the last known state.
 * `body`: a tab's own sentence for a PC that does not answer (the Rigs tab: nothing can be started or stopped). In two panes
 * (t-tablette.html §6, Q95 A), the list's banner (`across`) runs on one line over both panes, and the panes show none of their own.
 */
export function LinkStrip({ body, across = false }: { body?: ((since: string) => string) | undefined; across?: boolean } = {}) {
  const { pc, look, reach, since, retry } = useShell();
  const [busy, setBusy] = useBusy();
  const slot = useBannerSlot();
  if (look !== 'offline') return null;
  const relay = reach === 'relay_unreachable';
  const title = relay ? copy.compare.relayTitle : copy.offline.title(pc);
  const text = relay ? copy.compare.relayBody : since ? (body ?? copy.offline.body)(since) : copy.offline.bodyUnknown;
  const button = (className: string) => (
    <button type="button" disabled={busy} onClick={() => { setBusy(true); retry(); }} className={kitButtonClass({ size: 'sm', className })}>
      <Icon name="refresh" className="size-4" />{copy.offline.retry}
    </button>
  );
  const icon = <Icon name={relay ? 'cloud' : 'wifioff'} className="mt-px size-4 flex-none text-attention" />;
  if (slot !== undefined) {
    if (!across || !slot) return null;
    return createPortal(
      <section role="status" data-strip={relay ? 'relay' : 'pc'} className="strip flex items-center gap-[9px] rounded-lg border border-attention/40 px-3 py-2.5 text-small">
        {icon}
        <span className="min-w-0 flex-1"><b className="font-semibold">{title}</b> · <span className="text-muted">{text}</span></span>
        {button('flex-none')}
      </section>,
      slot
    );
  }
  return (
    <section role="status" data-strip={relay ? 'relay' : 'pc'} className="strip flex flex-none items-start gap-[9px] rounded-lg border border-attention/40 px-3 py-2.5 text-small">
      {icon}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <b className="font-semibold">{title}</b>
        <span className="text-muted">{text}</span>
        {button('self-start')}
      </div>
    </section>
  );
}

/** Two cards in outline while the PC's first state comes (§4, « Chargement »). */
export function Loading() {
  const sk = 'block animate-[ledge-pulse_1.6s_ease-in-out_infinite] rounded-[5px] bg-raised';
  return (
    <div aria-hidden="true" data-loading="" data-list-state="" className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3">
        <div className="flex items-center gap-[7px]"><span className={`${sk} h-4 w-[26px]`} /><span className={`${sk} h-3.5 w-20`} /><span className="flex-1" /><span className={`${sk} h-4 w-[70px]`} /></div>
        <span className={`${sk} h-[34px]`} />
        <div className="grid grid-cols-2 gap-2"><span className={`${sk} h-11`} /><span className={`${sk} h-11`} /></div>
      </div>
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3">
        <div className="flex items-center gap-[7px]"><span className={`${sk} h-4 w-[26px]`} /><span className={`${sk} h-3.5 w-[110px]`} /></div>
        <span className={`${sk} h-3.5 w-[85%]`} />
      </div>
    </div>
  );
}

/** What a tab or Réglages' own screens scroll: the banner of a PC that does not answer, then the content, or its outline before the first state. */
export function PageBody({ children, className = 'flex flex-col gap-3', offlineBody, root = false }: {
  children: ReactNode; className?: string; offlineBody?: ((since: string) => string) | undefined;
  /** A tab's first screen: a tap on its tab brings it back to the top. */ root?: boolean;
}) {
  const { look } = useShell();
  return (
    <main {...(root ? { 'data-tab-scroll': '' } : {})} className="tab-main bleed flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto overscroll-contain pt-0.5 pb-6">
      <LinkStrip body={offlineBody} across />
      {look === 'loading' ? <Loading /> : <div className={`flex-none ${className}`}>{children}</div>}
    </main>
  );
}

/** A screen's head, one for every tab on a phone and a tablet: its title, a few words about it, its buttons on the right. */
export function PageHead({ title, words, actions }: { title: string; words?: string | undefined; actions?: ReactNode }) {
  return (
    <header className="pane-head flex min-h-[66px] flex-none items-center gap-3 pt-2.5 pb-3">
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-display font-[650] tracking-[-.02em]">{title}</h1>
        {words && <p className="truncate text-small text-muted">{words}</p>}
      </div>
      {actions && <span className="flex flex-none items-center gap-1.5">{actions}</span>}
    </header>
  );
}

/** A tab's page: its head, then its content. */
export function TabPage({ title, subtitle, actions, children, bodyClassName, offlineBody }: {
  title: string; subtitle?: string | undefined; actions?: ReactNode; children: ReactNode; bodyClassName?: string;
  /** The offline strip's words for this tab (M4: « Dernier état connu · … »). */
  offlineBody?: (since: string) => string;
}) {
  const wide = useWide();
  const { pc, look, since } = useShell();
  // « Connexion à WSL… » before the first state; beside another pane, where the banner runs over both, « Dernier état connu · 14:02 »
  // offline (t-tablette.html §5, §6); else the tab's own words.
  const words = look === 'loading' ? copy.link.connecting(hostName(pc)) : wide && look === 'offline' ? (since ? copy.link.lastKnownAt(since) : copy.cards.lastKnown) : subtitle;
  return (
    <>
      <PageHead title={title} words={words} actions={actions} />
      <PageBody root offlineBody={offlineBody} {...(bodyClassName ? { className: bodyClassName } : {})}>{children}</PageBody>
    </>
  );
}
