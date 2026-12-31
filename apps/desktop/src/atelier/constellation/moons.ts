import type { BoardState } from './model';
import type { Spot } from './place';

/** A circle's radius, in board units: smaller for an agent that asks for no attention. */
export const radiusOf = (state: BoardState): number => (state === 'free' || state === 'offline' ? 36 : 48);
/** The helpers around their parent, above its circle; past the last place, « +N ». */
export const MOON_MAX = 5;
const MOON_GAP = 24, MOON_STEP = 27;
export const MOON_RADIUS = 14;
/** Where the moons of so many helpers stand, from their parent's centre. */
export function moonsOf(helpers: number, r: number): Spot[] {
  const count = Math.min(helpers, MOON_MAX);
  return Array.from({ length: count }, (_, i) => {
    const angle = ((i - (count - 1) / 2) * MOON_STEP - 90) * Math.PI / 180;
    return { x: (r + MOON_GAP) * Math.cos(angle), y: (r + MOON_GAP) * Math.sin(angle) };
  });
}
/** The terminal's mark of a script still running, from its agent's centre (constellation.css, .board-ring > i). */
export const SCRIPT_MARK = { x: 34, y: 34, r: 14 };
