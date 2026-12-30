import { memo, type JSX } from 'react';
import { Icon } from '@ledge/ui/ui/icons';
import { useI18n } from '../../i18n/lang';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { CHIP_HALF, chipSpot, curveOf, type BoardLink, type Curve } from './links';
import type { Spot } from './place';

export interface Taken { x0: number; y0: number; x1: number; y1: number }
/** An agent as the lines see it: its circle, its zone, and the boxes its circle and its label take. */
export interface LinkEnd extends Spot { r: number; zone: string; name: string; taken: readonly Taken[] }

const round = ({ x, y }: Spot): string => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
const pathOf = ({ from, mid, to }: Curve): string => `M${round(from)}Q${round(mid)} ${round(to)}`;

/**
 * The lines under the agents, and the day's counts over them. Only a fresh line and an open task are told; the others stay
 * pale, without a number. With an agent pointed at, its own lines alone are lit, each with its count.
 */
export const LinkLayer = memo(function LinkLayer({ lines, ends, pointed, pair, scale, onPair }: {
  lines: readonly BoardLink[]; ends: ReadonlyMap<string, LinkEnd>;
  /** The agent hovered, focused or chosen. */
  pointed: string | null;
  /** The key of the exchange chosen. */
  pair: string | null;
  /** How much the counts are enlarged. */
  scale: number;
  onPair(line: BoardLink): void;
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
  // Each count takes its place before the next one looks for its own.
  const counts = drawn.filter(d => d.told).map(d => {
    const spot = chipSpot(d.curve, taken, scale);
    const w = CHIP_HALF.w * scale, h = CHIP_HALF.h * scale;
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
        aria-label={[t.board.pair(a.name, b.name, line.count), line.task && t.board.openTask(line.task.title), t.board.readPair].filter(Boolean).join(', ')}
        aria-haspopup="dialog" aria-expanded={line.key === pair} title={line.task ? t.board.openTask(line.task.title) : undefined} onClick={() => onPair(line)}>
        <Icon d={line.task ? SHELL_ICONS.plan : SHELL_ICONS.mail} size={14} /><span>{line.count > 0 ? line.count : t.board.task}</span>
      </button>
    ))}
  </>;
});
