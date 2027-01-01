import { useEffect, useRef, useState, type ReactNode } from 'react';
import { copy } from '../copy';
import { goBack, navigate, replaceRoute, type Route } from '../router';
import { AskDetail } from '../screens/cards/AskDetail';
import { ChannelStrip } from '../screens/rigs/Requests';
import { Stopped } from '../screens/rigs/RigsList';
import { Thread } from '../screens/Thread';
import { hostName, LinkStrip, PageBody, useShell } from '../shell/Shell';
import { REQUEST_KEY, useMissions, type MissionsStore } from '../state/missions';
import type { RigsStore } from '../state/rigs';
import { useMobile, type MobileState, type MobileStore } from '../state/store';
import { iconButtonClass } from '../ui/Button';
import { Icon } from '../ui/icons';
import { kitButtonClass } from '../ui/kit/Controls';
import { Segmented } from '../ui/Segmented';
import { useWide } from '../ui/layout';
import { useNow } from '../useNow';
import { PhoneBoard, WideBoard, type BoardProps } from './Board';
import { Mission } from './Mission';
import { afterAnswers, boardColumns, countedSessions, looseAsks, mineCount, settledAs } from './model';
import { Teams } from './Teams';
import { RequestSheet } from './Write';

const M = copy.missions;
/** How long « Demande envoyée » stays. */
const SENT_MS = 8_000;

/** What OpenRig's tab counts: the board's « À toi » once this link gave it, else (`count` null) what OpenRig asks; and the sessions whose
 *  wait is among them. */
export function openRigBadge(state: MobileState, missions: ReturnType<MissionsStore['getState']> | null): { count: number | null; sessions: ReadonlySet<string> } {
  const asks = openAsks(state);
  if (!missions?.live || !missions.board) return { count: null, sessions: countedSessions([], asks, state.sessions) };
  const cards = missions.board.cards.map(c => afterAnswers(c, state.asks ?? [], state.ops));
  return { count: mineCount(cards, asks), sessions: countedSessions(cards, asks, state.sessions) };
}
/** OpenRig's asks, but those this phone knows are settled. */
const openAsks = (state: MobileState) => (state.asks ?? []).filter(a => settledAs(a.id, state.ops) === null);

/** The tab's head: « Missions » or « Équipes », and « + » for a new request. */
function Head({ teams, onRequest }: { teams: boolean; onRequest: () => void }) {
  return (
    <header className="or-head">
      <h1 className="text-display font-[650] tracking-[-.02em]">{M.title}</h1>
      <Segmented name="openrig-view" legend={M.view.legend} fit value={teams ? 'teams' : 'missions'} onChange={v => replaceRoute({ name: v === 'teams' ? 'teams' : 'rigs' })}
        options={[{ value: 'missions', label: M.view.missions }, { value: 'teams', label: M.view.teams }]} />
      <button type="button" aria-haspopup="dialog" aria-label={M.request.open} title={M.request.open} onClick={onRequest} className={iconButtonClass({ variant: 'primary', round: true })}><Icon name="plus" className="size-6" stroke={1.8} /></button>
    </header>
  );
}

const Note = ({ title, body, children, alert = false }: { title?: string; body?: string | undefined; children?: ReactNode; alert?: boolean }) => (
  <div role={alert ? 'alert' : 'status'} className="flex flex-col gap-0.5 rounded-card border border-line bg-surface px-4 py-3 text-body">
    {title && <b className="font-semibold">{title}</b>}{body && <span className="text-muted">{body}</span>}{children}
  </div>
);

/** What keeps the board from being whole or from being now, above it. */
function Notes({ missions, rigs, store }: { missions: MissionsStore; rigs: RigsStore; store: MobileStore }) {
  const m = useMissions(missions);
  const state = useMobile(store);
  const { pc, look } = useShell();
  const act = m.acts[REQUEST_KEY];
  const sent = act?.phase === 'done';
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => missions.dismiss(REQUEST_KEY), SENT_MS);
    return () => clearTimeout(t);
  }, [sent, missions]);
  if (look === 'offline' || look === 'loading') return null;
  const S = M.states;
  const openrig = m.live ? m.board?.openrig : undefined;
  return (
    <>
      {sent && <p role="status" className="text-body text-ok">{M.request.sent}</p>}
      {m.failed && <Note alert title={S.failed.title}><button type="button" onClick={() => missions.retry()} className={kitButtonClass({ className: 'mt-2 min-h-11 self-start' })}>{S.failed.retry}</button></Note>}
      {m.loading && !m.board && <p role="status" className="text-body text-muted">{M.loading}</p>}
      {openrig === 'absent' && <Note title={S.absent.title} body={S.absent.body(hostName(pc))} />}
      {openrig === 'unreachable' && <Note alert title={S.unreachable.title} body={m.board?.cards.length ? S.unreachable.body : undefined} />}
      {openrig === 'stopped' && (state.daemon?.rigs
        ? <div className="flex w-full max-w-[480px] flex-col gap-3 self-center"><Stopped state={null} rigs={rigs} store={store} pc={hostName(pc)} /></div>
        : <Note title={S.stopped.title} body={S.stopped.body} />)}
      {openrig === 'stopped' && !!m.board?.cards.length && <p className="text-small font-semibold text-muted">{S.stopped.last}</p>}
      {openrig === 'ok' && m.board?.partial && <p role="note" className="text-small text-attention">{M.partial}</p>}
      {/* Why what OpenRig asks may be missing, once OpenRig itself answers. */}
      {openrig === 'ok' && <ChannelStrip state={state} machine={state.daemon?.name ?? ''} />}
    </>
  );
}

/** The panel over the board: it takes the focus, Escape closes it, and the focus then goes back to the card it came from. */
function Panel({ label, onClose, children }: { label: string | undefined; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.focus({ preventScroll: true });
    return () => { if (before?.isConnected && (document.activeElement === document.body || !document.activeElement)) before.focus({ preventScroll: true }); };
  }, []);
  return (
    <aside ref={box} className="or-side outline-none" tabIndex={-1} aria-label={label}
      // A sheet opened from the panel is drawn elsewhere, and its Escape is its own.
      onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented && box.current?.contains(e.target as Node)) onClose(); }}>
      {children}
    </aside>
  );
}

/** What a tablet opens over the board or the teams: a mission, an agent's session in its place, an ask no mission carries. */
function Side({ route, missions, store, storage, onReconnect }: { route: Route; missions: MissionsStore; store: MobileStore; storage?: Storage | undefined; onReconnect: () => void }): ReactNode {
  if (route.name === 'mission' && !route.sessionId) return <Mission key={route.id} id={route.id} {...(route.tab ? { tab: route.tab } : {})} missions={missions} store={store} />;
  if (route.name === 'ask') return <AskDetail key={route.id} store={store} id={route.id} />;
  if ((route.name === 'mission' || route.name === 'teams') && route.sessionId) {
    const back: Route | null = route.name === 'mission' ? { name: 'mission', id: route.id, tab: 'agents' } : null;
    return <Thread key={route.sessionId} store={store} sessionId={route.sessionId} {...(storage ? { storage } : {})} onReconnect={onReconnect}
      panel={{ inline: true, ...(back ? { back } : {}), onClose: () => goBack(route.name === 'mission' ? { name: 'rigs' } : { name: 'teams' }) }} />;
  }
  return null;
}

/**
 * « OpenRig » of a PC that sends its missions (rework of 2027-01-01): the board first, then the teams. On a tablet both keep the whole
 * width and what is opened floats on their right; on a phone a mission takes the whole height (`App`). `inPane`: the teams as the list
 * beside a rig's own view.
 */
export function OpenRig({ route, missions, rigs, store, storage, onReconnect, inPane = false }: {
  route: Route; missions: MissionsStore; rigs: RigsStore; store: MobileStore; storage?: Storage | undefined; onReconnect: () => void; inPane?: boolean;
}) {
  const state = useMobile(store);
  const m = useMissions(missions);
  const now = useNow();
  const wide = useWide();
  const [asking, setAsking] = useState(false);
  useEffect(() => { missions.follow(); }, [missions]);
  const teams = inPane || route.name === 'teams';
  const asks = openAsks(state);
  const cards = (m.board?.cards ?? []).map(c => afterAnswers(c, state.asks ?? [], state.ops));
  const board: BoardProps = {
    columns: boardColumns(cards, asks), loose: looseAsks(asks, cards), now, stale: !state.fresh || (m.live && m.board?.openrig !== 'ok'),
    selected: route.name === 'mission' || route.name === 'ask' ? route.id : null
  };
  // Before any board the columns would all say zero; OpenRig absent has none.
  const shown = (m.board !== null || board.loose.length > 0) && !(m.live && m.board?.openrig === 'absent' && !board.loose.length);
  const live = state.fresh && !!state.daemon?.missions;
  const sheet = asking && <RequestSheet missions={missions} live={live} onClose={() => setAsking(false)} />;
  const head = <Head teams={teams} onRequest={() => setAsking(true)} />;
  const list = <Teams rigs={rigs} store={store} board={m.board} selected={route.name === 'teams' ? route.sessionId : undefined}
    session={id => (wide && !inPane ? { name: 'teams', sessionId: id } : { name: 'thread', sessionId: id })} />;
  const notes = <Notes missions={missions} rigs={rigs} store={store} />;

  if (!wide || inPane) {
    return <><div className={inPane ? 'flex-none px-4' : 'flex-none'}>{head}</div><PageBody root className={teams ? '' : 'flex flex-col gap-3'}>{teams ? list : <>{notes}{shown && <PhoneBoard {...board} />}</>}</PageBody>{sheet}</>;
  }
  const open = route.name === 'mission' || route.name === 'ask' || (route.name === 'teams' && !!route.sessionId);
  return (
    <div className="or-wide" data-open={open ? '' : undefined}>
      {head}
      <div className="or-notes flex flex-none flex-col gap-2.5 pb-2.5 empty:hidden"><LinkStrip />{!teams && notes}</div>
      {teams ? <div className="or-teams" data-tab-scroll="">{list}</div> : shown ? <WideBoard {...board} /> : <div className="flex-1" />}
      {open && (
        <Panel key={route.name === 'teams' ? route.sessionId : route.id} label={route.name === 'mission' ? M.detail.label : undefined} onClose={() => navigate(route.name === 'teams' ? { name: 'teams' } : { name: 'rigs' })}>
          <Side route={route} missions={missions} store={store} storage={storage} onReconnect={onReconnect} />
        </Panel>
      )}
      {sheet}
    </div>
  );
}
