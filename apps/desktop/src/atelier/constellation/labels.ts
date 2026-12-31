import { badgeOf, type BoardAgent } from './model';
import { MOON_RADIUS, moonsOf, radiusOf, SCRIPT_MARK } from './moons';
import type { Taken } from './links';
import type { Spot } from './place';
import type { Rect } from './speech';
import { FAR, NAMES_ONLY } from './useCamera';

/** What an agent's label takes on the board, from its text: near enough to keep a count, a topic or a bubble off it, without measuring sixty labels. Pure. */

/** What a label tells at a zoom: all of it, its topic on one line, or its name. What waits for the user is always there. */
export type Detail = 'all' | 'topic' | 'name';
export const detailAt = (zoom: number): Detail => (zoom >= FAR ? 'all' : zoom >= NAMES_ONLY ? 'topic' : 'name');

/** An agent where it stands, its zone's box, and what it says it does. */
export interface Labelled { agent: BoardAgent; at: Spot; zone: { x: number; w: number }; line: string | null; pet: boolean }
/** `taken`: its circle (or its mascot) first, its helpers', and its label last. `room`: how wide the topic's line may be, in the
 *  label's own pixels; 0 when there is none for it, null when the topic takes its usual lines. */
export interface Label { taken: Taken[]; badge: Rect | null; room: number | null }

/** A mascot's box, as drawn (constellation.css, .board-pet): half its width, how far it stands over its circle's centre. */
const PET = { half: 84, top: 52 }, PET_SMALL = { half: 66, top: 42 };
/** A state's tag under a label, the space over it included. */
const TAG = { w: 92, h: 26 };
/** A letter's width, and the lines' heights. */
const NAME_LETTER = 8.4, TOPIC_LETTER = 6.3, LINE_LETTER = 6, NAME_ROW = 22, ROW = 18;
/** The label's padding, on one side. */
const PAD = 5;
/** A topic's one line at its widest: a short word may be all wide letters. */
const lineWidth = (topic: string): number => topic.length * 7 + 10;
/** Under its circle. */
const UNDER = 7;
/** The widest label, in its own pixels and once enlarged (constellation.css, .board-label). */
const WIDEST = 200, WIDEST_FAR = 222;
/** Between two labels, a label and a circle, or a label and its zone's edge. */
const APART = 5;
/** A topic cut shorter than this many pixels says nothing. */
const TOPIC_MIN = 80;

interface Drawn extends Labelled { r: number; top: number; name: number; topic: number; circles: Taken[]; tagged: boolean }

/** How far a box of these heights may go to one side of `x` before it meets what is taken; none when that is right over or under it. */
function clearOf(it: Taken, x: number, y0: number, y1: number): number {
  if ('r' in it) {
    const dy = Math.max(0, y0 - it.y, it.y - y1);
    return dy >= it.r ? Infinity : Math.abs(it.x - x) - Math.sqrt(it.r ** 2 - dy ** 2);
  }
  return it.y1 <= y0 || it.y0 >= y1 ? Infinity : Math.max(it.x0 - x, x - it.x1);
}

/** Half the width each agent's topic may take on its one line, in board units: short of its zone's edges, of the circles, the names
 *  and the tags around, and of the other topics, which share what is between them. */
function roomsOf(all: readonly Drawn[], k: number): Map<Drawn, number> {
  const bottom = (d: Drawn) => d.top + (NAME_ROW + ROW) * k;
  return new Map(all.map(d => {
    const { x } = d.at;
    let room = Math.min(WIDEST / 2 * k, x - d.zone.x - APART, d.zone.x + d.zone.w - x - APART);
    for (const o of all) {
      if (o === d || o.zone !== d.zone) continue;
      // A tag goes down by a line when its topic shows: both places are kept free.
      const fixed: Taken[] = [...o.circles, { x0: o.at.x - o.name, x1: o.at.x + o.name, y0: o.top, y1: o.top + NAME_ROW * k }];
      if (o.tagged) fixed.push({ x0: o.at.x - TAG.w / 2 * k, x1: o.at.x + TAG.w / 2 * k, y0: o.top + NAME_ROW * k, y1: bottom(o) + TAG.h * k });
      for (const it of fixed) {
        room = Math.min(room, clearOf(it, x, d.top, bottom(d)) - APART);
        // Its own tag, lower by a line, must not come over anything either.
        if (d.tagged && clearOf(it, x, bottom(d), bottom(d) + TAG.h * k) < TAG.w / 2 * k) room = 0;
      }
      if (o.topic > 0 && o.top < bottom(d) && d.top < bottom(o)) {
        const between = Math.abs(o.at.x - x) - APART, half = between / 2;
        room = Math.min(room, o.topic < half ? between - o.topic : d.topic < half ? d.topic : half);
      }
    }
    return [d, Math.max(0, room)];
  }));
}

/** Every agent's label at this scale (`labelScale`) and detail, by its session's id. */
export function labelsOf(agents: readonly Labelled[], k: number, detail: Detail): Map<string, Label> {
  const all = agents.map((l): Drawn => {
    const { agent: { session, state, topic, helpers, scripts }, at, pet } = l;
    const r = radiusOf(state);
    const { half: wide, top: head } = r === radiusOf('free') ? PET_SMALL : PET;
    const name = (session.label ? `${session.label} (${session.name})` : session.name).length * NAME_LETTER;
    return {
      ...l, r, top: at.y + r + UNDER, name: Math.min(WIDEST / 2 * k, WIDEST_FAR / 2, (name / 2 + 2) * k), topic: topic ? (lineWidth(topic) / 2 + PAD) * k : 0,
      circles: [
        pet ? { x0: at.x - wide, x1: at.x + wide, y0: at.y - head, y1: at.y + r } : { ...at, r: r + 2 },
        ...moonsOf(helpers.length, r).map(moon => ({ x: at.x + moon.x, y: at.y + moon.y, r: MOON_RADIUS + 2 })),
        ...(scripts.length > 0 ? [{ x: at.x + SCRIPT_MARK.x, y: at.y + SCRIPT_MARK.y, r: SCRIPT_MARK.r }] : [])
      ],
      tagged: badgeOf({ state, session }) !== null || state === 'error'
    };
  });
  const rooms = detail === 'topic' ? roomsOf(all, k) : null;
  return new Map(all.map(d => {
    const { agent: { session, topic }, at, line, top, tagged } = d;
    let half = d.name, rows = 0, room: number | null = null;
    if (rooms && d.topic > 0) {
      const free = Math.floor(Math.min(d.topic, rooms.get(d)!) / k - PAD) * 2;
      room = free >= Math.min(TOPIC_MIN, lineWidth(topic!) - 2) ? free : 0;
      if (room > 0) { half = Math.max(half, (room / 2 + PAD) * k); rows = ROW; }
    } else if (detail === 'all') {
      const width = Math.max((topic?.length ?? 0) * TOPIC_LETTER, (line?.length ?? 0) * LINE_LETTER);
      half = Math.max(half, Math.min(WIDEST / 2 * k, WIDEST_FAR / 2, (width / 2 + 2) * k));
      rows = (topic ? Math.min(2, Math.ceil(topic.length * TOPIC_LETTER / (Math.min(WIDEST, WIDEST_FAR / k) - 2 * PAD))) * ROW : 0) + (line ? ROW : 0);
    }
    if (tagged) half = Math.max(half, TAG.w / 2 * k);
    const bottom = top + (NAME_ROW + rows + (tagged ? TAG.h : 0)) * k;
    return [session.id, {
      taken: [...d.circles, { x0: at.x - half, x1: at.x + half, y0: top, y1: bottom }], room,
      badge: tagged ? { x0: at.x - TAG.w / 2 * k, x1: at.x + TAG.w / 2 * k, y0: bottom - TAG.h * k, y1: bottom } : null
    }];
  }));
}
