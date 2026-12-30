import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FocusEvent, type JSX, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { Project, Session, SessionLink } from '@ledge/protocol';
import { mascotOf, packProps, packWears, usePack } from '@ledge/ui/pack';
import { ZOOM_MIN } from '@ledge/ui/atelier/zoom';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { ProjectMark } from '../../fleet/ProjectMark';
import { useI18n, type Messages } from '../../i18n/lang';
import { useMotionPreferences } from '../../motionPreferences';
import { activeCount } from '../../nav/agents';
import { useScreenKeys, type ScreenKeys } from '../../nav/screenKeys';
import { openClick, type NavAction } from '../../nav/state';
import { useGrouping } from '../../openrig/grouping';
import { ProjectSwatch } from '../../projects/ProjectSwatch';
import type { SessionView } from '../../session/prefs';
import { cls } from '../../shell/cls';
import { useTheme } from '../../shell/theme';
import { isRecord, readJson, writeJson } from '../../state/storage';
import type { AtelierProps } from '../Atelier';
import { folderOf } from '../filing';
import { sceneOf } from '../layout';
import { LedgeDesk } from '../LedgeDesk';
import { useMessageClock } from '../MessageLayer';
import { recipientsOf } from '../peer';
import { ChatPopup } from './ChatPopup';
import { AgentNode, MOON_RADIUS, moonsOf, radiusOf, type AgentApi } from './AgentNode';
import { LinkLayer, lineSeats, type CountApi, type LinkEnd } from './LinkLayer';
import type { BoardLink, Taken } from './links';
import { badgeOf, drawnOf, type BoardAgent } from './model';
import { PairPopup } from './PairPopup';
import type { Spot } from './place';
import type { Rect } from './speech';
import { NO_LINES, SpeechLayer } from './SpeechLayer';
import type { PopupTarget, RenderChat, RenderPair } from './types';
import { followPress, useAgentDrag } from './useAgentDrag';
import { useBoardModel, type PlacedZone } from './useBoardModel';
import { FAR, labelScale, NO_PAN, useCamera, type Box, type CameraApi } from './useCamera';
import type { PopupArea } from './usePopupPlace';
import { Zone, ZoneGround } from './Zone';

export interface BoardProps extends AtelierProps {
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
  /** The archived sessions: a relay is followed through them. */
  archived?: readonly Session[];
  /** Settles once the line of that key is drawn to its end: a pair's first message waits for it. At once by default. */
  ready?(key: string): Promise<void>;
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
const NO_TASKS: NonNullable<AtelierProps['tasks']> = [];
/** A mascot is wider than its circle: the lines stop further from it. */
const PET_ROOM = 24;

/** A mascot's box, as drawn (constellation.css, .board-pet): half its width, how far it stands over its circle's centre. */
const PET = { half: 84, top: 52 }, PET_SMALL = { half: 66, top: 42 };
/** The pointer's time to go from an agent to one of the counts only it shows. */
const REACH_MS = 400;

/** A state's tag under a label, the space over it included. */
const TAG = { w: 92, h: 26 };

/** An exchange of the last minutes weighs as much as this many of the day's, for the side the popup leaves free. */
const HOT_WEIGHT = 5;

/** What an agent does, in words, when it is not the tag's to say. */
function lineOf({ state, doing, session }: BoardAgent, now: number, t: Messages): string | null {
  if (state === 'work') return doing ?? t.board.state.work;
  if (state === 'free') return t.board.free(Math.max(0, Math.floor((now - (Date.parse(session.lastActivityAt) || now)) / 60_000)));
  return state === 'starting' || state === 'offline' ? t.board.state[state] : null;
}

/** The circle (or the mascot), its moons and the label's box, from its text: near enough for a count to keep off it, without measuring sixty labels. */
function takenBy({ session, state, topic, helpers }: BoardAgent, line: string | null, at: Spot, r: number, scale: number, far: boolean, pet: boolean): { taken: Taken[]; badge: Rect | null } {
  const name = (session.label ? `${session.label} (${session.name})` : session.name).length * 8.4;
  const width = far ? name : Math.max(name, (topic?.length ?? 0) * 6.3, (line?.length ?? 0) * 6, badgeOf({ state, session }) ? TAG.w : 0);
  const half = Math.min(100 * scale, 111, (width / 2 + 2) * scale);
  const rows = far ? 0 : (topic ? Math.min(2, Math.ceil(topic.length * 6.3 / (Math.min(200, 222 / scale) - 10))) * 18 : 0) + (line ? 18 : 0);
  const tagged = badgeOf({ state, session }) !== null || state === 'error';
  const top = at.y + r + 7, bottom = top + (22 + rows + (tagged ? TAG.h : 0)) * scale;
  const { half: wide, top: head } = r === radiusOf('free') ? PET_SMALL : PET;
  const taken = [
    pet ? { x0: at.x - wide, x1: at.x + wide, y0: at.y - head, y1: at.y + r } : { ...at, r: r + 2 },
    ...moonsOf(helpers.length, r).map(moon => ({ x: at.x + moon.x, y: at.y + moon.y, r: MOON_RADIUS + 2 })),
    { x0: at.x - half, x1: at.x + half, y0: top, y1: bottom }
  ];
  return { taken, badge: tagged ? { x0: at.x - TAG.w / 2 * scale, x1: at.x + TAG.w / 2 * scale, y0: bottom - TAG.h * scale, y1: bottom } : null };
}

/** The same choice once relays changed the sessions drawn; null when what it showed is not on the board. An agent's chat stays on the
 *  session being read, whoever has its seat since. */
function follow(target: PopupTarget, drawn: ReadonlyMap<string, string>): PopupTarget | null {
  if (target.kind === 'agent') return drawn.has(target.id) ? target : null;
  const [a, b] = [drawn.get(target.a), drawn.get(target.b)].sort();
  return a === target.a && b === target.b ? target : a === undefined || b === undefined || a === b ? null : { kind: 'pair', a, b };
}

/**
 * The Atelier as a constellation (docs/superpowers/specs/2026-12-30-atelier-constellation-design.md): a zone per project, the
 * agents in circles around the one who talks most, the day's exchanges between them. The camera moves the whole world by its
 * transform; what is chosen, hovered or carried is the only state here.
 */
export function Board({ nav, dispatch, sessions, archived = NONE, projects, order, projectIdOf, filing, actions, menu, tools, tasks = NO_TASKS, broadcast = false, requests = 0, onRequests, links, renderChat, renderPair, onOpenTab, canShowScreen, ready }: BoardProps): JSX.Element {
  const { t } = useI18n();
  const { reduced } = useMotionPreferences();
  const filter = nav.place.kind === 'settings' ? nav.place.back.project : nav.place.project;
  const grouping = useGrouping();
  const scene = useMemo(() => sceneOf(order, projects, projectIdOf, filter, grouping === 'rigs'), [order, projects, projectIdOf, filter, grouping]);

  const [wanted, setTarget] = useState<PopupTarget | null>(null);
  const readId = wanted?.kind === 'agent' ? wanted.id : null;
  /** The session read, as last known: one that is nowhere any more is read as ended. */
  const last = useRef<Session | null>(null);
  const reading = useMemo(() => {
    if (readId === null) return null;
    const known = sessions.find(s => s.id === readId) ?? archived.find(s => s.id === readId);
    if (known) return known;
    if (last.current?.id !== readId) return null;
    return last.current.state === 'exited' ? last.current : { ...last.current, state: 'exited' as const };
  }, [readId, sessions, archived]);
  useLayoutEffect(() => { last.current = reading; }, [reading]);
  // It keeps its place on the board while it is read, but where the filter and the grouping would show it.
  const held = useMemo(() => {
    if (!reading) return null;
    const own = sceneOf([reading], projects, projectIdOf, filter, grouping === 'rigs');
    return own.rooms.length + own.unassigned.length > 0 ? reading : null;
  }, [reading, projects, projectIdOf, filter, grouping]);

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
  /** The keys of the lines a message travels on. */
  const [flying, setFlying] = useState<ReadonlySet<string>>(NO_LINES);
  const clock = useMessageClock(sessions);

  const walk = useMemo(() => zones.flatMap(z => z.agents.map(({ agent, slot }) => ({ agent, zone: z, at: { x: z.box.x + slot.x, y: z.box.y + slot.y } }))), [zones]);
  const byId = useMemo(() => new Map(walk.map(w => [w.agent.session.id, w])), [walk]);

  // A relay gives a seat to another session: what was chosen, read or pointed at is then that one.
  const drawn = useMemo(() => drawnOf(zones.map(z => z.zone)), [zones]);
  const shownOf = (id: string | null) => (id === null ? null : drawn.get(id) ?? null);
  const hovered = shownOf(hoveredId), focused = shownOf(focusedId), chosen = shownOf(chosenId);
  const target = useMemo(() => (wanted ? follow(wanted, drawn) : null), [wanted, drawn]);
  const selected = target?.kind === 'agent' ? shownOf(target.id) : null;
  // Kept under the new name, for the day the first session of the seat is deleted.
  useEffect(() => {
    const next = (id: string | null) => (id === null ? null : drawn.get(id) ?? id);
    setHovered(next);
    setFocused(next);
    setChosen(next);
    // What a filter hid is closed for good.
    setTarget(now => (now ? follow(now, drawn) : null));
  }, [drawn]);

  /** The zone under a point of the window, the one drawn last first. */
  const zoneAt = (client: Spot): PlacedZone | undefined => {
    const { x, y } = cam.toBoard(client);
    return [...zones].reverse().find(({ box }) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h);
  };
  const { carried, press } = useAgentDrag({
    zoneAt(client, s) {
      const zone = zoneAt(client)?.zone;
      return zone?.project && !zone.rig && projectIdOf(s) !== zone.key && filing.canFile(s, zone.key) ? zone.key : null;
    },
    scale: () => cam.live().s,
    drop: (s, zone) => filing.file(byId.get(shownOf(s.id) ?? '')?.agent.session ?? s, zone)
  });
  const dropZone = useRef<(() => void) | null>(null);
  useEffect(() => () => dropZone.current?.(), []);
  const moveZone = (key: string, box: Box, e: PointerEvent<HTMLElement>) => {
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

  /** The count an exchange was opened from: it gets the focus back. */
  const count = useRef<Element | null>(null);
  /** The agent that gets the focus back once the popup closes. */
  const owner = useRef<string | null>(null);
  const popupKeys = useRef<ScreenKeys['current']>(null);
  const popupArea: PopupArea = useRef(null);
  const close = () => setTarget(null);

  const seat = (id: string) => [...(cam.stageRef.current?.querySelectorAll<HTMLElement>('[data-agent]') ?? [])].find(el => el.dataset.agent === id);
  /** The zone of the agent under the pointer. */
  const hoveredIn = useRef<string | null>(null);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);
  // Asked only when the agents or their places change.
  useLayoutEffect(() => {
    // An agent that changes zone is another element: the browser forgets that it was hovered, without a word.
    if (hovered !== null && byId.get(hovered)?.zone.zone.key !== hoveredIn.current) setHovered(null);
  }, [byId]);

  /** What holds the focus on the board, an agent or a count, and the agents it is about. */
  const holder = useRef<{ el: Element; agents: readonly string[] } | null>(null);
  const restoring = useRef(false);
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
    restoring.current = true;
    (el ?? stage)?.focus({ preventScroll: true });
    restoring.current = false;
  };
  // After every draw.
  useLayoutEffect(settleFocus);
  const openOn = target === null ? null : target.kind === 'agent' ? selected : target.a;
  useLayoutEffect(() => {
    const from = owner.current, stage = cam.stageRef.current, page = stage?.ownerDocument;
    owner.current = openOn;
    // The popup went with the focus it had; a focus that is elsewhere stays there.
    if (openOn !== null || from === null || (page?.activeElement && page.activeElement !== page.body)) return;
    const chip = count.current;
    count.current = null;
    restoring.current = true;
    (chip?.isConnected ? chip as HTMLElement : seat(shownOf(from) ?? from) ?? stage)?.focus({ preventScroll: true });
    restoring.current = false;
  }, [openOn]);

  /** The focus is on what is about these agents: the keys must not act on another one. */
  const chooseAmong = (ids: readonly string[]) => setChosen(now => (now !== null && ids.includes(drawn.get(now) ?? now) ? now : null));
  const blur = () => { holder.current = null; setFocused(null); setReached(null); };
  const point = (id: string | null) => {
    clearTimeout(leaving.current);
    // A count that only this agent shows would vanish before the pointer reaches it.
    if (id === null && hovered !== null && lines.some(l => (l.a === hovered || l.b === hovered) && !l.hot && !l.task)) {
      leaving.current = setTimeout(() => setHovered(null), REACH_MS);
      return;
    }
    hoveredIn.current = id === null ? null : byId.get(id)?.zone.zone.key ?? null;
    setHovered(id);
  };
  const toggle = (id: string) => {
    count.current = null;
    setChosen(id);
    setTarget(now => (now?.kind === 'agent' && shownOf(now.id) === id && !now.helper ? null : { kind: 'agent', id }));
  };
  const live = {
    toggle,
    helper(id: string, helper: string) {
      count.current = null;
      setChosen(id);
      setTarget(now => (now?.kind === 'agent' && shownOf(now.id) === id && now.helper === helper ? null : { kind: 'agent', id, helper }));
    },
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
      hover(on: boolean) { if (on) clearTimeout(leaving.current); else point(null); },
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
    toggle: id => latest.current.toggle(id), helper: (id, h) => latest.current.helper(id, h), menu: (id, e) => latest.current.menu(id, e),
    press: (id, e) => latest.current.press(id, e), hover: id => latest.current.hover(id), focus: (id, e) => latest.current.focus(id, e), blur: () => latest.current.blur()
  }).current;
  const countApi = useRef<CountApi>({ hover: on => latest.current.count.hover(on), focus: (line, spot, e) => latest.current.count.focus(line, spot, e), blur: () => latest.current.count.blur() }).current;
  const recipients = useMemo(() => {
    const known = { sessions, projects, projectIdOf };
    return (s: Session) => recipientsOf(s, known);
  }, [sessions, projects, projectIdOf]);
  const onPair = useCallback(({ a, b }: BoardLink) => {
    const on = cam.stageRef.current?.ownerDocument.activeElement;
    count.current = on?.matches('.board-chip') ? on : null;
    setTarget(now => (now?.kind === 'pair' && now.a === a && now.b === b ? null : { kind: 'pair', a, b }));
  }, [cam.stageRef]);

  useScreenKeys(e => {
    const el = e.target instanceof Element ? e.target : null;
    // A focus lost on the way (a button of the page that went away) is still the popup's.
    const inPopup = el !== null && (el === el.ownerDocument.body || el.closest('.board-popup') !== null);
    if (target && (inPopup || e.key === 'Escape')) {
      // What the page inside has open closes first.
      if (popupKeys.current?.(e)) return true;
      if (e.key === 'Escape') { if (!e.repeat) close(); return true; }
      // None of the board's keys acts from inside the popup.
      return false;
    }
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

  const pair = target?.kind === 'pair' ? target : null;
  const pointed = carried ? null : [hovered, focused, selected].find(id => id !== null) ?? null;
  const friends = useMemo(() => new Set(pointed === null ? [] : [pointed, ...lines.flatMap(l => (l.a === pointed ? [l.b] : l.b === pointed ? [l.a] : []))]), [pointed, lines]);

  const pack = usePack();
  const { s: zoom } = cam.camera;
  const scale = labelScale(zoom), far = zoom < FAR;
  const ends = useMemo(() => new Map(walk.map(({ agent, zone, at }): [string, LinkEnd] => {
    const { session, state } = agent;
    const r = radiusOf(state);
    const pet = mascotOf(pack, session.tool, session.id, state === 'work') !== null;
    return [session.id, { ...at, r: pet ? r + PET_ROOM : r, seat: agent.seat, zone: zone.zone.key, name: session.label ? `${session.label} (${session.name})` : session.name, waits: badgeOf(agent) !== null, ...takenBy(agent, lineOf(agent, now, t), at, r, scale, far, pet) }];
  })), [walk, pack, now, t, scale, far]);

  const menuId = menu.menu?.target.kind === 'session' ? menu.menu.target.id : null;
  // A menu of the page inside the popup may be drawn outside the stage: React still tells the stage of its clicks.
  const onFloor = (e: MouseEvent) => e.target instanceof Element && !e.target.closest(NO_PAN) && !!cam.stageRef.current?.contains(e.target);
  /** Text selected from the popup and released on the floor is not a click on the floor. */
  const pressedFloor = useRef(true);
  const popupOf = (ids: readonly string[]) => {
    const own = ids.flatMap(id => ends.get(id) ?? []);
    const pull = own.length !== 1 ? 0 : lines.reduce((sum, l) => {
      const other = l.a === ids[0] ? l.b : l.b === ids[0] ? l.a : null, end = other === null ? undefined : ends.get(other);
      return end ? sum + (l.hot ? HOT_WEIGHT : 1) * Math.sign(end.x - own[0]!.x) : sum;
    }, 0);
    return { cam, ends: own, area: popupArea, busier: pull > 0 ? 'right' as const : 'left' as const };
  };
  const heir = reading && selected !== null && selected !== reading.id ? byId.get(selected)?.agent.session ?? null : null;
  const pairOf = pair && { a: byId.get(pair.a)?.agent.session, b: byId.get(pair.b)?.agent.session };
  return (
    <div ref={cam.stageRef} className={cls('board-stage', (nav.paused || reduced) && 'still', carried && 'carrying')} id="view-panel-atelier" role="region" tabIndex={-1} aria-label={t.side.atelier}
      onPointerDownCapture={e => { pressedFloor.current = onFloor(e); }}
      onClick={e => { if (onFloor(e) && pressedFloor.current) close(); pressedFloor.current = true; }}
      onDoubleClick={e => {
        if (!onFloor(e)) return;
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
              return <AgentNode key={agent.seat} id={id} name={name} label={label} tool={tool} state={agent.state} badge={badgeOf(agent)} topic={agent.topic} line={lineOf(agent, now, t)} helpers={agent.helpers}
                x={slot.x} y={slot.y} selected={selected === id || pair?.a === id || pair?.b === id} dim={pointed !== null && !friends.has(id)} carried={carried?.id === id} menuOpen={menuId === id} api={api} />;
            })}
          </Zone>
        ))}
        <LinkLayer lines={lines} ends={ends} pointed={pointed} pair={pair && `${pair.a}\n${pair.b}`} reached={reached} flying={flying} scale={scale} far={far} onPair={onPair} api={countApi} />
      </div>
      {/* Before the bubbles, which keep off it. */}
      {target?.kind === 'agent' && reading && selected !== null && ends.has(selected) && (
        <ChatPopup key={`${reading.id}\n${target.helper ?? ''}`} session={reading} {...(target.helper !== undefined && { helper: target.helper })} heir={heir} screen={canShowScreen(reading)} renderChat={renderChat} keys={popupKeys}
          {...popupOf([selected])} onClose={close} onHeir={() => { if (heir) { setChosen(heir.id); setTarget({ kind: 'agent', id: heir.id }); } }}
          onTab={(view, e) => { const { where } = openClick(reading.id, e) as { where?: 'right' }; close(); onOpenTab({ session: reading, view, ...(target.helper !== undefined && { helper: target.helper }), ...(where && { where }) }); }} />
      )}
      {pair && pairOf?.a && pairOf.b && (
        <PairPopup key={`${pair.a}\n${pair.b}`} a={pairOf.a} b={pairOf.b} renderPair={renderPair} {...popupOf([pair.a, pair.b])} onClose={close}
          onChat={id => { count.current = null; setChosen(id); setTarget({ kind: 'agent', id }); }} onMessage={(id, item) => { close(); dispatch({ type: 'open', id, ...(item !== undefined && { item }) }); }} />
      )}
      <SpeechLayer agents={ends} sessions={sessions} drawn={drawn} recipientsOf={recipients} links={lines} camera={cam} popup={popupArea} clock={clock} tasks={tasks} still={nav.paused || reduced} carried={carried?.id ?? null} ready={ready}
        seat={seat} onOpen={setTarget} onFlying={setFlying} onFocus={(el, agents) => { holder.current = { el, agents }; chooseAmong(agents); }} onBlur={blur} settleFocus={settleFocus} />
      <LedgeDesk count={activeCount(sessions)} requests={requests} paused={nav.paused} onRequests={() => onRequests?.()} />
      {scene.empty && zones.length === 0 && <EmptyProject project={scene.empty} dispatch={dispatch} />}
      {/* Under a whole board the fit leaves it a place; at the smallest zoom the board may pass its window. */}
      {cam.fitted && zoom > ZOOM_MIN && <p className="board-hint">{t.board.hint}</p>}
      <ZoomBar cam={cam}>{tools}</ZoomBar>
    </div>
  );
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
  const where = project.repos.map(r => folderOf(r.path)).join(' · ') || t.atelier.empty.noRepo;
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
