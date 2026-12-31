import { memo, useLayoutEffect, type FocusEvent, type JSX, type RefObject } from 'react';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { CHIP_HALF, chipOn, chipSpot, curveOf, pointOn, type BoardLink, type Curve } from './links';
import type { Spot } from './place';
import type { Standing } from './speech';

/** What a count does to the board while it is pointed at or focused; one object for the board's whole life. */
export interface CountApi { hover(on: boolean): void; focus(line: BoardLink, spot: Spot, e: FocusEvent<HTMLElement>): void; blur(): void }
/** An agent as the lines see it: its circle, its seat, its zone, and what a count must keep off. */
export interface LinkEnd extends Standing { r: number; seat: string; zone: string; name: string }
/** A line's name for as long as both seats are there, whoever holds them; undefined when an end is not drawn. */
export function lineSeats({ a, b }: Pick<BoardLink, 'a' | 'b'>, ends: ReadonlyMap<string, LinkEnd>): string | undefined {
  const x = ends.get(a)?.seat, y = ends.get(b)?.seat;
  return x === undefined || y === undefined ? undefined : x < y ? `${x}\n${y}` : `${y}\n${x}`;
}

/** Half of a count's width: with its icon alone, and for each letter more. */
const ICON_HALF = 18, LETTER_HALF = 3.9;

const round = ({ x, y }: Spot): string => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
export const pathOf = ({ from, mid, to }: Curve): string => `M${round(from)}Q${round(mid)} ${round(to)}`;

/** A line's curve, round the agents of its zone standing on the way; null when an end is not drawn. */
export function lineCurve({ a, b }: Pick<BoardLink, 'a' | 'b'>, ends: ReadonlyMap<string, LinkEnd>): Curve | null {
  const from = ends.get(a), to = ends.get(b);
  if (!from || !to) return null;
  return curveOf(from, to, from.zone === to.zone ? [...ends.values()].filter(e => e !== from && e !== to && e.zone === from.zone) : []);
}

/**
 * The lines under the agents, and the day's counts over them. Only a fresh line and an open task are told; the others stay
 * pale, their count unseen but there for the Tab key, after every agent. With an agent pointed at, its own lines alone are lit,
 * each with its count. This comes after the zones in the page; z-index paints the lines under them (constellation.css).
 */
export const LinkLayer = memo(function LinkLayer({ lines, ends, pointed, pair, reached, flying, scale, far, onPair, api, atRest }: {
  lines: readonly BoardLink[]; ends: ReadonlyMap<string, LinkEnd>;
  /** The agent hovered, focused or chosen. */
  pointed: string | null;
  /** The key of the exchange chosen. */
  pair: string | null;
  /** The line whose count the keyboard is on (`lineSeats`). */
  reached: string | null;
  /** The keys of the lines a message travels on: lit, without their count. */
  flying: ReadonlySet<string>;
  /** How much the counts are enlarged. */
  scale: number;
  /** From afar, a task's count is its icon alone. */
  far: boolean;
  onPair(line: BoardLink): void;
  api: CountApi;
  /** Told here: the keys of the lines whose count shows with nobody pointed at. */
  atRest: RefObject<ReadonlySet<string>>;
}): JSX.Element {
  const { t } = useI18n();
  const taken = [...ends.values()].flatMap(e => e.taken);
  const drawn = lines.flatMap(line => {
    const a = ends.get(line.a), b = ends.get(line.b), curve = lineCurve(line, ends);
    if (!a || !b || !curve) return [];
    const key = lineSeats(line, ends)!;
    const lit = key === reached || line.key === pair || (pointed !== null && (line.a === pointed || line.b === pointed));
    const own = pointed === null && (line.hot || line.task !== null);
    return [{ key, line, a, b, curve, lit, own, told: lit || own }];
  });
  const textOf = (line: BoardLink) => (line.count > 0 ? String(line.count) : t.board.task);
  // Each count takes its place before the next one looks for its own; one that is only reached, or must show without a free place, comes
  // after and moves none of the others.
  const spots = new Map<string, Spot>(), curves = drawn.map(d => d.curve);
  const widthOf = ({ line }: { line: BoardLink }) => (far && line.task ? ICON_HALF : ICON_HALF + 2 + textOf(line).length * LETTER_HALF);
  const put = (d: (typeof drawn)[number], spot: Spot) => {
    const w = widthOf(d) * scale, h = CHIP_HALF.h * scale;
    taken.push({ x0: spot.x - w, y0: spot.y - h, x1: spot.x + w, y1: spot.y + h });
    spots.set(d.key, spot);
  };
  // Without a place that reads as its line's, a count is not told, as an old one; but one that is pointed at or chosen always shows.
  const crowded: typeof drawn = [];
  for (const d of [...drawn.filter(x => x.own), ...drawn.filter(x => x.told && !x.own)]) {
    const spot = chipSpot(d.curve, taken, scale, widthOf(d), curves);
    if (spot) put(d, spot); else if (d.lit) crowded.push(d);
  }
  const free = drawn.filter(d => d.own && spots.has(d.key)).map(d => d.line.key);
  for (const d of crowded) put(d, chipOn(d.curve, taken, scale, widthOf(d)));
  useLayoutEffect(() => { if (pointed === null) atRest.current = new Set(free); });
  // The Tab key goes from count to count as it went from agent to agent, whatever the sessions' ids.
  const rank = new Map([...ends.keys()].map((id, i) => [id, i]));
  const ranks = ({ a, b }: BoardLink) => [rank.get(a)!, rank.get(b)!].sort((x, y) => x - y) as [number, number];
  const counts = drawn.map(d => ({ ...d, ranks: ranks(d.line), told: spots.has(d.key), spot: spots.get(d.key) ?? pointOn(d.curve, 0.5) }))
    .sort((x, y) => x.ranks[0] - y.ranks[0] || x.ranks[1] - y.ranks[1]);
  return <>
    <svg className="board-lines" width="1" height="1" aria-hidden="true">
      {drawn.map(({ key, line, a, curve, lit }) => (
        <path key={key} data-line={key} data-from={a.seat} d={pathOf(curve)} vectorEffect="non-scaling-stroke"
          className={cls(line.task && 'task', line.hot && 'hot', (lit || flying.has(line.key)) && 'lit', pointed !== null && !lit && !flying.has(line.key) && 'hushed')} />
      ))}
    </svg>
    {counts.map(({ key, line, a, b, spot, told }) => (
      <button key={key} type="button" data-line={key} className={cls('board-chip', !told && 'unseen', line.task && 'task', line.key === pair && 'sel')} style={{ left: spot.x, top: spot.y }}
        onPointerEnter={e => { if (e.pointerType !== 'touch') api.hover(true); }} onPointerLeave={() => api.hover(false)} onFocus={e => api.focus(line, spot, e)} onBlur={api.blur}
        aria-label={[t.board.pair(a.name, b.name, line.count), line.task && t.board.openTask(line.task.title), t.board.readPair].filter(Boolean).join(', ')}
        aria-haspopup="dialog" aria-expanded={line.key === pair} title={line.task ? t.board.openTask(line.task.title) : undefined} onClick={() => onPair(line)}>
        <Icon d={line.task ? SHELL_ICONS.plan : SHELL_ICONS.mail} size={14} /><span>{textOf(line)}</span>
      </button>
    ))}
  </>;
});
