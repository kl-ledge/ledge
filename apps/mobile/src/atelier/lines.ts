// The links between the agents of a project, on the phone's map: their curves, and where each one's count is tapped. Pure.
import { AVATAR, FACE_Y, NODE_H, NODE_W, type Link, type Spot, type ZonePlan } from './place';

/** A link as it is drawn: `n` messages today, `open` tasks. */
export interface Counted extends Link { n: number; open: number }
/** A curve from `from` to `to`, `mid` its control point, and its count, which stands on it. */
export interface Line extends Counted { from: Spot; mid: Spot; to: Spot; chip: Spot }

/** The room of a count: as high as a finger, and as wide as the one or two numbers it says, each after its icon. */
export const CHIP_H = 44;
const partWidth = (n: number): number => 21 + 9 * String(n).length;
export const chipWidth = ({ n, open }: Pick<Counted, 'n' | 'open'>): number => 28 + partWidth(n) + (open > 0 ? 6 + partWidth(open) : 0);

interface Box { x0: number; x1: number; y0: number; y1: number }
const meet = (p: Box, q: Box): boolean => p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1;
const faceOf = (p: Spot): Spot => ({ x: p.x, y: p.y - NODE_H / 2 + FACE_Y });

/** The point at `t` (0 to 1) of a line. */
export function pointOn({ from, mid, to }: Pick<Line, 'from' | 'mid' | 'to'>, t: number): Spot {
  const u = 1 - t;
  return { x: u * u * from.x + 2 * t * u * mid.x + t * t * to.x, y: u * u * from.y + 2 * t * u * mid.y + t * t * to.y };
}

/** The grid a count is placed on when the middle of its line is not free. */
const STEP = 10;
/** How many free places are compared, the nearest to the middle first, then how many more, further and `COARSE` times further apart. */
const TRIED = 60, FAR = 60, COARSE = 3;
/** What a curve through someone else's round costs, in px of distance from the middle; through a name, less; a
 *  count on another link's line, which would say whose it is no more. */
const THROUGH_FACE = 400, THROUGH_NAME = 40, ON_LINE = 300;

/** The curve from `from` to `to` that goes through `chip`. */
function through(from: Spot, to: Spot, chip: Spot): Spot {
  const dx = to.x - from.x, dy = to.y - from.y;
  const along = ((chip.x - from.x) * dx + (chip.y - from.y) * dy) / (dx * dx + dy * dy || 1);
  const t = Math.min(0.7, Math.max(0.3, along)), u = 1 - t;
  const ctrl = (a: number, b: number, c: number) => (c - u * u * a - t * t * b) / (2 * t * u);
  return { x: ctrl(from.x, to.x, chip.x), y: ctrl(from.y, to.y, chip.y) };
}

const BAND = 50;
/** The points a curve is measured at, its two ends left out. */
const ALONG = Array.from({ length: 23 }, (_, k) => (k + 1) / 24);
const sameSpot = (p: Spot, q: Spot): boolean => p.x === q.x && p.y === q.y;

/**
 * The links of `plan`, each count clear of the agents and of the other counts; `height`: of the project with them. `prev`: the links as
 * last drawn; while no agent moved, each keeps its place, and only one that is new, or whose count no longer fits there, looks for one.
 */
export function planLines(plan: ZonePlan, links: readonly Counted[], width: number, prev: readonly Line[] = []): { lines: Line[]; height: number } {
  const agents = Object.entries(plan.at).map(([id, p]) => ({ id, p, face: faceOf(p) }));
  /** What a count may not cover, by bands of the map's height: a place is compared with what stands near it only. */
  const taken = new Map<number, Box[]>();
  const bands = (b: Box): number[] => Array.from({ length: Math.floor(b.y1 / BAND) - Math.floor(b.y0 / BAND) + 1 }, (_, i) => Math.floor(b.y0 / BAND) + i);
  const take = (b: Box) => { for (const k of bands(b)) { const had = taken.get(k); if (had) had.push(b); else taken.set(k, [b]); } };
  agents.flatMap(({ p, face: f }) => {
    const r = AVATAR / 2;
    return [{ x0: f.x - r, x1: f.x + r, y0: f.y - r, y1: f.y + r }, { x0: p.x - NODE_W / 2, x1: p.x + NODE_W / 2, y0: f.y + r, y1: p.y + NODE_H / 2 }];
  }).forEach(take);
  const lines: Line[] = [], drawn: { box: Box; on: Spot[]; reach: Box }[] = [];
  let height = plan.height;
  const boxAt = (p: Spot, half: number): Box => ({ x0: p.x - half, x1: p.x + half, y0: p.y - CHIP_H / 2, y1: p.y + CHIP_H / 2 });
  const free = (p: Spot, half: number): boolean => {
    if (p.x < half || p.x > width - half || p.y < CHIP_H / 2) return false;
    const box = boxAt(p, half);
    for (let k = Math.floor(box.y0 / BAND); k <= Math.floor(box.y1 / BAND); k++) if (taken.get(k)?.some(t => meet(t, box))) return false;
    return true;
  };
  const draw = (link: Counted, from: Spot, to: Spot, chip: Spot) => {
    const line = { ...link, from, to, mid: through(from, to, chip), chip }, box = boxAt(chip, chipWidth(link) / 2);
    take(box);
    const on = Array.from({ length: 31 }, (_, k) => pointOn(line, (k + 1) / 32)), xs = on.map(q => q.x), ys = on.map(q => q.y);
    // `reach`: the box of the curve, which says at once that most places are far from it.
    drawn.push({ box, on, reach: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } });
    height = Math.max(height, chip.y + CHIP_H / 2);
    lines.push(line);
  };

  /** What `chip` costs as the place of this link's count; past `most`, no more is counted. */
  function costOf(link: Counted, from: Spot, to: Spot, half: number, chip: Spot, away: number, most: number): number {
    let cost = away;
    if (cost >= most) return cost;
    const curve = { from, to, mid: through(from, to, chip) }, on = ALONG.map(t => pointOn(curve, t));
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of on) {
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      if (q.x < 0 || q.x > width || q.y < 0) cost += THROUGH_NAME / 2;
    }
    const round = AVATAR / 2 + 4, side = NODE_W / 2 - 15;
    for (const { id, p, face: f } of agents) {
      if (cost >= most) return cost;
      if (id === link.a || id === link.b || x1 < p.x - side || x0 > p.x + side || y1 < f.y - round || y0 > p.y + NODE_H / 2) continue;
      if (on.some(q => (q.x - f.x) ** 2 + (q.y - f.y) ** 2 < round * round)) cost += THROUGH_FACE;
      else if (on.some(q => Math.abs(q.x - p.x) < side && q.y > f.y && q.y < p.y + NODE_H / 2)) cost += THROUGH_NAME;
    }
    const here = boxAt(chip, half), reach: Box = { x0, x1, y0, y1 }, inside = (b: Box, q: Spot) => q.x > b.x0 && q.x < b.x1 && q.y > b.y0 + 5 && q.y < b.y1 - 5;
    for (const l of drawn) {
      if (cost >= most) return cost;
      if ((meet(l.reach, here) && l.on.some(q => inside(here, q))) || (meet(reach, l.box) && on.some(q => inside(l.box, q)))) cost += ON_LINE;
    }
    return cost;
  }

  /** The best place for the count of a link: from the middle outwards, until no place further can be better. */
  function search(link: Counted, from: Spot, to: Spot): Spot {
    const half = chipWidth(link) / 2, middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    let best: Spot | null = null, least = Infinity, tried = 0;
    const look = (p: Spot) => {
      const away = Math.hypot(p.x - middle.x, p.y - middle.y);
      if (away >= least || !free(p, half)) return;
      tried++;
      const cost = costOf(link, from, to, half, p, away, least);
      if (cost < least) { least = cost; best = p; }
    };
    look(middle);
    // One free strip is always left: under the last agents, past the counts already there.
    const cols = Math.floor((width - 2 * half) / STEP), rows = Math.ceil((height + CHIP_H / 2) / STEP);
    const col = Math.min(cols, Math.max(0, Math.round((middle.x - half) / STEP))), row = Math.min(rows, Math.max(0, Math.round((middle.y - CHIP_H / 2) / STEP)));
    for (let r = 0; r <= Math.max(cols, rows); r++) {
      if (best && ((r - 1) * STEP >= least || tried >= TRIED + FAR)) break;
      const by = tried >= TRIED ? COARSE : 1;
      if (r % by) continue;
      for (let j = -r; j <= r; j += by) {
        if (row + j < 0 || row + j > rows) continue;
        // The whole of the first and last rows of the ring, the two ends of the others.
        for (let i = -r; i <= r; i += Math.abs(j) === r ? by : 2 * r || 1) if (col + i >= 0 && col + i <= cols) look({ x: half + (col + i) * STEP, y: CHIP_H / 2 + (row + j) * STEP });
      }
    }
    return best ?? { x: middle.x, y: height + CHIP_H / 2 };
  }

  const ends = [...links].sort((x, y) => (x.a + x.b < y.a + y.b ? -1 : 1)).flatMap(link => {
    const a = plan.at[link.a], b = plan.at[link.b];
    return a && b ? [{ link, from: faceOf(a), to: faceOf(b), had: prev.find(l => l.a === link.a && l.b === link.b) }] : [];
  });
  // Those that stay are there before one that looks for its place; a count as wide as before is where it was for sure.
  const rest = ends.filter(({ link, from, to, had }) => {
    if (!had || !sameSpot(had.from, from) || !sameSpot(had.to, to) || chipWidth(had) !== chipWidth(link) || !free(had.chip, chipWidth(link) / 2)) return true;
    draw(link, from, to, had.chip);
    return false;
  });
  for (const { link, from, to, had } of rest) {
    const half = chipWidth(link) / 2;
    const stay = had && sameSpot(had.from, from) && sameSpot(had.to, to) ? { x: Math.min(width - half, Math.max(half, had.chip.x)), y: had.chip.y } : null;
    draw(link, from, to, stay && free(stay, half) ? stay : search(link, from, to));
  }
  const rank = new Map(ends.map(({ link }, i) => [`${link.a} ${link.b}`, i]));
  return { lines: lines.sort((x, y) => rank.get(`${x.a} ${x.b}`)! - rank.get(`${y.a} ${y.b}`)!), height };
}
