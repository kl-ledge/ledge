import { badgeOf, type BoardAgent } from './model';
import { MOON_RADIUS, moonsOf, radiusOf, SCRIPT_MARK } from './moons';
import type { Taken } from './links';
import type { Spot } from './place';
import type { Rect } from './speech';
import { NAMES_ONLY } from './useCamera';

/** What an agent's label takes on the board, from its text: near enough to keep a count or a bubble off it, without measuring sixty labels. Pure. */

/** What a label tells at a zoom: all of it, or its name. What waits for the user is always there. */
export type Detail = 'all' | 'name';
export const detailAt = (zoom: number): Detail => (zoom >= NAMES_ONLY ? 'all' : 'name');

/** An agent where it stands, and what it says it does. */
export interface Labelled { agent: BoardAgent; at: Spot; line: string | null; pet: boolean }
/** `taken`: its circle (or its mascot) first, its helpers', and its label last. */
export interface Label { taken: Taken[]; badge: Rect | null }

/** A mascot's box, as drawn (constellation.css, .board-pet): half its width, how far it stands over its circle's centre. */
const PET = { half: 84, top: 52 }, PET_SMALL = { half: 66, top: 42 };
/** A state's tag under a label, the space over it included. */
const TAG = { w: 92, h: 26 };
/** A letter's width, and the lines' heights. */
const NAME_LETTER = 8.4, LINE_LETTER = 6, NAME_ROW = 22, ROW = 18;
/** Under its circle. */
const UNDER = 7;
/** The widest label, in its own pixels and once enlarged (constellation.css, .board-label). */
const WIDEST = 200, WIDEST_FAR = 222;

/** Every agent's label at this scale (`labelScale`) and detail, by its session's id. */
export function labelsOf(agents: readonly Labelled[], k: number, detail: Detail): Map<string, Label> {
  return new Map(agents.map(({ agent: { session, state, asked, helpers, scripts }, at, line, pet }): [string, Label] => {
    const r = radiusOf(state), top = at.y + r + UNDER, tagged = badgeOf({ state, session, asked }) !== null || state === 'error';
    const { half: wide, top: head } = r === radiusOf('free') ? PET_SMALL : PET;
    const said = detail === 'all' ? line : null;
    const width = Math.max((session.label ? `${session.label} (${session.name})` : session.name).length * NAME_LETTER, (said?.length ?? 0) * LINE_LETTER);
    const half = Math.max(Math.min(WIDEST / 2 * k, WIDEST_FAR / 2, (width / 2 + 2) * k), tagged ? TAG.w / 2 * k : 0);
    const bottom = top + (NAME_ROW + (said ? ROW : 0) + (tagged ? TAG.h : 0)) * k;
    return [session.id, {
      taken: [
        pet ? { x0: at.x - wide, x1: at.x + wide, y0: at.y - head, y1: at.y + r } : { ...at, r: r + 2 },
        ...moonsOf(helpers.length, r).map(moon => ({ x: at.x + moon.x, y: at.y + moon.y, r: MOON_RADIUS + 2 })),
        ...(scripts.length > 0 ? [{ x: at.x + SCRIPT_MARK.x, y: at.y + SCRIPT_MARK.y, r: SCRIPT_MARK.r }] : []),
        { x0: at.x - half, x1: at.x + half, y0: top, y1: bottom }
      ],
      badge: tagged ? { x0: at.x - TAG.w / 2 * k, x1: at.x + TAG.w / 2 * k, y0: bottom - TAG.h * k, y1: bottom } : null
    }];
  }));
}
