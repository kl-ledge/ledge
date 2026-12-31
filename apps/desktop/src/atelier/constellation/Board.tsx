import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FocusEvent, type JSX, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Project, Projects, Session, SessionLink, Task } from '@ledge/protocol';
import { mascotOf, packProps, packWears, usePack } from '@ledge/ui/pack';
import { ZOOM_MIN } from '@ledge/ui/atelier/zoom';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { ProjectMark } from '../../fleet/ProjectMark';
import { useI18n, type Messages } from '../../i18n/lang';
import { useMotionPreferences } from '../../motionPreferences';
import { activeCount } from '../../nav/agents';
import { elementOf, useScreenKeys } from '../../nav/screenKeys';
import type { ContextMenuState } from '../../manage/useContextMenu';
import type { SessionActions } from '../../manage/useSessionActions';
import { openClick, type NavAction, type NavState } from '../../nav/state';
import { useGrouping } from '../../openrig/grouping';
import { ProjectSwatch } from '../../projects/ProjectSwatch';
import type { SessionView } from '../../session/prefs';
import { cls } from '../../shell/cls';
import { useTheme } from '../../shell/theme';
import { isRecord, readJson, writeJson } from '../../state/storage';
import { folderOf, type Filing } from '../filing';
import { sceneOf } from '../layout';
import { LedgeDesk } from '../LedgeDesk';
import { useMessageClock } from '../MessageLayer';
import { recipientsOf } from '../peer';
import { ChatPopup } from './ChatPopup';
import { AgentNode, type AgentApi } from './AgentNode';
import { Counters } from './Counters';
import { detailAt, labelsOf } from './labels';
import { LinkLayer, lineSeats, type CountApi, type LinkEnd } from './LinkLayer';
import type { BoardLink } from './links';
import { badgeOf, countedIn, drawnOf, minutesSince, tallyOf, type BoardAgent, type Count } from './model';
import { radiusOf } from './moons';
import { useBoardMotion } from './motion/useBoardMotion';
import { PairPopup } from './PairPopup';
import type { Spot } from './place';
import { NO_LINES, SpeechLayer } from './SpeechLayer';
import { tasksBetween, tasksHeld } from './tasks';
import type { RenderChat, RenderPair } from './types';
import { followPress, useAgentDrag } from './useAgentDrag';
import { usePopup, usePopupReading } from './usePopup';
import { useBoardModel, type PlacedZone } from './useBoardModel';
import { FAR, labelScale, useCamera, type Box, type CameraApi } from './useCamera';
import { Zone, ZoneGround } from './Zone';

export interface BoardProps {
  nav: NavState; dispatch: (a: NavAction) => void;
  sessions: readonly Session[]; projects: Projects | null; order: readonly Session[];
  projectIdOf: (s: Session) => string | null;
  /** Filing an agent in a project: the zones take it, and so do the sidebar's projects. */
  filing: Filing;
  /** The session menu and its keys (E, Suppr, F2, T): end, archive, resume and delete with their confirmation. */
  actions: SessionActions;
  /** The session menu's state, shared with the session page (the shell renders the menu). */
  menu: ContextMenuState;
  /** More buttons at the end of the zoom bar. */
  tools?: ReactNode;
  /** The tasks the daemon knows. */
  tasks?: readonly Task[];
  /** The local daemon takes a broadcast: each zone's menu offers to write to its project. */
  broadcast?: boolean;
  /** OpenRig's open requests (#40 D1): Ledge's desk gives their number, a click opens the Rigs view on them. */
  requests?: number; onRequests?(): void;
  /** Where the bar over the board shows its counters; null while there is none. */
  counters?: HTMLElement | null;
  /** The day's exchanges, every machine's; null while none came. */
  links: readonly SessionLink[] | null;
  /** Draws a session's page in the popup. A new function draws it again: keep the same one while nothing it reads changed. */
  renderChat: RenderChat;
  /** Draws an exchange in the popup; the same rule. */
  renderPair: RenderPair;
  /** « Ouvrir dans un onglet »: the session's page, on the view the popup shows; beside when `where` says so. */
  onOpenTab(o: { session: Session; helper?: string; view: SessionView; where?: 'right' }): void;
  /** Whether a session's own screen can be shown here: without one, its chat opens on its thread. */
  canShowScreen(s: Session): boolean;
  /** The fleet's machines: the agents of one that comes, or goes, neither arrive nor leave. */
  machines: readonly { id: string; ready: boolean }[];
  /** The archived sessions: a relay is followed through them. */
  archived?: readonly Session[];
}

/** Where the zones moved by hand stand, on this machine. */
const ZONES_KEY = 'desktop.atelier.zones';
function loadZones(): Record<string, Spot> {
  const saved = readJson(ZONES_KEY);
  if (!isRecord(saved)) return {};
  return Object.fromEntries(Object.entries(saved).flatMap(([key, v]) =>
    (isRecord(v) && Number.isFinite(v.x) && Number.isFinite(v.y) ? [[key, { x: v.x as number, y: v.y as number }]] : [])));
}
const NONE: readonly Session[] = [];
const NO_TASKS: readonly Task[] = [];
/** A mascot is wider than its circle: the lines stop further from it. */
const PET_ROOM = 24;

/** The pointer's time to go from an agent to one of the counts only it shows. */
const REACH_MS = 400;

/** What an agent does, in words, when it is not the tag's to say. */
function lineOf({ state, doing, scripts, session }: BoardAgent, now: number, t: Messages): string | null {
  if (scripts[0]) return t.board.script(minutesSince(scripts[0].since, now));
  if (state === 'work') return doing ?? t.board.state.work;
  if (state === 'free') return t.board.free(minutesSince(session.lastActivityAt, now));
  return state === 'starting' || state === 'offline' ? t.board.state[state] : null;
}

/**
 * The Atelier as a constellation (docs/superpowers/specs/2026-12-30-atelier-constellation-design.md): a zone per project, the
 * agents in circles around the one who talks most, the day's exchanges between them. The camera moves the whole world by its
 * transform; what is chosen, hovered or carried is the only state here.
 */
export function Board({ nav, dispatch, sessions, archived = NONE, projects, order, projectIdOf, filing, actions, menu, tools, tasks = NO_TASKS, broadcast = false, requests = 0, onRequests, counters = null, links, renderChat, renderPair, onOpenTab, canShowScreen, machines }: BoardProps): JSX.Element {
  const { t } = useI18n();
  const { reduced } = useMotionPreferences();
  const filter = nav.place.kind === 'settings' ? nav.place.back.project : nav.place.project;
  const grouping = useGrouping();
  const scene = useMemo(() => sceneOf(order, projects, projectIdOf, filter, grouping === 'rigs'), [order, projects, projectIdOf, filter, grouping]);

  const read = usePopupReading({ sessions, archived, projects, projectIdOf, filter, byRig: grouping === 'rigs', machines });
  const { reading, held } = read;

  const [kept, setKept] = useState(loadZones);
  const { zones, lines, world, now } = useBoardModel({ scene, sessions, archived, projects, projectIdOf, helpers: nav.helpers, links, tasks, held, byRig: grouping === 'rigs', kept, whole: filter === 'all' });
  const cam = useCamera(world);

  const [hoveredId, setHovered] = useState<string | null>(null);
  /** The agent the keyboard is on. */
  const [focusedId, setFocused] = useState<string | null>(null);
  /** The line whose count the keyboard is on, by its seats. */
  const [reached, setReached] = useState<string | null>(null);
  /** The agent the keys act on: the last one reached or clicked. */
  const [chosenId, setChosen] = useState<string | null>(null);
  /** The bar's counter pressed: its agents alone stay lit. */
  const [counted, setCounted] = useState<Count | null>(null);
  /** The keys of the lines a message travels on. */
  const [flying, setFlying] = useState<ReadonlySet<string>>(NO_LINES);
  const clock = useMessageClock(sessions, cam.view);

  const walk = useMemo(() => zones.flatMap(z => z.agents.map(({ agent, slot }) => ({ agent, zone: z, at: { x: z.box.x + slot.x, y: z.box.y + slot.y } }))), [zones]);
  const byId = useMemo(() => new Map(walk.map(w => [w.agent.session.id, w])), [walk]);

  // A relay gives a seat to another session: what was chosen, read or pointed at is then that one.
  const drawn = useMemo(() => drawnOf(zones.map(z => z.zone)), [zones]);
  const shownOf = (id: string | null) => (id === null ? null : drawn.get(id) ?? null);
  const hovered = shownOf(hoveredId), focused = shownOf(focusedId), chosen = shownOf(chosenId);
  // Kept under the new name, for the day the first session of the seat is deleted.
  useEffect(() => {
    const next = (id: string | null) => (id === null ? null : drawn.get(id) ?? id);
    setHovered(next);
    setFocused(next);
    setChosen(next);
  }, [drawn]);

  /** The zone under a point of the window, the one drawn last first. */
  const zoneAt = (client: Spot): PlacedZone | undefined => {
    const { x, y } = cam.toBoard(client);
    return [...zones].reverse().find(({ box }) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h);
  };
  const { carried, press } = useAgentDrag({
    zoneAt(client, s) {
      const stage = cam.stageRef.current;
      const page = stage?.ownerDocument;
      // Nothing is there past the window's edge. jsdom has no such method: every point is then the stage's.
      const on = page && 'elementFromPoint' in page ? page.elementFromPoint(client.x, client.y) : stage;
      // Outside the stage, whose zones go on unseen, a project of the sidebar takes it too.
      const zone = on && stage?.contains(on) ? zoneAt(client)?.zone : null;
      const project = zone === null ? on?.closest<HTMLElement>('[data-project]')?.dataset.project : zone?.project && !zone.rig ? zone.key : undefined;
      return project !== undefined && projectIdOf(s) !== project && filing.canFile(s, project) ? project : null;
    },
    scale: () => cam.live().s,
    // Gone meanwhile, there is nobody to file.
    drop(s, zone) { const now = byId.get(shownOf(s.id) ?? '')?.agent.session; if (now) filing.file(now, zone); }
  });
  const { carry } = filing;
  const inHand = carried ? byId.get(shownOf(carried.id) ?? '')?.agent.session ?? null : null;
  useEffect(() => { carry(inHand, carried?.over); }, [carry, inHand, carried?.over]);
  useEffect(() => () => carry(null), [carry]);
  const dropZone = useRef<(() => void) | null>(null);
  useEffect(() => () => dropZone.current?.(), []);
  const moveZone = (key: string, box: Box, e: PointerEvent<HTMLElement>) => {
    if (cam.armed()) return;
    const before = kept;
    let next = kept;
    dropZone.current = followPress(e, {
      // The board must not fit itself again under the hand.
      start: () => cam.panBy(0, 0),
      move(dx, dy) {
        const { s } = cam.live();
        next = { ...before, [key]: { x: Math.round(box.x + dx / s), y: Math.round(box.y + dy / s) } };
        setKept(next);
      },
      end(dropped) { if (dropped) writeJson(ZONES_KEY, next); else setKept(before); }
    });
  };

  const seat = (id: string) => [...(cam.stageRef.current?.querySelectorAll<HTMLElement>('[data-agent]') ?? [])].find(el => el.dataset.agent === id);
  /** The zone of the agent under the pointer. */
  const hoveredIn = useRef<string | null>(null);
  const { view } = cam;
  const leaving = useRef<number>(undefined);
  // A pointer still over what another window shows tells nobody that it left.
  useEffect(() => () => { view.clearTimeout(leaving.current); setHovered(null); }, [view]);
  // Asked only when the agents or their places change.
  useLayoutEffect(() => {
    // An agent that changes zone is another element: the browser forgets that it was hovered, without a word.
    if (hovered !== null && byId.get(hovered)?.zone.zone.key !== hoveredIn.current) setHovered(null);
  }, [byId]);

  /** What holds the focus on the board, an agent or a count, and the agents it is about. */
  const holder = useRef<{ el: Element; agents: readonly string[] } | null>(null);
  const restoring = useRef(false);
  const refocus = (el: HTMLElement | null | undefined) => { restoring.current = true; el?.focus({ preventScroll: true }); restoring.current = false; };
  /** What held the focus may be gone, and the browser tells nobody. */
  const settleFocus = () => {
    const held = holder.current;
    if (!held) return;
    const agents = held.agents.map(id => drawn.get(id) ?? id);
    if (held.el.isConnected) { holder.current = { el: held.el, agents }; return; }
    holder.current = null;
    const stage = cam.stageRef.current, page = stage?.ownerDocument;
    const heir = agents.find(id => byId.has(id));
    const el = heir === undefined ? undefined : seat(heir);
    const lost = page?.activeElement === null || page?.activeElement === page?.body;
    // Lit only if the keyboard was there.
    const lit = focusedId !== null || reached !== null;
    setReached(null);
    setFocused(lost && lit && el && heir !== undefined ? heir : null);
    if (!lost) return;
    // The view stays where it is: the user went nowhere.
    refocus(el ?? stage);
  };
  // After every draw.
  useLayoutEffect(settleFocus);
  const popup = usePopup(read, { cam, drawn, seat, refocus });
  const { target, selected, pair } = popup;
  const { hold } = cam, busy = target !== null || carried !== null;
  useLayoutEffect(() => { hold(busy); }, [hold, busy]);

  /** The focus is on what is about these agents: the keys must not act on another one. */
  const chooseAmong = (ids: readonly string[]) => setChosen(now => (now !== null && ids.includes(drawn.get(now) ?? now) ? now : null));
  const blur = () => { holder.current = null; setFocused(null); setReached(null); };
  /** The lines whose count shows without any agent pointed at (`LinkLayer`). */
  const atRest = useRef<ReadonlySet<string>>(new Set());
  const point = (id: string | null) => {
    view.clearTimeout(leaving.current);
    // An envelope, that only this agent shows, would vanish before the pointer reaches it.
    if (id === null && hovered !== null && lines.some(l => (l.a === hovered || l.b === hovered) && !atRest.current.has(l.key))) {
      leaving.current = view.setTimeout(() => setHovered(null), REACH_MS);
      return;
    }
    hoveredIn.current = id === null ? null : byId.get(id)?.zone.zone.key ?? null;
    setHovered(id);
  };
  const toggle = (id: string, helper?: string) => { setChosen(id); popup.toggle(id, helper); };
  const live = {
    toggle,
    beside(id: string) { dispatch(openClick(id, { ctrlKey: true, metaKey: false })); },
    helper: toggle,
    menu(id: string, e: MouseEvent<HTMLElement>) {
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget, r = el.getBoundingClientRect();
      // The keyboard's menu key reports no point: the menu opens under the agent.
      const pointer = e.clientX !== 0 || e.clientY !== 0;
      menu.open(id, pointer ? { x: e.clientX, y: e.clientY } : { x: r.left, y: r.bottom + 4 }, el);
    },
    press(id: string, e: PointerEvent<HTMLElement>) { const s = byId.get(id)?.agent.session; if (s) press(s, e); },
    hover: point,
    focus(id: string, e: { target: Element }) {
      holder.current = { el: e.target, agents: [id] };
      if (restoring.current) { setChosen(id); return; }
      // A click focuses too: only the keyboard's focus lights the agent's lines and moves the view.
      if (!e.target.matches(':focus-visible')) return;
      setChosen(id);
      setFocused(id);
      const at = byId.get(id)?.at;
      if (at) cam.reveal(at);
    },
    blur,
    count: {
      hover(on: boolean) { if (on) view.clearTimeout(leaving.current); else point(null); },
      focus(line: BoardLink, spot: Spot, e: FocusEvent<HTMLElement>) {
        holder.current = { el: e.target, agents: [line.a, line.b] };
        chooseAmong([line.a, line.b]);
        if (!e.target.matches(':focus-visible')) return;
        setReached(lineSeats(line, ends) ?? null);
        cam.reveal(spot);
      },
      blur
    } satisfies CountApi
  } satisfies AgentApi & { count: CountApi };
  const latest = useRef(live);
  latest.current = live;
  const api = useRef<AgentApi>({
    toggle: id => latest.current.toggle(id), beside: id => latest.current.beside(id), helper: (id, h) => latest.current.helper(id, h), menu: (id, e) => latest.current.menu(id, e),
    press: (id, e) => latest.current.press(id, e), hover: id => latest.current.hover(id), focus: (id, e) => latest.current.focus(id, e), blur: () => latest.current.blur()
  }).current;
  const countApi = useRef<CountApi>({ hover: on => latest.current.count.hover(on), focus: (line, spot, e) => latest.current.count.focus(line, spot, e), blur: () => latest.current.count.blur() }).current;
  const recipients = useMemo(() => {
    const known = { sessions, projects, projectIdOf };
    return (s: Session) => recipientsOf(s, known);
  }, [sessions, projects, projectIdOf]);
  useScreenKeys(e => {
    const taken = popup.keys(e);
    if (taken !== undefined) return taken;
    const el = elementOf(e.target);
    if (cam.keys(e)) return true;
    if (el?.closest('[role=tablist],[role=menu]')) return false;
    const key = e.key.toLowerCase();
    const step = key === 'j' || key === 'arrowdown' ? 1 : key === 'k' || key === 'arrowup' ? -1 : 0;
    if (step !== 0) {
      if (walk.length === 0) return false;
      const i = walk.findIndex(w => w.agent.session.id === chosen);
      const next = walk[i < 0 ? (step > 0 ? 0 : walk.length - 1) : (i + step + walk.length) % walk.length]!;
      setChosen(next.agent.session.id);
      seat(next.agent.session.id)?.focus({ preventScroll: true });
      cam.reveal(next.at);
      return true;
    }
    const s = chosen === null ? undefined : byId.get(chosen)?.agent.session;
    if (!s) return false;
    if (key === 'e') { actions.request('archive', [s.id]); return true; }
    if (key === 'delete') { actions.request('delete', [s.id]); return true; }
    if (key === 'f2' && !s.offline) { menu.rename(s); return true; }
    if (key === 't') { menu.terminal(s); return true; }
    // A focused button or link keeps its own Entrée.
    if (e.key === 'Enter' && !el?.closest('button,a')) { toggle(s.id); return true; }
    return false;
  });

  // A session just launched or filed is brought into sight.
  const newcomer = filing.seated === null ? undefined : byId.get(filing.seated)?.at;
  const newX = newcomer?.x, newY = newcomer?.y;
  const { reveal } = cam;
  useEffect(() => { if (newX !== undefined && newY !== undefined) reveal({ x: newX, y: newY }); }, [newX, newY, reveal]);

  const pointed = carried ? null : [hovered, focused, selected].find(id => id !== null) ?? null;
  const friends = useMemo(() => new Set(pointed === null ? [] : [pointed, ...lines.flatMap(l => (l.a === pointed ? [l.b] : l.b === pointed ? [l.a] : []))]), [pointed, lines]);

  const tally = useMemo(() => tallyOf(zones.map(z => z.zone)), [zones]);
  const pressed = counted !== null && tally[counted] > 0 ? counted : null;
  // Fallen to 0, a counter is let go for good: its next agent must not dim the others by itself.
  useEffect(() => { if (pressed === null) setCounted(null); }, [pressed]);
  // An agent pointed at, an exchange read or an agent carried says who is dimmed, before any counter.
  const only = pointed === null && pair === null && carried === null ? pressed : null;
  const dimmed = (agent: BoardAgent) => (pointed !== null ? !friends.has(agent.session.id) : only !== null && !countedIn(agent, only));

  const pack = usePack();
  const { s: zoom } = cam.camera;
  const scale = labelScale(zoom), far = zoom < FAR, detail = detailAt(zoom);
  const placed = useMemo(() => walk.map(({ agent, zone, at }) => ({
    agent, at, zone: zone.box, line: lineOf(agent, now, t), pet: mascotOf(pack, agent.session.tool, agent.session.id, agent.state === 'work') !== null
  })), [walk, pack, now, t]);
  const labels = useMemo(() => labelsOf(placed, scale, detail), [placed, scale, detail]);
  const ends = useMemo(() => new Map(walk.map(({ agent, zone, at }, i): [string, LinkEnd] => {
    const { session, state } = agent, r = radiusOf(state), { taken, badge } = labels.get(session.id)!;
    return [session.id, { ...at, r: placed[i]!.pet ? r + PET_ROOM : r, seat: agent.seat, zone: zone.zone.key, name: session.label ? `${session.label} (${session.name})` : session.name, waits: badgeOf(agent) !== null, taken, badge }];
  })), [walk, placed, labels]);

  const { ready, under, over } = useBoardMotion({
    stage: cam.stageRef, page: view.document, zones, lines, ends, order, sessions, archived, drawn, recipientsOf: recipients, view: `${filter}\n${grouping}`, links, machines,
    still: nav.paused || reduced, zoom: () => cam.live().s, relay: t.board.popup.relay
  });

  const menuId = menu.menu?.target.kind === 'session' ? menu.menu.target.id : null;
  const chat = (id: string) => { setChosen(id); popup.chat(id); };
  const heir = reading && selected !== null && selected !== reading.id ? byId.get(selected)?.agent.session ?? null : null;
  const pairOf = pair && { a: byId.get(pair.a)?.agent.session, b: byId.get(pair.b)?.agent.session };
  return <>
    {counters && createPortal(<Counters tally={tally} pressed={pressed} onPress={count => setCounted(pressed === count || tally[count] === 0 ? null : count)} />, counters)}
    <div ref={cam.stageRef} className={cls('board-stage', (nav.paused || reduced) && 'still', carried && 'carrying')} id="view-panel-atelier" role="region" tabIndex={-1} aria-label={t.side.atelier}
      {...popup.floor}
      onDoubleClick={e => {
        if (!popup.onFloor(e)) return;
        const zone = zoneAt({ x: e.clientX, y: e.clientY });
        if (zone) cam.frame(zone.box); else cam.fit();
      }}>
      <div ref={cam.dotsRef} className="board-dots" aria-hidden="true" />
      <div ref={cam.worldRef} className="board-world">
        <Scenery world={world} zones={zones} still={nav.paused || reduced} />
        {zones.map(({ zone, box }) => <ZoneGround key={zone.key} zone={zone} box={box} over={carried?.over === zone.key} />)}
        {zones.map(({ zone, box, agents }) => (
          <Zone key={zone.key} zone={zone} box={box} lifted={carried !== null && agents.some(a => a.agent.session.id === carried.id)} dropping={carried?.over === zone.key ? carried.name : null}
            isolated={filter === zone.key} broadcast={broadcast} actions={actions} dispatch={dispatch} onGrip={e => moveZone(zone.key, box, e)}>
            {agents.map(({ agent, slot }) => {
              const { id, name, label, tool } = agent.session;
              return <AgentNode key={agent.seat} id={id} seat={agent.seat} name={name} label={label} tool={tool} state={agent.state} script={agent.scripts.length > 0} badge={badgeOf(agent)} topic={agent.topic} room={labels.get(id)?.room ?? null} line={lineOf(agent, now, t)} helpers={agent.helpers}
                x={slot.x} y={slot.y} selected={selected === id || pair?.a === id || pair?.b === id} dim={dimmed(agent)} carried={carried?.id === id} menuOpen={menuId === id} api={api} />;
            })}
          </Zone>
        ))}
        <div ref={under} className="board-motion" aria-hidden="true" />
        <LinkLayer lines={lines} ends={ends} pointed={pointed} pair={pair && `${pair.a}\n${pair.b}`} reached={reached} flying={flying} scale={scale} onPair={popup.togglePair} api={countApi} atRest={atRest} />
        <div ref={over} className="board-motion over" aria-hidden="true" />
      </div>
      {/* Before the bubbles, which keep off it. */}
      {target?.kind === 'agent' && reading && selected !== null && ends.has(selected) && (
        <ChatPopup key={`${reading.id}\n${target.helper ?? ''}`} session={reading} {...(target.helper !== undefined && { helper: target.helper })} tasks={tasksHeld(tasks, drawn, selected)} now={now} heir={heir} screen={canShowScreen(reading)} renderChat={renderChat} keys={popup.pageKeys}
          {...popup.placed([selected], ends, lines)} onClose={popup.close} onHeir={() => { if (heir) chat(heir.id); }}
          onTab={(view, e) => { const { where } = openClick(reading.id, e) as { where?: 'right' }; popup.close(); onOpenTab({ session: reading, view, ...(target.helper !== undefined && { helper: target.helper }), ...(where && { where }) }); }} />
      )}
      {pair && pairOf?.a && pairOf.b && (
        <PairPopup key={`${pair.a}\n${pair.b}`} a={pairOf.a} b={pairOf.b} tasks={tasksBetween(tasks, drawn, pair.a, pair.b)} now={now} renderPair={renderPair} {...popup.placed([pair.a, pair.b], ends, lines)} onClose={popup.close}
          onChat={chat} onMessage={(id, item) => { popup.close(); dispatch({ type: 'open', id, ...(item !== undefined && { item }) }); }} />
      )}
      <SpeechLayer agents={ends} sessions={sessions} drawn={drawn} recipientsOf={recipients} links={lines} camera={cam} popup={popup.area} clock={clock} tasks={tasks} still={nav.paused || reduced} carried={carried?.id ?? null} ready={ready}
        seat={seat} onOpen={read.setTarget} onFlying={setFlying} onFocus={(el, agents) => { holder.current = { el, agents }; chooseAmong(agents); }} onBlur={blur} settleFocus={settleFocus} />
      <LedgeDesk count={activeCount(sessions)} requests={requests} paused={nav.paused} onRequests={() => onRequests?.()} />
      {scene.empty && zones.length === 0 && <EmptyProject project={scene.empty} dispatch={dispatch} />}
      {/* Under a whole board the fit leaves it a place; at the smallest zoom the board may pass its window. */}
      {cam.fitted && zoom > ZOOM_MIN && <p className="board-hint">{t.board.hint}</p>}
      <ZoomBar cam={cam}>{tools}</ZoomBar>
    </div>
  </>;
}

/** The zoom bar. It follows the camera by itself: a wheel turn draws its number and nothing else. */
function ZoomBar({ cam, children }: { cam: CameraApi; children: ReactNode }): JSX.Element {
  const { t } = useI18n();
  const percent = useSyncExternalStore(cam.onMove, () => Math.round(cam.live().s * 100));
  return (
    <div className="zoom-controls board-zoom" role="toolbar" aria-label={t.zoom.bar}>
      <Button variant="ghost" size="icon" aria-label={t.zoom.out} title={t.zoom.outTitle} onClick={() => cam.step(-1)}>−</Button>
      <button type="button" className="zoom-level" aria-label={t.zoom.reset} title={t.zoom.reset} onClick={() => cam.zoomTo(1)}>{percent} %</button>
      <Button variant="ghost" size="icon" aria-label={t.zoom.in} title={t.zoom.inTitle} onClick={() => cam.step(1)}>+</Button>
      <Button variant={cam.fitted ? 'secondary' : 'ghost'} size="sm" aria-pressed={cam.fitted} title={t.zoom.fitTitle} onClick={cam.fit}><Icon d={ICONS.expand.d} size={13} />{t.zoom.fit}</Button>
      {children}
    </div>
  );
}

/** The filtered project has no agent yet: where it will appear, and a session to start there. */
function EmptyProject({ project, dispatch }: { project: Project; dispatch: (a: NavAction) => void }): JSX.Element {
  const { t } = useI18n();
  const where = project.repos.map(r => folderOf(r.path)).join(' · ') || t.board.empty.noRepo;
  return (
    <div className="empty-project">
      <ProjectSwatch project={project} />
      <h2>{t.board.empty.title(project.name)}<ProjectMark id={project.id} /></h2>
      <p>{t.board.empty.body(where)}</p>
      <Button variant="primary" onClick={() => dispatch({ type: 'modal', modal: { kind: 'launch', project: project.id } })}><Icon d={ICONS.plus.d} size={14} />{t.atelier.newSession}</Button>
    </div>
  );
}

/** Around a zone, where a pack's objects stand; the last one only right of the zones that have nothing beside them. */
const propSpots = ({ x, y, w, h }: Box, first: boolean): Spot[] => [
  { x: x - 105, y: y + 60 }, { x: x - 100, y: y + h * 0.62 }, { x: x + w * 0.3, y: y + h + 4 }, { x: x + w * 0.72, y: y + h + 2 }, ...(first ? [] : [{ x: x + w + 12, y: y + 40 }])
];
/** The pack's ground reaches this far past the zones, in its image's shape. */
const FLOOR = { w: 5000, beyond: 3400, ratio: 1.5 };

/** What a pack lays under the zones: its floor, its clouds and its objects. Nothing without one. */
function Scenery({ world, zones, still }: { world: Box; zones: readonly PlacedZone[]; still: boolean }): JSX.Element | null {
  const pack = usePack(), theme = useTheme();
  if (!packWears(pack, theme)) return null;
  const props = packProps(pack);
  const w = Math.max(FLOOR.w, world.w + FLOOR.beyond, (world.h + FLOOR.beyond / FLOOR.ratio) * FLOOR.ratio), h = w / FLOOR.ratio;
  const ground: CSSProperties = { left: world.x + (world.w - w) / 2, top: world.y + (world.h - h) / 2, width: w, height: h };
  return (
    <div aria-hidden="true">
      <div className="board-floor" style={ground} />
      <div className={cls('board-sky pack-sky', still && 'still')} style={ground}><i /></div>
      {props.length > 0 && zones.flatMap(({ zone, box }, z) => propSpots(box, z === 0).map((at, i) =>
        <img key={`${zone.key} ${i}`} className="board-prop" src={props[i % props.length]} alt="" draggable={false} style={{ left: at.x, top: at.y }} />))}
    </div>
  );
}
