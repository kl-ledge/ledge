import { memo, useLayoutEffect, type FocusEvent, type JSX, type RefObject } from 'react';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { CHIP_HALF, chipNear, chipOn, chipSpot, curveOf, pointOn, type BoardLink, type Curve } from './links';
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

/** Half of a count's width: an envelope alone; else its sides, each number with its icon, each digit, and between two numbers. */
const LETTER_HALF = 16, SIDES_HALF = 12, NUMBER_HALF = 9.5, DIGIT_HALF = 3.9, GAP_HALF = 4.5;
function halfOf({ running, waiting }: BoardLink): number {
  const numbers = [running, waiting].filter(n => n > 0);
  return numbers.length === 0 ? LETTER_HALF : SIDES_HALF + (numbers.length - 1) * GAP_HALF + numbers.reduce((sum, n) => sum + NUMBER_HALF + String(n).length * DIGIT_HALF, 0);
}

/** What a count keeps off at an agent. Its state's tag, under its label, is narrower: beside it there may be room. */
const offOf = ({ taken, badge }: LinkEnd) => (badge === null ? taken : [...taken.map(it => ('y1' in it && it.y1 === badge.y1 ? { ...it, y1: badge.y0 } : it)), badge]);

const round = ({ x, y }: Spot): string => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
export const pathOf = ({ from, mid, to }: Curve): string => `M${round(from)}Q${round(mid)} ${round(to)}`;

/** A line's curve, round the agents of its zone standing on the way; null when an end is not drawn. */
export function lineCurve({ a, b }: Pick<BoardLink, 'a' | 'b'>, ends: ReadonlyMap<string, LinkEnd>): Curve | null {
  const from = ends.get(a), to = ends.get(b);
  if (!from || !to) return null;
  return curveOf(from, to, from.zone === to.zone ? [...ends.values()].filter(e => e !== from && e !== to && e.zone === from.zone) : []);
}

/**
 * The lines under the agents, and over them the counts of the open tasks: under way, then waiting. A line without any has an
 * envelope, unseen but there for the Tab key, after every agent. With an agent pointed at, its own lines alone are lit, each
 * with its count or its envelope. This comes after the zones in the page; z-index paints the lines under them (constellation.css).
 */
export const LinkLayer = memo(function LinkLayer({ lines, ends, pointed, pair, reached, flying, scale, onPair, api, atRest }: {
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
  onPair(line: BoardLink): void;
  api: CountApi;
  /** Told here: the keys of the lines whose count shows with nobody pointed at. */
  atRest: RefObject<ReadonlySet<string>>;
}): JSX.Element {
  const { t } = useI18n();
  const taken = [...ends.values()].flatMap(offOf);
  const drawn = lines.flatMap(line => {
    const a = ends.get(line.a), b = ends.get(line.b), curve = lineCurve(line, ends);
    if (!a || !b || !curve) return [];
    const key = lineSeats(line, ends)!;
    const lit = key === reached || line.key === pair || (pointed !== null && (line.a === pointed || line.b === pointed));
    const own = pointed === null && line.task !== null;
    return [{ key, line, a, b, curve, lit, own, told: lit || own }];
  });
  // Each count takes its place before the next one looks for its own: the tasks first, then the envelopes; one that finds no free place
  // comes after and moves none of the others.
  const spots = new Map<string, Spot>(), curves = drawn.map(d => d.curve);
  const put = (d: (typeof drawn)[number], spot: Spot) => {
    const w = halfOf(d.line) * scale, h = CHIP_HALF.h * scale;
    taken.push({ x0: spot.x - w, y0: spot.y - h, x1: spot.x + w, y1: spot.y + h });
    spots.set(d.key, spot);
  };
  // Without a place that reads as its line's, a count takes the one that covers the least.
  const crowded: typeof drawn = [];
  for (const d of [...drawn.filter(x => x.line.task && x.told), ...drawn.filter(x => !x.line.task && x.told)]) {
    const spot = chipSpot(d.curve, taken, scale, halfOf(d.line), curves);
    if (spot) put(d, spot); else crowded.push(d);
  }
  for (const d of crowded) put(d, (d.line.task ? chipNear : chipOn)(d.curve, taken, scale, halfOf(d.line)));
  useLayoutEffect(() => { if (pointed === null) atRest.current = new Set(drawn.filter(d => d.own).map(d => d.line.key)); });
  // The Tab key goes from count to count as it went from agent to agent, whatever the sessions' ids.
  const rank = new Map([...ends.keys()].map((id, i) => [id, i]));
  const ranks = ({ a, b }: BoardLink) => [rank.get(a)!, rank.get(b)!].sort((x, y) => x - y) as [number, number];
  const counts = drawn.map(d => ({ ...d, ranks: ranks(d.line), told: spots.has(d.key), spot: spots.get(d.key) ?? pointOn(d.curve, 0.5) }))
    .sort((x, y) => x.ranks[0] - y.ranks[0] || x.ranks[1] - y.ranks[1]);
  return <>
    <svg className="board-lines" width="1" height="1" aria-hidden="true">
      {drawn.map(({ key, line, a, curve, lit }) => (
        <path key={key} data-line={key} data-from={a.seat} d={pathOf(curve)} vectorEffect="non-scaling-stroke"
          className={cls(line.running > 0 ? 'task' : line.waiting > 0 && 'wait', line.hot && 'hot', line.key === pair && 'on', (lit || flying.has(line.key)) && 'lit', pointed !== null && !lit && !flying.has(line.key) && 'hushed')} />
      ))}
    </svg>
    {counts.map(({ key, line, a, b, spot, told }) => (
      <button key={key} type="button" data-line={key} className={cls('board-chip', !told && 'unseen', line.running > 0 && 'task', !line.task && 'letter', line.key === pair && 'sel')} style={{ left: spot.x, top: spot.y }}
        onPointerEnter={e => { if (e.pointerType !== 'touch') api.hover(true); }} onPointerLeave={() => api.hover(false)} onFocus={e => api.focus(line, spot, e)} onBlur={api.blur}
        aria-label={line.task ? t.board.pair(a.name, b.name, t.board.tasks.both(line.running, line.waiting)) : t.board.readBetween(a.name, b.name)}
        aria-haspopup="dialog" aria-expanded={line.key === pair} title={line.task ? t.board.tasks.both(line.running, line.waiting) : undefined} onClick={() => onPair(line)}>
        {!line.task && <Icon d={SHELL_ICONS.mail} size={14} />}
        {line.running > 0 && <span className="is-running"><Icon d={SHELL_ICONS.plan} size={14} />{line.running}</span>}
        {line.waiting > 0 && <span><Icon d={SHELL_ICONS.clock} size={14} />{line.waiting}</span>}
      </button>
    ))}
  </>;
});
