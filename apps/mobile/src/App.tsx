// The app: one screen at a time, chosen by the link's state first (signed out, another tab, a changed key, a PC that
// no longer knows this phone, an unreadable key store, pairing), then by the address.
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { UiCopyProvider } from '@ledge/ui/i18n/copy';
import { MeResponseSchema } from '@ledge/protocol';
import type { LinkState, PhoneLink } from './link/link';
import { openFromWorker, replaceRoute, useRoute, type Route } from './router';
import { Atelier } from './atelier/Atelier';
import { Home } from './agents/Home';
import { decisionsOf, waitingCount } from './agents/groups';
import { Compare } from './screens/Compare';
import { Choose, Recover } from './screens/Recover';
import { usePlatform } from './screens/device';
import { ProtectStep, usePasskeyDot } from './screens/Enroll';
import { SettingsScreen } from './settings/SettingsScreen';
import { NotifyStep, offersNotifications } from './screens/Notifications';
import { Denied } from './screens/Denied';
import { clock } from './clock';
import { KeyChanged } from './screens/KeyChanged';
import { Login, signinError } from './screens/Login';
import { Replaced } from './screens/Offline';
import { EmptyPane, Rigs } from './screens/NotSent';
import { Rail, ShellProvider, TabBar, lookOf, type ShellLink } from './shell/Shell';
import { badgeOf, isRoot, remember, rigsBadge, tabOfScreen } from './shell/tabs';
import { requestsOf } from './model/requests';
import { routineAlert } from './model/routines';
import { openOrder, nextAfter, type OpenTarget } from './model/cards';
import { RequestDetail } from './screens/RequestDetail';
import { AskDetail } from './screens/cards/AskDetail';
import { StorageUnavailable } from './screens/StorageUnavailable';
import { Terminal } from './screens/Terminal';
import { Thread } from './screens/Thread';
import { Unrecognized } from './screens/Unrecognized';
import { Update } from './screens/Update';
import { copy, copyFor, useLang } from './copy';
import { Split, SplitEmpty, useWide } from './ui/layout';
import { ownName } from './screens/ThisDevice';
import { useMobile, type MobileStore } from './state/store';
import { createPairs, type PairsStore } from './state/pairs';
import { createMissions, type MissionsStore } from './state/missions';
import { createRigs, type RigsStore } from './state/rigs';
import { Mission } from './missions/Mission';
import { OpenRig, openRigBadge } from './missions/OpenRig';
import { RigsList } from './screens/rigs/RigsList';
import { RigView } from './screens/rigs/RigView';
import { KernelView } from './screens/rigs/KernelView';
import { Max } from './screens/rigs/Max';
import { NewSession } from './screens/NewSession';
import { MockupsProvider } from './mockups/context';
import { MockupOverlays } from './mockups/Overlays';
import type { UpdateWatch } from './sw/register';
import type { BuildInfo } from './sw/types';

/** Every change of the link: its state, its pairing, its pinned PC. */
function useLink(link: PhoneLink): LinkState {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const off = link.subscribe(bump);
    bump();
    return off;
  }, [link]);
  return link.state();
}

/** The running build and the one waiting for consent, as the service worker tells them. */
function useUpdates(updates: UpdateWatch | null): { build: BuildInfo | null; waiting: BuildInfo | null } {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!updates) return;
    const off = updates.subscribe(bump);
    bump();
    return off;
  }, [updates]);
  return { build: updates?.current() ?? null, waiting: updates?.waiting() ?? null };
}

/** The GitHub login the relay's session belongs to, asked once signed in; null when unknown or signed out. */
function useLogin(fetchImpl: typeof fetch, signedIn: boolean): string | null {
  const [login, setLogin] = useState<string | null>(null);
  useEffect(() => {
    if (!signedIn) { setLogin(null); return; }
    let live = true;
    fetchImpl('/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => (r.ok ? MeResponseSchema.safeParse(await r.json()) : null))
      .then((me) => { if (live && me?.success) setLogin(me.data.login); })
      .catch(() => { /* the account stays unknown */ });
    return () => { live = false; };
  }, [fetchImpl, signedIn]);
  return login;
}

export interface AppProps {
  link: PhoneLink;
  store: MobileStore;
  storage?: Storage;
  fetchImpl?: typeof fetch;
  /** The pinned service worker's builds; null where it could not be registered. */
  updates?: UpdateWatch | null;
  /** The relay's `?signin=` issue, taken from the address at start. */
  signin?: string | null;
  /** The keys were found lost at start, and the cache wiped. */
  lost?: boolean;
  /** The relay this app talks to, as shown on the login and connection screens. */
  relay?: string;
}

/** Replaces the address; its children show until the new one is read. */
function Redirect({ to, children }: { to: Route; children: ReactNode }) {
  const address = JSON.stringify(to);
  useEffect(() => replaceRoute(JSON.parse(address) as Route), [address]);
  return children;
}

const defaultFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

/** The session's request or the OpenRig ask a route opens, if any: a wide screen moves on from it to the next once settled. */
const openTarget = (r: Route): OpenTarget | null =>
  r.name === 'request' ? { name: 'request', sessionId: r.sessionId, key: r.key } : r.name === 'ask' ? { name: 'ask', id: r.id } : null;

export function App({ link, store, storage, fetchImpl = defaultFetch, updates = null, signin = null, lost = false, relay = globalThis.location.host }: AppProps) {
  // A language chosen in Réglages renders the whole app again in it, on the same screen (m0-langue.html, §1).
  const lang = useLang();
  const state = useLink(link);
  const mobile = useMobile(store);
  const route = useRoute();
  const login = useLogin(fetchImpl, state !== 'signed_out');
  const { build, waiting } = useUpdates(updates);
  // « Plus tard » hides the sheet for this build until the page loads again.
  const [later, setLater] = useState<string | null>(null);
  // The sign-in issue stays until the user moves on: « Utiliser un autre compte » leaves Denied for the login board.
  const [issue, setIssue] = useState(signin);
  const [keysLost, setKeysLost] = useState(lost);
  // The PC did not confirm that it removed this phone when the user left.
  const [forgetNote, setForgetNote] = useState(false);
  // « Voir ce qui attend » was tapped: the pairing's outcome is no longer the screen.
  const [doneSeen, setDoneSeen] = useState(false);
  // The step after « Protéger les accords »: « Être prévenu quand un agent attend ».
  const [notifyStep, setNotifyStep] = useState(false);
  // A pairing was started from this page (by itself or by a tap): the ref guards against a second start in the same
  // commit, the state draws the screen.
  const startedRef = useRef(false);
  const [started, setStarted] = useState(false);
  const step = link.pairing()?.state() ?? null;
  const recovery = link.recovery()?.state() ?? null;
  const recovering = recovery?.step === 'reaching' || recovery?.step === 'faceid' || recovery?.step === 'checking';
  const platform = usePlatform();
  // The pairing by code was chosen after the passkey was found too old (screen 2 c): its last step offers the update (4 i).
  const [sawOld, setSawOld] = useState(false);
  // Screen 1 d offers the notifications until the PC's snapshot says whether this device can have them; once offered, the
  // step stays, so the snapshot arriving does not swap it for another button under the user's finger.
  const [recoverNotify, setRecoverNotify] = useState(false);
  const wantsNotify = recovery?.step === 'done' && (!mobile.fresh || offersNotifications(mobile.device?.push));
  useEffect(() => { if (wantsNotify) setRecoverNotify(true); }, [wantsNotify]);
  useEffect(() => { if (recovery && recovery.step !== 'done') setRecoverNotify(false); }, [recovery?.step]);

  const loginError = signinError(issue);
  const kind = issue === 'not_allowed' ? 'denied'
    : state === 'signed_out' || loginError || issue === 'another' ? 'login'
    : state === 'replaced' ? 'replaced'
    : state === 'key_changed' ? 'keyChanged'
    : state === 'denied' ? 'unrecognized'
    : state === 'storage_unavailable' ? 'storage'
    : recovery?.step === 'done' && !doneSeen ? 'recover'
    : step?.step === 'linked' && !doneSeen ? 'compare'
    : state === 'unpaired' || state === 'pairing'
      // An app without a key opens on the choice (passkey-reinstall.html, 1 a): the code once chosen, the passkey's screens while it runs.
      ? (step !== null || started || (state === 'pairing' && !recovering) ? 'compare' : recovery && recovery.step !== 'cancelled' ? 'recover' : 'choose')
    : 'route';
  const begin = (start: () => void) => { startedRef.current = true; setStarted(true); start(); };
  const pairByCode = () => { setSawOld(recovery?.step === 'failed' && recovery.why === 'old'); begin(() => link.startPairing()); };
  useEffect(() => {
    if (state === 'ready') { startedRef.current = false; setStarted(false); setKeysLost(false); setForgetNote(false); }
    if (state === 'unpaired' || state === 'pairing') { setDoneSeen(false); setNotifyStep(false); }
  }, [state]);
  // A tap on a notification: the service worker tells the page where to go.
  useEffect(() => {
    const sw = globalThis.navigator?.serviceWorker;
    if (!sw) return;
    const onMessage = (e: MessageEvent) => openFromWorker(e.data);
    sw.addEventListener('message', onMessage);
    return () => sw.removeEventListener('message', onMessage);
  }, []);

  // The app opens on Agents; a shared link or a notification opens the screen it names. Each tab remembers the screen
  // it was left on.
  /** The requests' and asks' order while the open one was still in it: where « the next one » is counted from once it left. */
  const lastOrder = useRef<OpenTarget[]>([]);
  const tab = tabOfScreen(route);
  useEffect(() => { remember(route); }, [route]);

  const wide = useWide();
  // The card's own storage (UpdateCard keeps « Plus tard » there).
  const passkeyDot = usePasskeyDot(store);
  // OpenRig on the PC (the Rigs tab): its reads and actions live with the link, and end with it.
  const [rigs, setRigs] = useState<RigsStore | null>(null);
  useEffect(() => {
    const r = createRigs(link, store, storage);
    setRigs(r);
    return () => { r.close(); setRigs(null); };
  }, [link, store, storage]);
  // The links between the agents (the Atelier): they live and end with the link too.
  const [pairs, setPairs] = useState<PairsStore | null>(null);
  useEffect(() => {
    const p = createPairs(link, store);
    setPairs(p);
    return () => { p.close(); setPairs(null); };
  }, [link, store]);
  const [missions, setMissions] = useState<MissionsStore | null>(null);
  const [, missionsMoved] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const m = createMissions(link, store, storage);
    const off = m.subscribe(missionsMoved);
    setMissions(m);
    return () => { off(); m.close(); setMissions(null); };
  }, [link, store, storage]);
  // An agent's chat or its request beside the Atelier's map has a screen of its own on a phone.
  useEffect(() => {
    if (route.name === 'atelier' && route.sessionId && !wide) replaceRoute(route.requestKey ? { name: 'request', sessionId: route.sessionId, key: route.requestKey } : { name: 'thread', sessionId: route.sessionId });
  }, [route, wide]);
  // An agent's session beside its mission or its team needs the tablet's width too.
  useEffect(() => {
    if ((route.name === 'mission' || route.name === 'teams') && route.sessionId && !wide) replaceRoute({ name: 'thread', sessionId: route.sessionId });
  }, [route, wide]);
  const open = openTarget(route);
  // A device the PC knows by id but that has no name yet names itself once, after its model and browser (docs/mockups/
  // mobile-multi-device.html, part 3): the PC then shows « iPad · Safari », and so do the other devices' threads.
  const named = useRef(false);
  const unnamed = state === 'ready' && mobile.fresh && !!mobile.device?.id && !mobile.device.name;
  useEffect(() => {
    if (!unnamed || named.current) return;
    if (store.renameDevice(ownName(undefined)) !== null) named.current = true;
  }, [unnamed, store]);
  const pinned = link.pinned();
  // The pinned PC only while pairing: the name the old PC gave is not the one being paired.
  const pairingName = pinned?.name ?? null;
  const pcName = pinned?.name ?? mobile.daemon?.name ?? null;
  const retry = () => link.retry();
  // Leaving (signing out, relinking) first asks the PC to remove this phone. Without its confirmation (offline, no
  // answer in time) the phone is erased all the same, and the note says the PC still has to be told. A PC that
  // denied this phone has already removed it.
  const leaving = useRef(false);
  const leave = (then: () => void) => {
    if (leaving.current) return;
    if (state !== 'ready') {
      if (state !== 'denied') setForgetNote(true);
      then();
      return;
    }
    leaving.current = true;
    void store.forgetDevice().then((applied) => {
      leaving.current = false;
      if (!applied) setForgetNote(true);
      then();
    });
  };
  const signOut = () => leave(() => { void link.signOut(); });
  const relink = () => leave(() => begin(() => { void link.relink(); }));

  const screen = (() => {
    switch (kind) {
      case 'denied': return <Denied onOther={() => setIssue('another')} />;
      case 'login': return <Login server={relay} error={loginError} />;
      case 'replaced': return <Replaced onHere={() => globalThis.location.reload()} />;
      case 'keyChanged':
        return <KeyChanged pcName={pcName} known={pinned} received={link.receivedKey()} onRelink={relink} onSignOut={signOut} />;
      case 'unrecognized':
        return <Unrecognized pcName={pcName} onRelink={relink} onSignOut={signOut} />;
      case 'storage': return <StorageUnavailable onRetry={retry} onReload={() => globalThis.location.reload()} />;
      case 'choose':
        return <Choose login={login} platform={platform} onPasskey={() => link.startRecovery()} onCode={pairByCode} />;
      case 'recover':
        return (
          <Recover
            state={recovery!} login={login} reach={link.reach()}
            onRetry={() => { if (!link.recovery()?.again()) link.startRecovery(); }}
            onCode={pairByCode} onCancel={() => link.cancelRecovery()} onSignOut={signOut} onDone={() => setDoneSeen(true)}
            actions={recoverNotify
              ? <NotifyStep store={store} fetchImpl={fetchImpl} body={copy.recover.done.notify} onDone={() => setDoneSeen(true)} />
              : undefined}
          />
        );
      case 'compare':
        return (
          <Compare
            step={step} login={login} pcName={pairingName} lost={keysLost}
            stalled={state === 'unpaired' && step === null && started}
            reach={link.reach()} onRetry={retry}
            onSame={() => link.pairing()?.confirmOnPhone()} onCancel={() => link.pairing()?.cancel()}
            onRestart={() => begin(() => link.startPairing())} onDone={() => setDoneSeen(true)}
            actions={notifyStep
              ? <NotifyStep store={store} fetchImpl={fetchImpl} onDone={() => { setNotifyStep(false); setDoneSeen(true); }} />
              : <ProtectStep store={store} update={sawOld} onDone={() => { if (offersNotifications(mobile.device?.push)) setNotifyStep(true); else setDoneSeen(true); }} />}
          />
        );
    }
    // A wide screen moves on once the open request or ask is settled (m1-a-toi.html §12): the next one of its kind, else its tab.
    const order = openOrder(requestsOf([...mobile.sessions.values()]), mobile.asks ?? []);
    if (open && order.some(t => JSON.stringify(t) === JSON.stringify(open))) lastOrder.current = order;
    const moveOn = (from: OpenTarget) => () => {
      const same = (t: OpenTarget) => t.name === from.name;
      const next = nextAfter(openOrder(requestsOf([...store.getState().sessions.values()]), store.getState().asks ?? []).filter(same), from, lastOrder.current.filter(same));
      replaceRoute(next ?? (from.name === 'ask' ? { name: 'rigs' } : { name: 'sessions' }));
    };
    const routine = routineAlert(mobile.routines);
    const why = copy.home.settings;
    const settingsWhy = [...(passkeyDot ? [why.passkey] : []), ...(routine ? [routine === 'waits' ? why.routineWaits : why.routineFailed] : [])];
    const shell: ShellLink = { pc: pcName, look: lookOf(mobile.fresh, !!mobile.syncedAt, link.reach()), reach: link.reach(), since: clock(mobile.syncedAt), retry, settingsWhy };
    // Each badge on the tab that holds what it counts. A decision counts where it is answered: in its thread, on a PC that takes
    // `task.answer` (#40 D2).
    const decisions = decisionsOf(mobile.daemon?.taskAnswer ? mobile.tasks.values() : []);
    const openRigCounts = mobile.daemon?.missions ? openRigBadge(mobile, missions?.getState() ?? null) : null;
    const badges = { sessions: badgeOf(waitingCount(mobile.sessions, decisions, openRigCounts?.sessions)), rigs: openRigCounts?.count == null ? rigsBadge(mobile.asks ?? []) : badgeOf(openRigCounts.count) };
    const sessions = <Home store={store} />;
    // The Rigs tab once the PC sends its rigs (`daemon.rigs`, m4-rigs.html); before, it says the PC does not.
    const rigsOn = !!mobile.daemon?.rigs && rigs !== null;
    // « OpenRig » of a PC that sends its missions (rework of 2027-01-01): the board and the teams; an older one keeps its rigs.
    const openRig = (inPane = false) => (mobile.daemon?.missions && rigs && missions
      ? <OpenRig route={route} missions={missions} rigs={rigs} store={store} storage={storage} onReconnect={retry} inPane={inPane} /> : null);
    const rigsList = openRig(true) ?? oldRigs();
    function oldRigs() { return rigsOn ? <RigsList rigs={rigs!} store={store} /> : <Rigs store={store} />; }
    const rigsDetail = (() => {
      if (!rigsOn) return null;
      if (route.name === 'rig') return <RigView key={route.rig} rig={route.rig} rigs={rigs} store={store} />;
      if (route.name === 'kernel') return <KernelView rigs={rigs} store={store} />;
      if (route.name === 'max') return <Max key={route.goalId ?? ''} goalId={route.goalId} rigs={rigs} store={store} />;
      return null;
    })();
    const overRigs = route.name === 'rig' || route.name === 'kernel' || route.name === 'max';
    // Réglages and its pages; « Routines » is one of them, at its own address.
    const settings = <SettingsScreen store={store} fetchImpl={fetchImpl} login={login} relay={relay} pinned={pinned} linkState={state} build={build} onSignOut={signOut}
      section={route.name === 'routines' ? 'routines' : route.name === 'connection' ? route.section : undefined} routine={route.name === 'routines' ? route.routine : undefined} />;
    // A wide screen keeps the list on the left and opens what it lists on the right (m0-socle.html, §2), the rail on its left.
    if (wide) {
      const content = (() => {
        switch (route.name) {
          // An OpenRig ask beside the Rigs tab's list (#40 D1), a session's request beside Agents (D6).
          case 'ask': return openRig() ?? <Split list={rigsList} detail={<AskDetail key={route.id} store={store} id={route.id} onDone={moveOn({ name: 'ask', id: route.id })} />} />;
          case 'request': return <Split tab="sessions" list={sessions} detail={<RequestDetail key={route.sessionId} store={store} sessionId={route.sessionId} requestKey={route.key} onReconnect={retry} onSettled={moveOn({ name: 'request', sessionId: route.sessionId, key: route.key })} keys />} />;
          case 'sessions': return <Split tab="sessions" list={sessions} detail={<SplitEmpty {...copy.split.agent} />} />;
          case 'thread': return <Split tab="sessions" list={sessions} detail={<Thread key={route.sessionId} store={store} sessionId={route.sessionId} storage={storage} onReconnect={retry} />} />;
          // « Nouvelle session » opens beside the list, like a session (Q82, validated by the user 2026-11-11).
          case 'launch': return <Split tab="sessions" list={sessions} detail={<NewSession store={store} storage={storage} />} />;
          // Upright, the terminal folds the list and takes the whole width (t-tablette.html §3, Q93).
          case 'terminal': return <Split tab="sessions" fold list={sessions} detail={<Terminal key={route.sessionId} store={store} link={link} sessionId={route.sessionId} storage={storage} />} />;
          case 'rigs': case 'teams': case 'mission': return openRig() ?? <Split list={rigsList} detail={<EmptyPane icon="rigs" {...copy.rigs.pane} />} />;
          // Upright, a rig takes the whole width too: beside the list its columns would be too narrow to read.
          case 'rig': case 'kernel': case 'max': return <Split fold={rigsDetail !== null} list={rigsList} detail={rigsDetail ?? <EmptyPane icon="rigs" {...copy.rigs.pane} />} />;
          case 'atelier': return <Atelier store={store} pairs={pairs} sessionId={route.sessionId} requestKey={route.requestKey} storage={storage} onReconnect={retry} />;
          case 'connection': case 'routines': return settings;
        }
      })();
      return (
        <ShellProvider value={shell}>
          {content}
          <Rail route={route} active={tab ?? 'settings'} badges={badges} />
        </ShellProvider>
      );
    }
    // A phone: the tabs under their first screens; what opens over one (a thread, a request, a rig, Réglages) takes the whole
    // height and brings its own way back.
    const framed = (body: ReactNode, bar = isRoot(route)) => (
      <ShellProvider value={shell}>
        {body}
        {bar && <TabBar route={route} active={tab} badges={badges} />}
      </ShellProvider>
    );
    // A rig's address, on a PC that answered without its rigs: the tab itself, which says so.
    if (overRigs && !rigsOn && mobile.fresh) return <Redirect to={{ name: 'rigs' }}>{framed(rigsList, true)}</Redirect>;
    switch (route.name) {
      case 'sessions': return framed(sessions);
      case 'atelier': return framed(<Atelier store={store} pairs={pairs} storage={storage} onReconnect={retry} />);
      case 'rigs': case 'teams': return framed(openRig() ?? oldRigs());
      case 'mission': return framed(mobile.daemon?.missions && missions ? <Mission key={route.id} id={route.id} {...(route.tab ? { tab: route.tab } : {})} missions={missions} store={store} /> : oldRigs());
      case 'rig': case 'kernel': case 'max': return rigsDetail ? framed(rigsDetail) : framed(openRig() ?? oldRigs(), true);
      case 'connection': case 'routines': return framed(settings);
      case 'thread': return framed(<Thread key={route.sessionId} store={store} sessionId={route.sessionId} storage={storage} onReconnect={retry} />);
      case 'terminal': return framed(<Terminal key={route.sessionId} store={store} link={link} sessionId={route.sessionId} storage={storage} />);
      // Keyed by the session only: a request replaced in place rewrites the address, and must not start the screen over.
      case 'ask': return framed(<AskDetail key={route.id} store={store} id={route.id} />);
      // Full screen, over the tabs (m2-sessions.html §9).
      case 'launch': return <ShellProvider value={shell}><NewSession store={store} storage={storage} /></ShellProvider>;
      case 'request': return framed(<RequestDetail key={route.sessionId} store={store} sessionId={route.sessionId} requestKey={route.key} onReconnect={retry} />);
    }
  })();

  return (
    <UiCopyProvider copy={copyFor(lang).ui}>
    <MockupsProvider link={link} store={store} missions={missions}>
    <div className="app flex flex-col" data-route={route.name}>
      {forgetNote && state !== 'ready' && <p role="status" className="mx-4 my-3 text-body text-muted">{copy.forget.pending}</p>}
      {screen}
      {kind === 'route' && <MockupOverlays storage={storage} />}
      {updates && waiting && waiting.fingerprint !== later && (
        <Update next={waiting} current={build} onLater={() => setLater(waiting.fingerprint)} onApply={() => updates.accept()} />
      )}
    </div>
    </MockupsProvider>
    </UiCopyProvider>
  );
}
