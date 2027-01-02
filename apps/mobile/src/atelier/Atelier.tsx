import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { PhonePairLink, PhoneSession } from '@ledge/protocol';
import { clock } from '../clock';
import { copy } from '../copy';
import { NoAgents } from '../agents/Home';
import { decisionsOf, homeGroups } from '../agents/groups';
import { closingHere } from '../model/sessionEnd';
import { navigate, replaceRoute } from '../router';
import { RequestDetail } from '../screens/RequestDetail';
import { SessionActions } from '../screens/SessionHead';
import { Thread } from '../screens/Thread';
import { LinkStrip, PageHead, TabPage, useShell } from '../shell/Shell';
import { pairKey, usePairs, type PairsStore } from '../state/pairs';
import { useMobile, type MobileStore } from '../state/store';
import { Sheet } from '../ui/Dialog';
import { useWide } from '../ui/layout';
import { useNow } from '../useNow';
import { heirOf } from './heir';
import { mapOf, type MapModel } from './map';
import { Pair, TaskSheet, type PairView, type Who } from './Pair';
import { columnsOf, Counts, forgetPlaces, textScale, Zone } from './Zone';

/** The narrowest map whose head has its counts beside its title. */
const COUNTS_MIN = 520;
const widthOf = (board: HTMLElement): number => board.clientWidth || globalThis.innerWidth;
/** How far the map was scrolled, for each width it was drawn at: a chat closed gives it back where it was. A scroll told
 *  before the map is drawn again at a new width belongs to neither. */
const scrolled = new Map<number, number>();
/** For the tests: the map as if the page had just loaded. */
export const forgetMap = (): void => { scrolled.clear(); forgetPlaces(); };

/** The pair with its two agents as they are now: one relieved since gives way to its heir, under its name of the day. */
function followed(p: PairView, sessions: ReadonlyMap<string, PhoneSession>): PairView {
  const now = ({ id, name }: Who): Who => { const heir = heirOf(sessions, id); return { id: heir, name: sessions.get(heir)?.name ?? name }; };
  const a = now(p.a), b = now(p.b);
  // One that took over from the other leaves no pair: the PC says so.
  return a.id === b.id ? p : { ...p, a, b };
}

function CountsLine({ counts }: { counts: MapModel['counts'] }) {
  const C = copy.pairs.counts;
  return (
    <p data-testid="atelier-counts" className="flex flex-wrap gap-x-[18px] text-body text-muted">
      <span><b className="text-info">{counts.working}</b> {C.working}</span>{' '}
      <span><b className={counts.waiting ? 'text-attention' : 'text-fg'}>{counts.waiting}</b> {C.waiting(counts.waiting)}</span>{' '}
      <span><b>{counts.free}</b> {C.free(counts.free)}</span>
    </p>
  );
}

/** What is open beside the map on a tablet: it takes the focus, Escape closes it, and the focus then goes back where it was. */
function Side({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.focus({ preventScroll: true });
    return () => { if (before?.isConnected && (document.activeElement === document.body || !document.activeElement)) before.focus({ preventScroll: true }); };
  }, []);
  return (
    <aside ref={box} aria-label={label} tabIndex={-1} className="map-side"
      // A sheet opened from the panel is drawn elsewhere, and its Escape is its own.
      onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented && box.current?.contains(e.target as Node)) onClose(); }}>
      {children}
    </aside>
  );
}

/**
 * The Atelier: every agent of the PC on a map, by project, and the links between those who write or give work to each other. A tap on an
 * agent opens its chat, on a link the exchange of the two: over the map on a phone, beside it on a tablet.
 */
export function Atelier({ store, pairs, sessionId, requestKey, storage, onReconnect }: {
  store: MobileStore; pairs: PairsStore | null;
  /** Its chat is open beside the map (a tablet; a phone shows it alone, App.tsx). */ sessionId?: string | undefined;
  /** One of its requests, in place of its chat. */ requestKey?: string | undefined;
  storage?: Storage | undefined; onReconnect?: (() => void) | undefined;
}) {
  const state = useMobile(store), { links, partial, details } = usePairs(pairs);
  const now = useNow(), wide = useWide(), { look } = useShell(), titleId = useId();
  const [opened, setPair] = useState<PairView | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const board = useRef<HTMLElement>(null);
  const [{ width, scale }, setSize] = useState({ width: 0, scale: 1 });
  useEffect(() => { pairs?.watch(); }, [pairs]);

  const sessions = [...state.sessions.values()], offline = !state.fresh;
  const kept = state.daemon?.sessionOrder && state.daemon.atelier ? { projects: state.projects, order: state.sessionOrder ?? {} } : null;
  const decisions = decisionsOf(state.daemon?.taskAnswer ? state.tasks.values() : []);
  const map = mapOf(homeGroups(sessions, { now, projects: state.projects, kept, decisions }), links ?? []);
  const empty = look === 'loading' || sessions.length === 0;
  const shown = sessionId ? state.sessions.get(sessionId) : undefined;
  const pair = opened && followed(opened, state.sessions);
  const open = !!sessionId || (wide && !!pair);

  useLayoutEffect(() => {
    const el = board.current;
    if (!el) return;
    const measure = () => { const width = widthOf(el), scale = textScale(); setSize(s => (s.width === width && s.scale === scale ? s : { width, scale })); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [empty]);
  // Drawn at this width before, the map goes back where it was; else what was tapped stays in sight.
  const focus = sessionId ? `[data-agent="${CSS.escape(sessionId)}"]` : pair ? `[data-pair="${CSS.escape(pairKey(pair.a.id, pair.b.id))}"]` : null;
  const aim = useRef(focus);
  aim.current = focus;
  useLayoutEffect(() => {
    const el = board.current;
    if (!el || !width) return;
    const at = scrolled.get(width);
    if (at !== undefined) el.scrollTop = at;
    // Where it starts is kept too: a map never scrolled says nothing of itself.
    else scrolled.set(width, el.scrollTop);
    if (open && aim.current) el.querySelector(aim.current)?.scrollIntoView?.({ block: 'nearest' });
  }, [width, open]);

  // Read for as long as the pair is open, a task over it included; a PC that no longer knows pairs closes it.
  const a = pair?.a.id, b = pair?.b.id;
  useEffect(() => (a !== undefined && b !== undefined ? pairs?.open(a, b) : undefined), [pairs, a, b]);
  const unread = state.fresh && !state.daemon?.pairs;
  useEffect(() => { if (unread) setPair(null); }, [unread]);
  // One thing is open beside the map at a time.
  useEffect(() => { if (sessionId) setPair(null); }, [sessionId]);
  const closeChat = () => navigate({ name: 'atelier' });
  const closePair = () => setPair(null);
  const nameOf = (id: string) => state.sessions.get(id)?.name ?? copy.pairs.pair.someone;
  const openPair = (l: PhonePairLink) => {
    if (sessionId) replaceRoute({ name: 'atelier' });
    setPair({ a: { id: l.a, name: nameOf(l.a) }, b: { id: l.b, name: nameOf(l.b) }, tab: l.n === 0 && l.open > 0 ? 'tasks' : 'messages', task: null });
  };

  if (empty) return <TabPage title={copy.pairs.title}><NoAgents /></TabPage>;

  const { columns, inner, unit } = columnsOf(width, map.zones.length, scale);
  const pressedSession = pressed ? state.sessions.get(pressed) : undefined;
  // The counts stand beside the title while there is room for both, else under it.
  const beside = wide && width >= COUNTS_MIN * scale;
  const closing = new Set(sessions.filter(s => closingHere(s, state.ops, now)).map(s => s.id));
  const first = opened ? pairKey(opened.a.id, opened.b.id) : '', asked = pair ? details[pairKey(pair.a.id, pair.b.id)] : undefined;
  // What was read before one of them was relieved stays while the heir's is asked.
  const before = details[first]?.data, read = asked?.data || !before ? asked : { loading: true, ...asked, data: before };
  const task = pair?.task ? read?.data?.tasks.find(t => t.id === pair.task) : undefined;
  const exchange = pair && !sessionId && (
    <Pair key={first} pairs={pairs} view={pair} read={read} nameOf={id => state.sessions.get(id)?.name} offline={offline} titleId={titleId} onClose={closePair}
      onTab={tab => setPair(p => p && { ...p, tab })} onTask={id => setPair(p => p && { ...p, task: id })} />
  );
  return (
    <div className="map-page">
      <div className="map-main">
        <PageHead title={copy.pairs.title} words={offline && state.syncedAt ? copy.link.lastKnownAt(clock(state.syncedAt)) : undefined} actions={beside ? <CountsLine counts={map.counts} /> : undefined} />
        {!beside && <div className="flex-none pb-3"><CountsLine counts={map.counts} /></div>}
        {look === 'offline' && <div className="flex-none pb-3"><LinkStrip /></div>}
        <main ref={board} data-tab-scroll="" style={{ '--u': `${unit}px` } as CSSProperties} className="map-board bleed" onScroll={e => { if (widthOf(e.currentTarget) === width) scrolled.set(width, e.currentTarget.scrollTop); }}>
          {width > 0 && (
            <div className="map-columns">
              {Array.from({ length: columns }, (_, c) => (
                <div key={c}>
                  {map.zones.filter((_, i) => i % columns === c).map(z => (
                    <Zone key={z.group.id} zone={z} width={inner} unit={unit} now={now} offline={offline} selected={sessionId ?? null} closing={closing} onPress={(s: PhoneSession) => setPressed(s.id)} onLink={openPair} />
                  ))}
                </div>
              ))}
            </div>
          )}
          {map.across.length > 0 && (
            <div className="map-across">
              <h2 id={`${titleId}-across`}>{copy.pairs.across}</h2>
              <ul aria-labelledby={`${titleId}-across`}>
                {map.across.map(l => (
                  <li key={`${l.a} ${l.b}`}>
                    <button type="button" data-pair={`${l.a}|${l.b}`} aria-label={copy.pairs.link(nameOf(l.a), nameOf(l.b), l.n, l.open)} onClick={() => openPair(l)}>
                      <b>{copy.pairs.pair.title(nameOf(l.a), nameOf(l.b))}</b><Counts link={l} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {partial && <p className="px-2 pt-3 text-small text-muted">{copy.pairs.partial}</p>}
        </main>
      </div>
      {sessionId && (
        <Side key={sessionId} label={copy.atelier.session(shown?.name ?? '')} onClose={closeChat}>
          {requestKey
            ? <RequestDetail key={`${sessionId}:request`} store={store} sessionId={sessionId} requestKey={requestKey} onReconnect={onReconnect}
                panel={{ onBack: () => replaceRoute({ name: 'atelier', sessionId }), onClose: closeChat }} />
            : <Thread key={sessionId} store={store} sessionId={sessionId} {...(storage ? { storage } : {})} {...(onReconnect ? { onReconnect } : {})} panel={{ onClose: closeChat }} />}
        </Side>
      )}
      {wide && pair && exchange && <Side key={first} label={copy.pairs.pair.label(pair.a.name, pair.b.name)} onClose={closePair}><div className="map-pair">{exchange}</div></Side>}
      {/* On a phone the task takes the exchange's place, and gives it back: two sheets never stand one on the other. */}
      {!wide && exchange && !task && <Sheet labelledBy={titleId} onClose={closePair}><div className="map-pair">{exchange}</div></Sheet>}
      {task && <TaskSheet task={task} onClose={() => setPair(p => p && { ...p, task: null })} onChat={closePair} />}
      {pressedSession && <SessionActions store={store} session={pressedSession} onDone={() => setPressed(null)} />}
    </div>
  );
}
