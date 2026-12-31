import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { Spot } from '../place';
import type { PlacedZone } from '../useBoardModel';
import { SHIFT_MS } from '../useCamera';

/** The curve of `eased`, for the browser. */
const EASING = 'cubic-bezier(.3333, 1, .6667, 1)';
const eased = (t: number): number => 1 - (1 - t) ** 3;
/** Its animations' name, apart from those of play.ts. */
export const SHIFT_ID = 'board-shift';

/** What moves, by its name, as numbers: a ground's box, an agent's or a count's spot, the points of a line's curve. */
type Places = ReadonlyMap<string, readonly number[]>;
interface Shift { from: Places; to: Places; start: number; playing: Animation[] }

const NUMBER = /-?[\d.]+/g;
const asPath = (d: string, at: readonly number[]): string => { let i = 0; return `path("${d.replace(NUMBER, () => String(at[i++]))}")`; };
const spotOf = ({ style }: HTMLElement): number[] => [parseFloat(style.left), parseFloat(style.top)];

/** Where the zones and the agents stand, the hand and the messages aside. */
const layoutOf = (zones: readonly PlacedZone[]): Map<string, number[]> => new Map(zones.flatMap(({ zone, box, agents }) => [
  [`zone ${zone.key}`, [box.x, box.y, box.w, box.h]] as [string, number[]],
  ...agents.map(({ agent, slot }): [string, number[]] => [`agent ${agent.seat}`, [box.x + slot.x, box.y + slot.y]])
]));
const same = (a: readonly number[] | undefined, b: readonly number[]): boolean => a !== undefined && a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * When agents come or go, what stays slides to its new place and its zone to its new size. The board is always drawn at its final
 * state: this only plays the way there, as play.ts does for who arrives and leaves, on properties that one leaves alone.
 */
export function useBoardShift({ stage, page, zones, kept, view, informed, still }: {
  stage: RefObject<HTMLElement | null>;
  /** The page the stage is in now. */
  page: Document;
  zones: readonly PlacedZone[];
  /** The zones moved by hand: they follow the hand at once. */
  kept: Readonly<Record<string, Spot>>;
  /** The filter and the grouping, as one word. */
  view: string;
  /** The day's exchanges came: the zones are laid anew for them, and the board opens at rest. */
  informed: boolean;
  /** Paused, or motion reduced. */
  still: boolean;
}): void {
  const last = useRef<{ layout: Places; all: Places; kept: unknown; view: string; informed: boolean } | null>(null);
  const shift = useRef<Shift | null>(null);
  const cut = () => { for (const a of shift.current?.playing ?? []) { a.onfinish = null; a.cancel(); } shift.current = null; };

  // After every draw: a line or a count may have moved since the last change of the zones.
  useLayoutEffect(() => {
    const el = stage.current, before = last.current;
    if (!el) return;
    const layout = layoutOf(zones), all = new Map<string, readonly number[]>(layout);
    const lines = [...el.querySelectorAll<SVGPathElement>('.board-lines path[data-line]')], counts = [...el.querySelectorAll<HTMLElement>('.board-chip[data-line]')];
    for (const line of lines) all.set(`line ${line.dataset.line}`, (line.getAttribute('d')?.match(NUMBER) ?? []).map(Number));
    for (const count of counts) all.set(`count ${count.dataset.line}`, spotOf(count));
    last.current = { layout, all, kept, view, informed };

    if (still || !before || before.view !== view || before.kept !== kept || before.informed !== informed || typeof Element.prototype.animate !== 'function' || el.ownerDocument.hidden) { cut(); return; }
    if ([...layout].every(([name, at]) => !before.layout.has(name) || same(before.layout.get(name), at))) return;

    // One that is still on its way starts from where it is seen.
    const way = shift.current, done = way ? eased(Math.min(1, (performance.now() - way.start) / SHIFT_MS)) : 1;
    const seen = (name: string): readonly number[] | undefined => {
      const from = way?.from.get(name), to = way?.to.get(name);
      return from && to && from.length === to.length ? to.map((v, i) => from[i]! + (v - from[i]!) * done) : before.all.get(name);
    };
    const from = new Map([...all.keys()].flatMap(name => { const at = seen(name); return at ? [[name, at] as const] : []; }));
    cut();
    const next: Shift = { from, to: all, start: performance.now(), playing: [] };
    shift.current = next;
    const play = (target: Element | null | undefined, name: string, frames: (from: readonly number[], to: readonly number[]) => Keyframe[]) => {
      const was = from.get(name), to = all.get(name);
      if (!target || !was || !to || was.length !== to.length || same(was, to)) return;
      const animation = target.animate(frames(was, to), { id: SHIFT_ID, duration: SHIFT_MS, easing: EASING });
      animation.onfinish = () => animation.cancel();
      next.playing.push(animation);
    };
    const slide = ([x0, y0]: readonly number[], [x1, y1]: readonly number[]): Keyframe[] => [{ translate: `${x0! - x1!}px ${y0! - y1!}px` }, { translate: '0px 0px' }];
    const box = ([x, y, w, h]: readonly number[]): Keyframe => ({ left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });

    for (const ground of el.querySelectorAll<HTMLElement>('.board-ground')) play(ground, `zone ${ground.dataset.ground}`, (a, b) => [box(a), box(b)]);
    for (const title of el.querySelectorAll<HTMLElement>('.board-zone > h2')) play(title, `zone ${title.parentElement!.dataset.zone}`, slide);
    for (const agent of el.querySelectorAll<HTMLElement>('.board-agent[data-seat]')) play(agent, `agent ${agent.dataset.seat}`, slide);
    for (const line of lines) play(line, `line ${line.dataset.line}`, (a, b) => { const d = line.getAttribute('d')!; return [{ d: asPath(d, a) }, { d: asPath(d, b) }]; });
    for (const count of counts) play(count, `count ${count.dataset.line}`, slide);
  });

  // An animation does not follow its element to another page.
  useEffect(() => cut, [page]);
  useEffect(() => () => { last.current = null; }, []);
}
