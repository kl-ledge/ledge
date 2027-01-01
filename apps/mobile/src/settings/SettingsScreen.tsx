import { useState, type ReactNode } from 'react';
import { LANGS, copy, setLang, useLang } from '../copy';
import type { PinnedPc } from '../link/keys';
import type { LinkState } from '../link/link';
import { groupFingerprint } from '../model/fingerprint';
import { routinesEntry } from '../model/routines';
import { backTarget, href, type Route } from '../router';
import { ProtectRow, UpdateCard, UpdateRow, useEnroll, usePasskeyDot, type Enroll } from '../screens/Enroll';
import { NotificationsRow } from '../screens/Notifications';
import { PcSection } from '../screens/PcSection';
import { ProjectsSection } from '../screens/Projects';
import { Routines } from '../screens/Routines';
import { LedgePrefs, ManagedOnPc, MotionRow, NotificationPrefs } from '../screens/Settings';
import { ThisDevice } from '../screens/ThisDevice';
import { Usage, useUsageAlert } from '../screens/Usage';
import { LinkStrip, PageHead } from '../shell/Shell';
import { olderThan } from '../state/pc';
import { useMobile, type MobileState, type MobileStore } from '../state/store';
import { formatFingerprint } from '../sw/fingerprint';
import type { BuildInfo } from '../sw/types';
import { setTheme, useThemeChoice, type ThemeChoice } from '../theme';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Dialog';
import { BackLink } from '../ui/Header';
import { Icon } from '../ui/icons';
import { Pill } from '../ui/kit/marks';
import { Split, useWide } from '../ui/layout';
import { Segmented } from '../ui/Segmented';
import { useNow } from '../useNow';
import { ROW_BUTTON, SettingRow, SettingsBox, SettingsNote, ValueRow } from './kit';
import { hasSection, sectionsOf, valueOf, type Section } from './values';

const N = copy.connection;
const S = copy.settings;

/** A section's address; Routines keeps its own, which its notifications carry. */
const routeOf = (s: Section): Route => (s === 'routines' ? { name: 'routines' } : { name: 'connection', section: s });

export interface SettingsProps {
  store: MobileStore;
  /** The page open; none: the list alone on a phone, its first page beside it on a wide screen. */
  section?: Section | undefined;
  /** The routine to scroll to and ring (`#/routines/<id>`). */
  routine?: string | undefined;
  fetchImpl?: typeof fetch; login: string | null; relay: string; pinned: PinnedPc | null; linkState: LinkState;
  /** The running app's version and fingerprint, from the service worker; null until it gives them. */
  build: BuildInfo | null;
  onSignOut: () => void;
}

/**
 * Réglages (rework of 2027-01-01): a row per section with what it is set to now, each opening its page; on a wide screen the list
 * stays on the left and the page shows beside it.
 */
export function SettingsScreen(props: SettingsProps) {
  const { store, section } = props;
  const wide = useWide();
  const state = useMobile(store);
  const now = useNow();
  // One passkey update for the card over the list and the row of « Connexion et sécurité »: one challenge prepared (#40 D8).
  const update = useEnroll(store, 'update');
  const open = section ?? (wide ? sectionsOf(state, now)[0] : undefined);
  const page = open && (hasSection(open, state) ? <Page {...props} section={open} update={update} /> : <Missing section={open} state={state} />);
  if (wide) {
    return (
      <Split
        list={<><PageHead title={N.title} /><div className="tab-main bleed flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"><LinkStrip across /><List {...props} open={open} update={update} /></div></>}
        detail={open && <>
          <header className="flex min-h-[58px] flex-none items-center gap-1.5 pt-3 pb-1">{open === 'link' && backTarget({ name: 'connection' }).known && backTarget({ name: 'connection' }).route.name !== 'connection' && <BackLink fallback={{ name: 'connection' }} label={N.title} />}<h2 className="text-title font-semibold">{S.sections[open]}</h2></header>
          <main key={open} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8"><div className="flex max-w-[588px] flex-col gap-3.5">{page}</div></main>
        </>}
      />
    );
  }
  return (
    <>
      <header className="bleed flex min-h-[58px] flex-none items-center gap-1.5 py-1 pr-4 pl-3.5">
        <BackLink fallback={open ? { name: 'connection' } : { name: 'sessions' }} label={open ? copy.nav.backTo.connection! : N.back} />
        <h1 className="min-w-0 text-title font-semibold">{open ? S.sections[open] : N.title}</h1>
      </header>
      <main key={open ?? 'list'} className="tab-main bleed flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain pb-8">
        {/* The look is this device's own: it says nothing of the PC. */}
        {open !== 'appearance' && <div className={`mb-3 empty:hidden ${open ? '-mx-1' : ''}`}><LinkStrip /></div>}
        {open ? <div className="-mx-1 flex flex-col gap-3.5 pt-1">{page}</div> : <List {...props} open={undefined} update={update} />}
      </main>
    </>
  );
}

/** The sections, each with its value of the moment; over them, the passkey to update (#40 D8), which Réglages' dot announces. */
function List({ store, linkState, build, open, update }: SettingsProps & { open: Section | undefined; update: Enroll }) {
  const state = useMobile(store);
  const now = useNow();
  const theme = useThemeChoice();
  const alert = useUsageAlert(store);
  const flagged = routinesEntry(state.routines ?? [], now).flagged;
  const mark = (s: Section): ReactNode => {
    if (s === 'usage' && alert) return <span data-usage-dot role="img" aria-label={S.value.usageAlert} className="size-2 flex-none rounded-full bg-attention" />;
    if (s === 'routines' && flagged > 0) return <><span aria-hidden="true" className="inline-flex"><Pill tone="perm">{String(flagged)}</Pill></span><span className="sr-only">{S.value.flagged(flagged)}</span></>;
    return null;
  };
  return (
    <>
      <div className="mb-3 flex flex-col empty:hidden"><UpdateCard store={store} enroll={update} /></div>
      <nav aria-label={N.title} className="edge flex flex-none flex-col">
        {sectionsOf(state, now).map(s => (
          <a key={s} href={href(routeOf(s))} aria-current={s === open ? 'page' : undefined}
            className="flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-line py-2.5 pr-11 pl-5 relative active:bg-raised aria-[current=page]:bg-raised focus-visible:-outline-offset-2">
            <span className="max-w-full flex-auto text-base leading-6 font-medium">{S.sections[s]}</span>
            {' '}
            <span className="flex min-w-0 items-center gap-2 text-small text-muted">{mark(s)}<span>{valueOf(s, { state, now, theme, linkState, appVersion: build?.version ?? null })}</span></span>
            <Icon name="chevron" className="absolute top-1/2 right-5 size-[18px] -translate-y-1/2 text-muted" />
          </a>
        ))}
      </nav>
    </>
  );
}

/** The first Ledge that sends its routines. */
const ROUTINES_FROM = '0.63.0';

/** In place of a page the PC has not fed: it has not answered yet, it is about to send it, or its Ledge is too old to. */
function Missing({ section, state }: { section: Section; state: MobileState }) {
  // The snapshot says at once what the PC has, except for the routines, sent after it: only the PC's version tells.
  const old = section !== 'routines' || (!!state.daemon && olderThan(state.daemon.version, ROUTINES_FROM));
  return <p role="status" className="px-1 text-body text-muted">{!state.fresh ? S.noAnswer : old ? S.tooOld : S.notSent}</p>;
}

type PageProps = SettingsProps & { section: Section; update: Enroll };

function Page(props: PageProps) {
  const { store, section } = props;
  switch (section) {
    case 'usage': return <><Usage store={store} /><LedgePrefs store={store} /></>;
    case 'notifications': return <NotificationPrefs store={store}><NotificationsRow store={store} {...(props.fetchImpl ? { fetchImpl: props.fetchImpl } : {})} /></NotificationPrefs>;
    case 'appearance': return <Appearance />;
    case 'projects': return <ProjectsSection store={store} />;
    case 'routines': return <Routines key={props.routine ?? ''} store={store} focus={props.routine} />;
    case 'link': return <Link {...props} />;
  }
}

/** Read at render, so the words follow the language chosen. */
const themes = (): { value: ThemeChoice; label: string }[] => [
  { value: 'system', label: N.themes.system }, { value: 'light', label: N.themes.light }, { value: 'dark', label: N.themes.dark }
];

/** This device's own look: its theme, its language, each written in its own language, and its motion. */
function Appearance() {
  const theme = useThemeChoice();
  const lang = useLang();
  return (
    <SettingsBox>
      <SettingRow label={S.theme}>{() => <Segmented name="theme" legend={S.theme} options={themes()} value={theme} onChange={v => setTheme(v)} fit inset />}</SettingRow>
      <SettingRow label={S.lang}>{() => <Segmented name="lang" legend={S.lang} options={LANGS.map(l => ({ value: l, label: S.langs[l], lang: l }))} value={lang} onChange={setLang} fit inset />}</SettingRow>
      <MotionRow />
    </SettingsBox>
  );
}

/** « Connexion et sécurité »: this device, its passkey, the PC and its update, what only the PC sets, the link's details, the way out. */
function Link({ store, login, relay, pinned, linkState, build, onSignOut, update }: PageProps) {
  const state = useMobile(store);
  // On a wide screen the card stands beside this page and says the outcome itself.
  const wide = useWide();
  const cardUp = usePasskeyDot(store) && wide;
  const [tech, setTech] = useState(false);
  /** The sheet that asks; `going`: confirmed, until the PC has removed this device or the wait for it ends, and the app signs out. */
  const [leaving, setLeaving] = useState<'asked' | 'going' | null>(null);
  const going = leaving === 'going';
  const pc = pinned?.name ?? state.daemon?.name ?? null;
  return (
    <>
      <ThisDevice store={store} pinned={pinned}>
        <ProtectRow store={store} />
        <UpdateRow store={store} enroll={update} quiet={cardUp} />
      </ThisDevice>
      <SettingsNote>{N.device.others}</SettingsNote>
      <PcSection store={store} appVersion={build?.version ?? null} linkState={linkState} pc={pc} />
      <ManagedOnPc store={store} />
      <SettingsBox>
        <button type="button" aria-expanded={tech} onClick={() => setTech(v => !v)} className={ROW_BUTTON}>
          <span className="min-w-0 flex-1 text-base font-semibold">{S.tech}</span>
          <Icon name={tech ? 'down' : 'chevron'} className="size-[18px] flex-none text-muted" />
        </button>
        {tech && <>
          <ValueRow label={N.account} value={login ? copy.account(login) : N.unknown} />
          <ValueRow label={N.relay} value={relay} mono />
          <ValueRow label={N.version} value={build?.version ?? N.none} mono />
          <ValueRow label={N.pcFingerprint} value={pinned ? groupFingerprint(pinned.fingerprint) : N.unknown} mono />
          <ValueRow label={N.appFingerprint} value={build ? formatFingerprint(build.fingerprint) : N.none} mono />
        </>}
      </SettingsBox>
      <Button className="text-danger-fg!" onClick={() => setLeaving('asked')}>{N.signOut}</Button>
      {leaving && (
        <Sheet labelledBy="leave-title" onClose={() => { if (!going) setLeaving(null); }}>
          <h2 id="leave-title" className="text-heading leading-[1.3] font-semibold tracking-[-.5px]">{S.leave.title}</h2>
          <p className="text-body text-muted">{S.leave.body(pc ?? copy.yourPc)}</p>
          {/* Off without `disabled`, which would throw the focus out of the sheet. */}
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" className="flex-1" disabled={going} onClick={() => setLeaving(null)}>{S.leave.cancel}</Button>
            <Button variant="primary" className="flex-[2] aria-disabled:opacity-45" aria-disabled={going} onClick={() => { if (!going) { setLeaving('going'); onSignOut(); } }}>{going ? S.leave.going : S.leave.go}</Button>
          </div>
          <span role="status" className="sr-only">{going ? S.leave.going : ''}</span>
        </Sheet>
      )}
    </>
  );
}
