import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type JSX, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { Project, Session, SessionLink } from '@ledge/protocol';
import { mascotOf, packProps, packWears, usePack } from '@ledge/ui/pack';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { ProjectMark } from '../../fleet/ProjectMark';
import { useI18n, type Messages } from '../../i18n/lang';
import { useMotionPreferences } from '../../motionPreferences';
import { activeCount } from '../../nav/agents';
import { useScreenKeys } from '../../nav/screenKeys';
import type { NavAction } from '../../nav/state';
import { useGrouping } from '../../openrig/grouping';
import { ProjectSwatch } from '../../projects/ProjectSwatch';
import { cls } from '../../shell/cls';
import { useTheme } from '../../shell/theme';
import { isRecord, readJson, writeJson } from '../../state/storage';
import type { AtelierProps } from '../Atelier';
import { folderOf } from '../filing';
import { sceneOf } from '../layout';
import { LedgeDesk } from '../LedgeDesk';
import { AgentNode, radiusOf, type AgentApi } from './AgentNode';
import { LinkLayer, type LinkEnd, type Taken } from './LinkLayer';
import type { BoardLink } from './links';
import { badgeOf, type BoardAgent } from './model';
import type { Spot } from './place';
import type { PopupTarget, RenderChat } from './types';
import { followPress, useAgentDrag } from './useAgentDrag';
import { useBoardModel, type PlacedZone } from './useBoardModel';
import { FAR, labelScale, NO_PAN, useCamera, type Box, type CameraApi } from './useCamera';
import { Zone, ZoneGround } from './Zone';

export interface BoardProps extends AtelierProps {
  /** The day's exchanges, every machine's; null while none came. */
  links: readonly SessionLink[] | null;
  renderChat: RenderChat;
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
const NO_TASKS: NonNullable<AtelierProps['tasks']> = [];
/** A mascot is wider than its circle: the lines stop further from it. */
const PET_ROOM = 24;

/** What an agent does, in words, when it is not the tag's to say. */
function lineOf({ state, doing, session }: BoardAgent, now: number, t: Messages): string | null {
  if (state === 'work') return doing ?? t.board.state.work;
  if (state === 'free') return t.board.free(Math.max(0, Math.floor((now - (Date.parse(session.lastActivityAt) || now)) / 60_000)));
  return state === 'starting' || state === 'offline' ? t.board.state[state] : null;
}

/** The circle's box and the label's, from its text: near enough for a count to keep off it, without measuring sixty labels. */
function takenBy({ session, state, topic, helpers }: BoardAgent, line: string | null, at: Spot, r: number, scale: number, far: boolean): Taken[] {
  const name = (session.label ? `${session.label} (${session.name})` : session.name).length * 8.4;
  const width = far ? name : Math.max(name, (topic?.length ?? 0) * 6.3, (line?.length ?? 0) * 6, badgeOf({ state, session }) ? 92 : 0);
  const half = Math.min(100 * scale, 111, (width / 2 + 2) * scale);
  const rows = far ? 0 : (topic ? Math.min(2, Math.ceil(topic.length * 6.3 / 190)) * 18 : 0) + (line ? 18 : 0);
  const tall = 22 + rows + (badgeOf({ state, session }) || state === 'error' ? 26 : 0);
  // The corners of the circle's square are free.
  const core = r * 0.75;
  return [
    { x0: at.x - core, x1: at.x + core, y0: at.y - core - (helpers.length > 0 ? 56 : 0), y1: at.y + core },
    { x0: at.x - half, x1: at.x + half, y0: at.y + r + 7, y1: at.y + r + 7 + tall * scale }
  ];
}

/**
 * The Atelier as a constellation (docs/superpowers/specs/2026-12-30-atelier-constellation-design.md): a zone per project, the
 * agents in circles around the one who talks most, the day's exchanges between them. The camera moves the whole world by its
 * transform; what is chosen, hovered or carried is the only state here.
 */
export function Board({ nav, dispatch, sessions, archived = NONE, projects, order, projectIdOf, filing, actions, menu, tools, tasks = NO_TASKS, broadcast = false, requests = 0, onRequests, links }: BoardProps): JSX.Element {
  const { t } = useI18n();
  const { reduced } = useMotionPreferences();
  const filter = nav.place.kind === 'settings' ? nav.place.back.project : nav.place.project;
  const grouping = useGrouping();
  const scene = useMemo(() => sceneOf(order, projects, projectIdOf, filter, grouping === 'rigs'), [order, projects, projectIdOf, filter, grouping]);

  const [kept, setKept] = useState(loadZones);
  const { zones, lines, world, now } = useBoardModel({ scene, sessions, archived, projects, projectIdOf, helpers: nav.helpers, links, tasks, kept, whole: filter === 'all' });
  const cam = useCamera(world);

  const [target, setTarget] = useState<PopupTarget | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  /** The agent the keyboard is on. */
  const [focused, setFocused] = useState<string | null>(null);
  /** The agent the keys act on: the last one reached or clicked. */
  const [chosen, setChosen] = useState<string | null>(null);

  const walk = useMemo(() => zones.flatMap(z => z.agents.map(({ agent, slot }) => ({ agent, zone: z, at: { x: z.box.x + slot.x, y: z.box.y + slot.y } }))), [zones]);
  const byId = useMemo(() => new Map(walk.map(w => [w.agent.session.id, w])), [walk]);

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
    drop: (s, zone) => filing.file(s, zone)
  });
  const moveZone = (key: string, box: Box, e: PointerEvent<HTMLElement>) => {
    const before = kept;
    let next = kept;
    followPress(e, {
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
  const toggle = (id: string) => {
    setChosen(id);
    setTarget(now => (now?.kind === 'agent' && now.id === id && !now.helper ? null : { kind: 'agent', id }));
  };
  const live = {
    toggle,
    helper(id: string, helper: string) {
      setChosen(id);
      setTarget(now => (now?.kind === 'agent' && now.id === id && now.helper === helper ? null : { kind: 'agent', id, helper }));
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
    hover: setHovered,
    focus(id: string, e: { target: Element }) {
      // A click focuses too: only the keyboard's focus lights the agent's lines and moves the view.
      if (!e.target.matches(':focus-visible')) return;
      setChosen(id);
      setFocused(id);
      const at = byId.get(id)?.at;
      if (at) cam.reveal(at);
    },
    blur(id: string) { setFocused(f => (f === id ? null : f)); }
  } satisfies AgentApi;
  const latest = useRef<AgentApi>(live);
  latest.current = live;
  const api = useRef<AgentApi>({
    toggle: id => latest.current.toggle(id), helper: (id, h) => latest.current.helper(id, h), menu: (id, e) => latest.current.menu(id, e),
    press: (id, e) => latest.current.press(id, e), hover: id => latest.current.hover(id), focus: (id, e) => latest.current.focus(id, e), blur: id => latest.current.blur(id)
  }).current;
  const onPair = useCallback(({ a, b }: BoardLink) => setTarget(now => (now?.kind === 'pair' && now.a === a && now.b === b ? null : { kind: 'pair', a, b })), []);

  useScreenKeys(e => {
    if (cam.keys(e)) return true;
    const el = e.target instanceof Element ? e.target : null;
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
    if (e.key === 'Escape' && target) { setTarget(null); return true; }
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

  const selected = target?.kind === 'agent' && byId.has(target.id) ? target.id : null;
  const pair = target?.kind === 'pair' ? target : null;
  const pointed = carried ? null : [hovered, focused, selected].find(id => id !== null && byId.has(id)) ?? null;
  const friends = useMemo(() => new Set(pointed === null ? [] : [pointed, ...lines.flatMap(l => (l.a === pointed ? [l.b] : l.b === pointed ? [l.a] : []))]), [pointed, lines]);

  const pack = usePack();
  const { s: zoom } = cam.camera;
  const scale = labelScale(zoom), far = zoom < FAR;
  const ends = useMemo(() => new Map(walk.map(({ agent, zone, at }): [string, LinkEnd] => {
    const { session, state } = agent;
    const r = radiusOf(state);
    const pet = mascotOf(pack, session.tool, session.id, state === 'work') !== null;
    return [session.id, { ...at, r: pet ? r + PET_ROOM : r, zone: zone.zone.key, name: session.name, taken: takenBy(agent, lineOf(agent, now, t), at, r, scale, far) }];
  })), [walk, pack, now, t, scale, far]);

  const menuId = menu.menu?.target.kind === 'session' ? menu.menu.target.id : null;
  const onFloor = (e: MouseEvent) => e.target instanceof Element && !e.target.closest(NO_PAN);
  return (
    <div ref={cam.stageRef} className={cls('board-stage', (nav.paused || reduced) && 'still', carried && 'carrying')} id="view-panel-atelier" role="region" aria-label={t.side.atelier}
      onClick={e => { if (onFloor(e)) setTarget(null); }}
      onDoubleClick={e => {
        if (!onFloor(e)) return;
        const zone = zoneAt({ x: e.clientX, y: e.clientY });
        if (zone) cam.frame(zone.box); else cam.fit();
      }}>
      <div ref={cam.dotsRef} className="board-dots" aria-hidden="true" />
      <div ref={cam.worldRef} className="board-world">
        <Scenery world={world} zones={zones} still={nav.paused || reduced} />
        {zones.map(({ zone, box }) => <ZoneGround key={zone.key} zone={zone} box={box} over={carried?.over === zone.key} />)}
        <LinkLayer lines={lines} ends={ends} pointed={pointed} pair={pair && `${pair.a}\n${pair.b}`} scale={scale} onPair={onPair} />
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
      </div>
      <LedgeDesk count={activeCount(sessions)} requests={requests} paused={nav.paused} onRequests={() => onRequests?.()} />
      {scene.empty && zones.length === 0 && <EmptyProject project={scene.empty} dispatch={dispatch} />}
      <p className="board-hint">{t.board.hint}</p>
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
