import { memo, type FocusEvent, type JSX } from 'react';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { CHIP_HALF, chipSpot, curveOf, type BoardLink, type Curve, type Taken } from './links';
import type { Spot } from './place';

/** What a count does to the board while it is pointed at or focused; one object for the board's whole life. */
export interface CountApi { hover(on: boolean): void; focus(spot: Spot, e: FocusEvent<HTMLElement>): void; blur(e: FocusEvent<HTMLElement>): void }
/** An agent as the lines see it: its circle, its zone, and what a count must keep off. */
export interface LinkEnd extends Spot { r: number; zone: string; name: string; taken: readonly Taken[] }

/** Half of a count's width: with its icon alone, and for each letter more. */
const ICON_HALF = 18, LETTER_HALF = 3.9;

const round = ({ x, y }: Spot): string => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
const pathOf = ({ from, mid, to }: Curve): string => `M${round(from)}Q${round(mid)} ${round(to)}`;

/**
 * The lines under the agents, and the day's counts over them. Only a fresh line and an open task are told; the others stay
 * pale, without a number. With an agent pointed at, its own lines alone are lit, each with its count.
 */
export const LinkLayer = memo(function LinkLayer({ lines, ends, pointed, pair, scale, far, onPair, api }: {
  lines: readonly BoardLink[]; ends: ReadonlyMap<string, LinkEnd>;
  /** The agent hovered, focused or chosen. */
  pointed: string | null;
  /** The key of the exchange chosen. */
  pair: string | null;
  /** How much the counts are enlarged. */
  scale: number;
  /** From afar, a task's count is its icon alone. */
  far: boolean;
  onPair(line: BoardLink): void;
  api: CountApi;
}): JSX.Element {
  const { t } = useI18n();
  const taken = [...ends.values()].flatMap(e => e.taken);
  const drawn = lines.flatMap(line => {
    const a = ends.get(line.a), b = ends.get(line.b);
    if (!a || !b) return [];
    const others = a.zone === b.zone ? [...ends.values()].filter(e => e !== a && e !== b && e.zone === a.zone) : [];
    const lit = line.key === pair || (pointed !== null && (line.a === pointed || line.b === pointed));
    const told = lit || (pointed === null && (line.hot || line.task !== null));
    return [{ line, a, b, curve: curveOf(a, b, others), lit, told }];
  });
  const textOf = (line: BoardLink) => (line.count > 0 ? String(line.count) : t.board.task);
  // Each count takes its place before the next one looks for its own.
  const counts = drawn.filter(d => d.told).map(d => {
    const width = far && d.line.task ? ICON_HALF : ICON_HALF + 2 + textOf(d.line).length * LETTER_HALF;
    const spot = chipSpot(d.curve, taken, scale, width);
    const w = width * scale, h = CHIP_HALF.h * scale;
    taken.push({ x0: spot.x - w, y0: spot.y - h, x1: spot.x + w, y1: spot.y + h });
    return { ...d, spot };
  });
  return <>
    <svg className="board-lines" width="1" height="1" aria-hidden="true">
      {drawn.map(({ line, curve, lit }) => (
        <path key={line.key} d={pathOf(curve)} vectorEffect="non-scaling-stroke"
          className={cls(line.task && 'task', line.hot && 'hot', lit && 'lit', pointed !== null && !lit && 'hushed')} />
      ))}
    </svg>
    {counts.map(({ line, a, b, spot }) => (
      <button key={line.key} type="button" className={cls('board-chip', line.task && 'task', line.key === pair && 'sel')} style={{ left: spot.x, top: spot.y }}
        data-a={line.a} data-b={line.b} onPointerEnter={e => { if (e.pointerType !== 'touch') api.hover(true); }} onPointerLeave={() => api.hover(false)} onFocus={e => api.focus(spot, e)} onBlur={api.blur}
        aria-label={[t.board.pair(a.name, b.name, line.count), line.task && t.board.openTask(line.task.title), t.board.readPair].filter(Boolean).join(', ')}
        aria-haspopup="dialog" aria-expanded={line.key === pair} title={line.task ? t.board.openTask(line.task.title) : undefined} onClick={() => onPair(line)}>
        <Icon d={line.task ? SHELL_ICONS.plan : SHELL_ICONS.mail} size={14} /><span>{textOf(line)}</span>
      </button>
    ))}
  </>;
});
