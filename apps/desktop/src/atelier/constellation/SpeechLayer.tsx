import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from 'react';
import type { Session, Task } from '@ledge/protocol';
import { packMessage, packWears, usePack } from '@ledge/ui/pack';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { windowOf } from '../../shell/ownWindow';
import { useTheme } from '../../shell/theme';
import { BUBBLE_MS, useRecentTransmissions, type MessageClock } from '../MessageLayer';
import { lineCurve, pathOf, type LinkEnd } from './LinkLayer';
import type { BoardLink } from './links';
import { GRACE_MS } from './motion/play';
import type { Spot } from './place';
import { bubblesOf, placeBubbles, saidOf, type Rect, type Said, type Side } from './speech';
import type { PopupTarget } from './types';
import type { Camera, CameraApi } from './useCamera';
import type { PopupArea } from './usePopupPlace';

/** An envelope's way along its line, then what its arrival does to the one it reaches. */
const TRAVEL_MS = 1300, RING_MS = 900, JUMP_MS = 600;
/** From a bubble's corner to the middle of its tail, at least. */
const TAIL_ROOM = 18;

/** An envelope on its way to one agent. `from`, `to`: session ids, which a relay may follow to another circle. */
interface Flight { key: string; from: string; to: string; task: boolean; up: boolean; /** Without a line by then, it never leaves (`Envelope`). */ until: number }
const NO_FLIGHTS: readonly Flight[] = [];
/** No line with a message on it. */
export const NO_LINES: ReadonlySet<string> = new Set();

export interface SpeechLayerProps {
  /** The agents drawn, by session id. */
  agents: ReadonlyMap<string, LinkEnd>;
  /** Every session known: one a filter hides has been heard all the same. */
  sessions: readonly Session[];
  /** Any session of a relay chain → the session drawn for it. */
  drawn: ReadonlyMap<string, string>;
  recipientsOf(s: Session): readonly string[];
  links: readonly BoardLink[];
  camera: CameraApi;
  /** What the open popup covers. */
  popup: PopupArea;
  clock: MessageClock;
  tasks: readonly Task[];
  /** Paused or motion reduced: the bubbles alone. */
  still: boolean;
  /** The agent carried by the pointer: its bubble is out of sight meanwhile. */
  carried: string | null;
  /** Settles once the line of that key (`BoardLink.key`) is drawn to its end, and the envelope waits for it; null when nothing is drawing it. */
  ready(key: string): Promise<void> | null;
  /** An agent's element. */
  seat(id: string): HTMLElement | undefined;
  onOpen(target: PopupTarget): void;
  /** The lines an envelope travels on now. */
  onFlying(keys: ReadonlySet<string>): void;
  /** A bubble took the focus; the agents it is about, its speaker first. */
  onFocus(el: Element, agents: readonly string[]): void;
  onBlur(): void;
  /** Called after each draw: a bubble that ended may have had the focus. */
  settleFocus(): void;
}

/**
 * The messages as they are sent: a bubble over the one who speaks, for 5 s and as big at any zoom, and an envelope to each one it
 * goes to. A bubble pointed at or focused stays until it is left. The camera's moves are followed without a draw.
 */
export function SpeechLayer({ agents, sessions, drawn, recipientsOf, links, camera, popup, clock, tasks, still, carried, ready, seat, onOpen, onFlying, onFocus, onBlur, settleFocus }: SpeechLayerProps): JSX.Element {
  const { t } = useI18n();
  const recent = useRecentTransmissions(tasks, camera.view);
  const said = saidOf({ sessions, clock, tasks: recent, drawn, recipientsOf });
  /** What the pointer and the focus are on: it stays past its 5 s. */
  const [held, setHeld] = useState<{ pointer: Said | null; focus: Said | null }>({ pointer: null, focus: null });
  const release = (by: 'pointer' | 'focus') => setHeld(now => ({ ...now, [by]: null }));
  const bubbles = bubblesOf(said, [held.pointer, held.focus].flatMap(h => (h ? [{ ...h, from: drawn.get(h.speaker) }] : []))).filter(b => agents.has(b.from));
  // Gone with its speaker, it tells nobody that it is left.
  useEffect(() => {
    const here = (h: Said | null) => (h && drawn.has(h.speaker) ? h : null);
    setHeld(now => (here(now.pointer) === now.pointer && here(now.focus) === now.focus ? now : { pointer: here(now.pointer), focus: here(now.focus) }));
  }, [drawn]);

  const [flights, setFlights] = useState(NO_FLIGHTS);
  const says = useRef<HTMLDivElement>(null), sky = useRef<HTMLDivElement>(null);
  /** What was already said at the last draw, and by whom one could be heard then; null before the first. */
  const heard = useRef<{ keys: ReadonlySet<string>; speakers: ReadonlySet<string> } | null>(null);
  useLayoutEffect(() => {
    const before = heard.current;
    heard.current = { keys: new Set(said.map(x => x.key)), speakers: new Set(sessions.map(s => s.id)) };
    // The words found at the opening, or with a session that comes back, are not news. A hidden window would keep every
    // envelope for its return.
    if (!before || still || typeof Element.prototype.animate !== 'function' || says.current?.ownerDocument.hidden) return;
    const until = Date.now() + BUBBLE_MS;
    const leaving = said.filter(x => !before.keys.has(x.key) && before.speakers.has(x.speaker))
      .flatMap(({ key, from, to, op }) => (from === undefined ? [] : to.map((id): Flight => ({ key: `${key}\n${id}`, from, to: id, task: op !== null, up: false, until }))));
    if (leaving.length > 0) setFlights(now => [...now, ...leaving]);
  });
  useEffect(() => { if (still) setFlights(NO_FLIGHTS); }, [still]);
  // An animation does not follow its element to another page, and never tells its end: what flew in the window left is over.
  const { view } = camera;
  useLayoutEffect(() => () => setFlights(NO_FLIGHTS), [view]);

  const airborne = (still ? NO_FLIGHTS : flights).map(flight => {
    const from = drawn.get(flight.from), to = drawn.get(flight.to);
    return { flight, to, from, line: links.find(l => (l.a === from && l.b === to) || (l.a === to && l.b === from)) };
  });
  const lit = [...new Set(airborne.flatMap(({ flight, line }) => (flight.up && line ? [line.key] : [])))].sort().join('\t');
  useEffect(() => onFlying(lit === '' ? NO_LINES : new Set(lit.split('\t'))), [lit, onFlying]);

  /** Each bubble's size, measured once a draw: a move of the camera only places them. */
  const sizes = useRef<{ el: HTMLElement; key: string; from: string; w: number; h: number }[]>([]);
  /** The side each one took when it appeared. */
  const sides = useRef(new Map<string, Side | null>());
  /** What stands still over the board, measured with them. */
  const fixed = useRef<Rect[]>([]);
  /** Where the camera and the popup were when the bubbles were last placed. */
  const last = useRef<{ camera: Camera; open: Rect | null }>({ camera: camera.live(), open: null });
  /** The popup came, left, or took another place by itself: each bubble chooses its side again, but for one the user is on. */
  const again = () => { for (const key of [...sides.current.keys()]) if (key !== held.pointer?.key && key !== held.focus?.key) sides.current.delete(key); };
  const rechoose = useRef(again);
  rechoose.current = again;
  /** Where the pointer is over the board, in the window. */
  const pointer = useRef<Spot | null>(null);
  /** The agent whose circle is there. */
  const agentAt = (at: Spot | null): string | undefined => {
    if (!at) return undefined;
    const p = camera.toBoard(at);
    return [...agents].find(([, a]) => Math.hypot(a.x - p.x, a.y - p.y) <= a.r)?.[0];
  };
  /** A bubble may stand over another agent when there is no better place: the pointer goes through it to that agent (spec §6). */
  const through = useRef(() => {});
  through.current = () => {
    const onAgent = agentAt(pointer.current) !== undefined;
    for (const { el } of sizes.current) el.style.pointerEvents = onAgent || el.tabIndex < 0 ? 'none' : '';
  };
  const follow = useRef(() => {});
  follow.current = () => {
    const { x, y, s } = camera.live(), stage = camera.stageRef.current;
    if (sky.current) {
      sky.current.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
      sky.current.style.setProperty('--z', String(s));
    }
    if (!stage || sizes.current.length === 0) return;
    const size = { w: stage.clientWidth, h: stage.clientHeight };
    // A hidden tab has no size, and nowhere to put them.
    if (size.w === 0 || size.h === 0) return;
    const open = popup.rect(), was = last.current;
    const still = was.camera.x === x && was.camera.y === y && was.camera.s === s;
    if (!open !== !was.open || (still && open && was.open && (open.x0 !== was.open.x0 || open.y0 !== was.open.y0))) again();
    last.current = { camera: { x, y, s }, open };
    const placed = placeBubbles({ bubbles: sizes.current.map(({ key, from, w, h }) => ({ from, w, h, side: sides.current.get(key) ?? null })), agents, camera: { x, y, s }, stage: size, fixed: open ? [...fixed.current, open] : fixed.current });
    sizes.current.forEach(({ el, key, from, w, h }, i) => {
      const to = placed[i];
      if (to) {
        sides.current.set(key, to.side);
        el.style.transform = `translate(${Math.round(to.at.x)}px, ${Math.round(to.at.y)}px)`;
        // Its tail, towards the circle's centre.
        const agent = agents.get(from)!, beside = to.side === 'left' || to.side === 'right';
        const tip = beside ? agent.y * s + y - to.at.y : agent.x * s + x - to.at.x;
        el.dataset.side = to.side?.split('-')[0] ?? '';
        el.style.setProperty('--tip', `${Math.round(Math.max(TAIL_ROOM, Math.min((beside ? h : w) - TAIL_ROOM, tip)))}px`);
      }
      // Still there for a screen reader, which must not be told twice.
      const seen = to && from !== carried;
      el.style.opacity = seen ? '' : '0';
      el.tabIndex = seen ? 0 : -1;
    });
    through.current();
  };
  useLayoutEffect(() => {
    const drawnNow = [...(says.current?.children ?? [])] as HTMLElement[];
    sizes.current = drawnNow.map((el, i) => ({ el, key: bubbles[i]!.key, from: bubbles[i]!.from, w: el.offsetWidth, h: el.offsetHeight }));
    for (const key of [...sides.current.keys()]) if (!bubbles.some(b => b.key === key)) sides.current.delete(key);
    const stage = camera.stageRef.current;
    fixed.current = bubbles.length === 0 || !stage ? [] : [...stage.querySelectorAll<HTMLElement>(':scope > :is(.ledge-corner, .board-zoom)')]
      .map(({ offsetLeft: x0, offsetTop: y0, offsetWidth: w, offsetHeight: h }) => ({ x0, y0, x1: x0 + w, y1: y0 + h }));
    follow.current();
    settleFocus();
  });
  const { onMove } = camera;
  useLayoutEffect(() => onMove(() => follow.current()), [onMove]);
  useLayoutEffect(() => { popup.changed = () => { rechoose.current(); follow.current(); }; return () => { popup.changed = () => {}; }; }, [popup]);

  const { stageRef } = camera;
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const move = (e: PointerEvent) => { pointer.current = { x: e.clientX, y: e.clientY }; through.current(); };
    const leave = () => { pointer.current = null; through.current(); };
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerleave', leave);
    return () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerleave', leave); };
  }, [stageRef]);

  return <>
    <div ref={sky} className="board-flights" aria-hidden="true">
      {airborne.map(({ flight, from, to, line }) => (
        <Envelope view={camera.view} key={flight.key} until={flight.until} task={flight.task} line={line} from={from} agents={agents} ready={ready}
          onUp={() => setFlights(now => now.map(f => (f.key === flight.key ? { ...f, up: true } : f)))}
          onLand={() => { setFlights(now => now.map(f => (f.key === flight.key ? { ...f, up: false } : f))); return to === undefined ? null : greet(seat(to)); }}
          onEnd={() => setFlights(now => now.filter(f => f.key !== flight.key))} />
      ))}
    </div>
    <div ref={says} className="board-says" aria-live="polite">
      {bubbles.map(b => {
        const speaker = sessions.find(s => s.id === b.speaker), other = b.to.find(id => agents.has(id));
        const head = [t.board.says(speaker?.label ?? speaker?.name ?? agents.get(b.from)!.name, b.names), b.op && t.board.saysTask[b.op]].filter(Boolean).join(' · ');
        return (
          <button key={b.key} type="button" className="board-say" aria-haspopup="dialog" aria-label={t.board.saysLabel(head, b.text, other === undefined ? t.board.openChat : t.board.readPair)}
            onPointerEnter={e => { if (e.pointerType !== 'touch') setHeld(now => ({ ...now, pointer: b })); }} onPointerLeave={() => release('pointer')}
            onFocus={e => { setHeld(now => ({ ...now, focus: b })); onFocus(e.currentTarget, other === undefined ? [b.from] : [b.from, other]); }} onBlur={() => { release('focus'); onBlur(); }}
            onClick={e => {
              // A finger comes without a move before it; the keyboard's click has no place.
              const under = e.detail > 0 ? agentAt({ x: e.clientX, y: e.clientY }) : undefined;
              if (under !== undefined) { onOpen({ kind: 'agent', id: under }); return; }
              if (other === undefined) { onOpen({ kind: 'agent', id: b.from }); return; }
              const [a, z] = [b.from, other].sort() as [string, string];
              onOpen({ kind: 'pair', a, b: z });
            }}>
            <b>{head}</b><span>{b.text}</span>
          </button>
        );
      })}
    </div>
  </>;
}

/** The one a message reaches: a ring opens around its circle, or its mascot jumps. */
function greet(agent: HTMLElement | undefined): Animation | null {
  const pet = agent?.querySelector('.board-pet');
  if (pet) return pet.animate([{}, { translate: '0 -14px', offset: 0.4 }, {}], { duration: JUMP_MS, easing: 'ease' });
  return agent?.querySelector('.board-ring')?.animate([{}, { boxShadow: '0 0 0 9px color-mix(in srgb, var(--at-ink) 25%, transparent)', offset: 0.3 }, {}], { duration: RING_MS, easing: 'ease' }) ?? null;
}

/** An envelope, or the pack's own image, from one circle to the other. Once on its way it is over without its line, whatever took the line away. */
function Envelope({ view, until, task, line, from, agents, ready, onUp, onLand, onEnd }: {
  view: Window; until: number; task: boolean; line: BoardLink | undefined; from: string | undefined; agents: ReadonlyMap<string, LinkEnd>;
  ready(key: string): Promise<void> | null; onUp(): void; onLand(): Animation | null; onEnd(): void;
}): JSX.Element | null {
  const pack = usePack(), theme = useTheme();
  const image = packWears(pack, theme) ? packMessage(pack) : null;
  const el = useRef<HTMLSpanElement>(null);
  const live = useRef({ line, ready, onUp, onLand, onEnd });
  live.current = { line, ready, onUp, onLand, onEnd };
  const path = useMemo(() => {
    const curve = line && lineCurve(line, agents);
    return curve ? pathOf(line.a === from ? curve : { from: curve.to, mid: curve.mid, to: curve.from }) : null;
  }, [line, from, agents]);

  const there = path !== null, left = useRef(false);
  /** How long its line has been in the drawing, and since when it is now. */
  const drawing = useRef<{ ms: number; since: number | null }>({ ms: 0, since: null });
  // Not gone in time for want of a line (the daemon counts a message to several, and so gives it one, only as each one reads it): it never
  // leaves. The time its line takes to be drawn is not counted, up to as much again: a pack may make it long.
  const check = useRef(() => {});
  useEffect(() => {
    let timer: number;
    check.current = () => {
      view.clearTimeout(timer);
      if (left.current) return;
      const { ms, since } = drawing.current;
      // While its line is being drawn, only that limit counts: the end of the drawing asks again.
      const rest = until + (since === null ? Math.min(BUBBLE_MS, ms) : BUBBLE_MS) - Date.now();
      if (rest <= 0) live.current.onEnd(); else timer = view.setTimeout(() => check.current(), rest);
    };
    check.current();
    return () => view.clearTimeout(timer);
  }, [until, view]);
  useEffect(() => {
    if (!there) {
      // Before it left, its line may only have dropped until the daemon counts the message.
      if (left.current) live.current.onEnd();
      return;
    }
    let gone = false, stop = () => {};
    const drawn = () => { const { ms, since } = drawing.current; if (since !== null) drawing.current = { ms: ms + Date.now() - since, since: null }; };
    // A moment later: whoever draws the line for the first time starts in this same draw.
    void Promise.resolve().then(() => {
      const ready = gone ? null : live.current.ready(live.current.line!.key);
      if (ready) drawing.current.since = Date.now();
      return ready;
    }).then(() => {
      if (gone) return;
      drawn();
      const letter = el.current;
      if (!letter || letter.ownerDocument.hidden) { live.current.onEnd(); return; }
      left.current = true;
      const page = windowOf(letter);
      /** `then` when it ends, or a little after it should have: an end can be lost. */
      const follow = (playing: Animation, ms: number, then: () => void) => {
        const timer = page.setTimeout(() => { stop(); then(); }, ms + GRACE_MS);
        stop = () => { stop = () => {}; page.clearTimeout(timer); playing.onfinish = null; playing.cancel(); };
        playing.onfinish = () => { stop(); then(); };
      };
      follow(letter.animate([{ offsetDistance: '0%', visibility: 'visible' }, { offsetDistance: '100%', visibility: 'visible' }], { duration: TRAVEL_MS }), TRAVEL_MS, () => {
        const met = live.current.onLand();
        if (met) follow(met, Math.max(RING_MS, JUMP_MS), () => live.current.onEnd());
        else live.current.onEnd();
      });
      live.current.onUp();
    }, () => { if (!gone) live.current.onEnd(); });
    return () => { gone = true; drawn(); check.current(); stop(); };
  }, [there]);

  if (path === null) return null;
  return (
    <span ref={el} className={cls('board-fly', image ? 'pack' : task && 'task')} style={{ offsetPath: `path('${path}')` } as CSSProperties}>
      {image ? <img src={image} alt="" draggable={false} /> : <Icon d={task ? SHELL_ICONS.plan : SHELL_ICONS.mail} size={14} />}
    </span>
  );
}
