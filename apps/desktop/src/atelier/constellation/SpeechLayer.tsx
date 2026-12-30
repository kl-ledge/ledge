import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from 'react';
import type { Session, Task } from '@ledge/protocol';
import { packMessage, packWears, usePack } from '@ledge/ui/pack';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { useTheme } from '../../shell/theme';
import { BUBBLE_MS, useRecentTransmissions, type MessageClock } from '../MessageLayer';
import { lineCurve, pathOf, type LinkEnd } from './LinkLayer';
import type { BoardLink } from './links';
import { boxOf, bubblesOf, placeBubbles, saidOf, type Rect } from './speech';
import type { PopupTarget } from './types';
import type { CameraApi } from './useCamera';

/** An envelope's way along its line, then what its arrival does to the one it reaches. */
const TRAVEL_MS = 1300, RING_MS = 900, JUMP_MS = 600;
const AT_ONCE = () => Promise.resolve();

/** An envelope on its way to one agent. `from`, `to`: session ids, which a relay may follow to another circle. */
interface Flight { key: string; from: string; to: string; task: boolean; up: boolean; /** Without a line by then, it never leaves. */ until: number }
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
  clock: MessageClock;
  tasks: readonly Task[];
  /** Paused or motion reduced: the bubbles alone. */
  still: boolean;
  /** Settles once the line of that key (`BoardLink.key`) is drawn to its end; the envelope waits for it. */
  ready?(key: string): Promise<void>;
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
 * goes to. The camera's moves are followed without a draw.
 */
export function SpeechLayer({ agents, sessions, drawn, recipientsOf, links, camera, clock, tasks, still, ready = AT_ONCE, seat, onOpen, onFlying, onFocus, onBlur, settleFocus }: SpeechLayerProps): JSX.Element {
  const { t } = useI18n();
  const recent = useRecentTransmissions(tasks);
  const said = saidOf({ sessions, clock, tasks: recent, drawn, recipientsOf });
  const bubbles = bubblesOf(said).filter(b => agents.has(b.from));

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

  const airborne = (still ? NO_FLIGHTS : flights).map(flight => {
    const from = drawn.get(flight.from), to = drawn.get(flight.to);
    return { flight, to, from, line: links.find(l => (l.a === from && l.b === to) || (l.a === to && l.b === from)) };
  });
  const lit = [...new Set(airborne.flatMap(({ flight, line }) => (flight.up && line ? [line.key] : [])))].sort().join('\t');
  useEffect(() => onFlying(lit === '' ? NO_LINES : new Set(lit.split('\t'))), [lit, onFlying]);

  /** Each bubble's size, measured once a draw: a move of the camera only places them. */
  const sizes = useRef<{ el: HTMLElement; from: string; w: number; h: number }[]>([]);
  /** What stands still over the board, measured with them. */
  const fixed = useRef<Rect[]>([]);
  const follow = useRef(() => {});
  follow.current = () => {
    const { x, y, s } = camera.live(), stage = camera.stageRef.current;
    if (sky.current) {
      sky.current.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
      sky.current.style.setProperty('--z', String(s));
    }
    if (!stage || sizes.current.length === 0) return;
    const spots = placeBubbles(sizes.current.map(({ from, w, h }) => {
      const { x: at, taken } = agents.get(from)!, box = boxOf(taken);
      return { agent: { x0: box.x0 * s + x, y0: box.y0 * s + y, x1: box.x1 * s + x, y1: box.y1 * s + y }, x: at * s + x, w, h };
    }), { w: stage.clientWidth, h: stage.clientHeight }, fixed.current);
    sizes.current.forEach(({ el }, i) => { el.style.transform = `translate(${Math.round(spots[i]!.x)}px, ${Math.round(spots[i]!.y)}px)`; });
  };
  useLayoutEffect(() => {
    const drawnNow = [...(says.current?.children ?? [])] as HTMLElement[];
    sizes.current = drawnNow.map((el, i) => ({ el, from: bubbles[i]!.from, w: el.offsetWidth, h: el.offsetHeight }));
    const stage = camera.stageRef.current;
    fixed.current = bubbles.length === 0 || !stage ? [] : [...stage.querySelectorAll<HTMLElement>(':scope > :is(.ledge-corner, .board-zoom)')]
      .map(({ offsetLeft: x0, offsetTop: y0, offsetWidth: w, offsetHeight: h }) => ({ x0, y0, x1: x0 + w, y1: y0 + h }));
    follow.current();
    settleFocus();
  });
  const { onMove } = camera;
  useLayoutEffect(() => onMove(() => follow.current()), [onMove]);

  return <>
    <div ref={sky} className="board-flights" aria-hidden="true">
      {airborne.map(({ flight, from, to, line }) => (
        <Envelope key={flight.key} until={flight.until} task={flight.task} line={line} from={from} agents={agents} ready={ready}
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
            onFocus={e => onFocus(e.currentTarget, other === undefined ? [b.from] : [b.from, other])} onBlur={onBlur}
            onClick={() => {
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

/** An envelope, or the pack's own image, from one circle to the other. Without its line it is over, whatever took the line away. */
function Envelope({ until, task, line, from, agents, ready, onUp, onLand, onEnd }: {
  until: number; task: boolean; line: BoardLink | undefined; from: string | undefined; agents: ReadonlyMap<string, LinkEnd>;
  ready(key: string): Promise<void>; onUp(): void; onLand(): Animation | null; onEnd(): void;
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

  const there = path !== null, begun = useRef(false);
  useEffect(() => {
    if (!there) {
      if (begun.current) { live.current.onEnd(); return; }
      // The daemon counts a message to several, and so gives it a line, only as each one reads it.
      const timer = setTimeout(() => live.current.onEnd(), Math.max(0, until - Date.now()));
      return () => clearTimeout(timer);
    }
    begun.current = true;
    let gone = false, playing: Animation | null = null;
    // A moment later: whoever draws the line for the first time starts in this same draw.
    void Promise.resolve().then(() => (gone ? undefined : live.current.ready(live.current.line!.key))).then(() => {
      if (gone) return;
      const letter = el.current;
      if (!letter || letter.ownerDocument.hidden) { live.current.onEnd(); return; }
      playing = letter.animate([{ offsetDistance: '0%', visibility: 'visible' }, { offsetDistance: '100%', visibility: 'visible' }], { duration: TRAVEL_MS });
      live.current.onUp();
      playing.onfinish = () => {
        playing = live.current.onLand();
        if (playing) playing.onfinish = () => live.current.onEnd();
        else live.current.onEnd();
      };
    }, () => { if (!gone) live.current.onEnd(); });
    return () => { gone = true; if (playing) { playing.onfinish = null; playing.cancel(); } };
  }, [there, until]);

  if (path === null) return null;
  return (
    <span ref={el} className={cls('board-fly', image ? 'pack' : task && 'task')} style={{ offsetPath: `path('${path}')` } as CSSProperties}>
      {image ? <img src={image} alt="" draggable={false} /> : <Icon d={task ? SHELL_ICONS.plan : SHELL_ICONS.mail} size={14} />}
    </span>
  );
}
