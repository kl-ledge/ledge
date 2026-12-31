/** Where the constellation puts its agents and its zones: pure, in board units, and never a function of time. */

export interface Spot { x: number; y: number }
/** A zone's size and its places, one for each of its agents; `at`: seat → its place's index. `hub`: the seat at the centre, null in a row. */
export interface ZonePlan { w: number; h: number; hub: string | null; slots: readonly Spot[]; at: ReadonlyMap<string, number> }

/** Up to this many agents stand in a row; more surround the one who talks most. */
const ROW_MAX = 3;
/** The margins leave a lone agent's zone the width of its title, « Sans projet » and its « au calme ». */
const ROW_START = 170, ROW_Y = 150, ROW_STEP = 230, ROW_MARGIN = 110, ROW_HEIGHT = 310;
/** In a constellation the first place is the centre, the others follow around the ellipse. */
const CENTRE = 0;
/** Bounds the search for better neighbours: a real team settles in a few passes. */
const MAX_PASSES = 50;
/** A swap must shorten the lines by more than the rounding of their sum. */
const GAIN_MIN = 1e-6;

const distance = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.y - b.y);

/** A row; those `placed` before stand where they did, the others fill the places left, from the start. */
function planRow(seats: readonly string[], placed: ReadonlyMap<string, number>): ZonePlan {
  const at = new Map(seats.flatMap(s => { const place = placed.get(s); return place === undefined ? [] : [[s, place] as const]; }));
  const held = new Set(at.values());
  const free = seats.map((_, i) => i).filter(i => !held.has(i));
  for (const s of seats) if (!at.has(s)) at.set(s, free.shift()!);
  return {
    w: seats.length * ROW_STEP + ROW_MARGIN, h: ROW_HEIGHT, hub: null,
    slots: seats.map((_, i) => ({ x: ROW_START + i * ROW_STEP, y: ROW_Y })),
    at
  };
}

/** The order around the ellipse, improved by swapping pairs until no swap brings those who talk closer. `ring`: indexes in `weights`.
 *  The centre's lines are not weighed, as in the approved mockup: they would only pull its friends to the ellipse's flat sides. */
function bringTogether(ring: readonly number[], weights: readonly (readonly number[])[], spots: readonly Spot[]): number[] {
  const order = [...ring];
  const far = spots.map(a => spots.map(b => distance(a, b)));
  // What a swap of two places changes: only the lines of the two agents who move, and the one between them stays as long.
  const change = (i: number, j: number): number => {
    const a = weights[order[i]!]!, b = weights[order[j]!]!;
    let sum = 0;
    for (let k = 0; k < order.length; k++) {
      if (k !== i && k !== j) sum += (a[order[k]!]! - b[order[k]!]!) * (far[j]![k]! - far[i]![k]!);
    }
    return sum;
  };
  for (let pass = 0, moved = true; moved && pass < MAX_PASSES; pass++) {
    moved = false;
    for (let i = 1; i < order.length; i++) {
      for (let j = 0; j < i; j++) {
        if (change(i, j) >= -GAIN_MIN) continue;
        [order[i], order[j]] = [order[j]!, order[i]!];
        moved = true;
      }
    }
  }
  return order;
}

/** The places of `count` agents around a centre, which comes first. */
function ellipseOf(count: number): Pick<ZonePlan, 'w' | 'h' | 'slots'> {
  const rx = Math.max(270, count * 56), ry = Math.max(230, count * 36);
  const centre: Spot = { x: rx + 140, y: ry + 125 };
  // An even count is turned by half a step, so that nobody stands right above or below the centre.
  const turn = -Math.PI / 2 + (count % 2 ? 0 : Math.PI / count);
  const ellipse = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 2 * Math.PI + turn;
    return { x: centre.x + rx * Math.cos(angle), y: centre.y + ry * Math.sin(angle) };
  });
  return { w: 2 * rx + 280, h: 2 * ry + 255, slots: [centre, ...ellipse] };
}

function planConstellation(seats: readonly string[], weight: (a: string, b: string) => number): ZonePlan {
  const weights = seats.map(() => seats.map(() => 0));
  for (let i = 1; i < seats.length; i++) for (let j = 0; j < i; j++) weights[i]![j] = weights[j]![i] = weight(seats[i]!, seats[j]!);
  const talk = weights.map(row => row.reduce((sum, w) => sum + w, 0));
  const [hub, ...others] = seats.map((_, i) => i).sort((a, b) => talk[b]! - talk[a]! || a - b);
  const { slots, ...size } = ellipseOf(others.length);
  const order = [hub!, ...bringTogether(others, weights, slots.slice(1))];
  return {
    ...size, hub: seats[hub!]!, slots,
    at: new Map(order.map((seat, place) => [seats[seat]!, place]))
  };
}

/** Fewer agents than places: the zone closes up on those who stay, in the order they stood, each as near as can be to where it was. */
function closeUp(prev: ZonePlan, weight: (a: string, b: string) => number): ZonePlan {
  const stood = (seat: string): Spot => prev.slots[prev.at.get(seat)!]!;
  const seats = [...prev.at.keys()].sort((a, b) => prev.at.get(a)! - prev.at.get(b)!);
  if (seats.length <= ROW_MAX) {
    const across = seats.sort((a, b) => stood(a).x - stood(b).x || stood(a).y - stood(b).y);
    return planRow(across, new Map());
  }
  const talk = (seat: string) => seats.reduce((sum, other) => (other === seat ? sum : sum + weight(seat, other)), 0);
  const hub = prev.hub ?? seats.map(seat => ({ seat, talk: talk(seat) })).sort((a, b) => b.talk - a.talk)[0]!.seat;
  const ring = seats.filter(seat => seat !== hub);
  const { slots, ...size } = ellipseOf(ring.length);
  // The two centres are laid one on the other: only the way around it counts.
  const [was, now] = [prev.slots[CENTRE]!, slots[CENTRE]!];
  const placeOf = (i: number, turn: number) => 1 + (i + turn) % ring.length;
  const cost = (turn: number) => ring.reduce((sum, seat, i) => {
    const from = stood(seat), to = slots[placeOf(i, turn)]!;
    return sum + distance({ x: from.x - was.x, y: from.y - was.y }, { x: to.x - now.x, y: to.y - now.y });
  }, 0);
  const [best] = ring.map((_, turn) => ({ turn, cost: cost(turn) })).sort((a, b) => a.cost - b.cost || a.turn - b.turn);
  return { ...size, hub, slots, at: new Map([[hub, CENTRE], ...ring.map((seat, i) => [seat, placeOf(i, best!.turn)] as const)]) };
}

/**
 * The places of a zone's agents, as many as they are. Without `prev`, a full plan. With it, the same number of agents moves nobody,
 * whatever the weights: one who comes as another leaves takes the free place closest to those it talks to. Fewer close up in the order
 * they stood, unless `hold` keeps their places free for now; more have the zone planned again. The centre is for one who talks: a newcomer nobody wrote to yet takes it only when
 * nothing else is free.
 */
export function planZone(seats: readonly string[], weight: (a: string, b: string) => number, prev?: ZonePlan, hold = false): ZonePlan {
  const known = prev ? seats.filter(s => prev.at.has(s)) : [];
  if (prev && known.length === seats.length && known.length === prev.at.size && (hold || prev.slots.length === seats.length)) return prev;
  if (!prev || seats.length > prev.slots.length) {
    // A row only grows out of a shorter one, whose places it keeps.
    return seats.length > ROW_MAX ? planConstellation(seats, weight) : planRow(seats, prev?.at ?? new Map());
  }

  const { slots } = prev;
  const hasCentre = slots.length > ROW_MAX;
  const central = (place: number) => Number(hasCentre && place === CENTRE);
  const at = new Map(known.map(s => [s, prev.at.get(s)!]));
  const taken = new Set(at.values());
  const free = new Set([...slots.keys()].filter(place => !taken.has(place)));
  for (const seat of seats) {
    if (at.has(seat)) continue;
    const lines = [...at].map(([other, place]) => ({ w: weight(seat, other), to: slots[place]! }));
    const cost = (place: number) => lines.reduce((sum, l) => sum + l.w * distance(slots[place]!, l.to), 0);
    const best = [...free]
      .map(place => ({ place, cost: cost(place) }))
      .sort((a, b) => a.cost - b.cost || central(a.place) - central(b.place) || a.place - b.place)[0]!.place;
    at.set(seat, best);
    free.delete(best);
  }
  const hub = hasCentre ? [...at].find(([, place]) => place === CENTRE)?.[0] ?? null : null;
  const next = { ...prev, hub, at };
  return seats.length < slots.length && !hold ? closeUp(next, weight) : next;
}

const ZONE_GAP_X = 70, ZONE_GAP_Y = 60;
interface Box extends Spot { w: number; h: number }

/** Nearer than the usual gaps, on both axes. */
const crowds = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w + ZONE_GAP_X && b.x < a.x + a.w + ZONE_GAP_X && a.y < b.y + b.h + ZONE_GAP_Y && b.y < a.y + a.h + ZONE_GAP_Y;

/** `box` slid along one axis, just past whatever stands in its way. */
function slide(box: Box, others: readonly Box[], axis: 'x' | 'y'): Box {
  let at = box;
  for (let hit = others.find(o => crowds(at, o)); hit; hit = others.find(o => crowds(at, o))) {
    at = axis === 'x' ? { ...at, x: hit.x + hit.w + ZONE_GAP_X } : { ...at, y: hit.y + hit.h + ZONE_GAP_Y };
  }
  return at;
}

type Zone = Readonly<{ key: string; w: number; h: number }>;
/** The zones' keys, row by row. */
export type ZoneRows = readonly (readonly string[])[];
/** The frame the rows are made for: a constant, so that a window resized moves nothing. */
const FRAME_RATIO = 3 / 2;
/** The rows of a board are made again only for a scale this much larger. */
const REMAKE_GAIN = 1.15;

const widthOf = (row: readonly Zone[]): number => row.reduce((sum, z) => sum + z.w + ZONE_GAP_X, -ZONE_GAP_X);
const heightOf = (row: readonly Zone[]): number => Math.max(...row.map(z => z.h));
/** The height of the smallest frame that holds the rows: the smaller, the larger the scale. */
const frameOf = (rows: readonly (readonly Zone[])[]): number =>
  Math.max(Math.max(...rows.map(widthOf)) / FRAME_RATIO, rows.reduce((sum, row) => sum + heightOf(row) + ZONE_GAP_Y, -ZONE_GAP_Y));

/** The zones cut into rows, in their order, so that the whole fits the frame at the largest scale; the fewest rows when equal. */
function cutRows(zones: readonly Zone[]): (readonly Zone[])[] {
  // The widest row of the best cut is one of these runs of zones: for each, the lowest board no wider than it.
  const widths = new Set(zones.flatMap((_, from) => zones.slice(from).map((_, n) => widthOf(zones.slice(from, from + n + 1)))));
  let best: { rows: (readonly Zone[])[]; frame: number } | null = null;
  for (const limit of [...widths].sort((a, b) => b - a)) {
    /** For the first `n` zones: the lowest height and where its last row starts; none when one of them is wider than the limit. */
    const lowest: ({ height: number; from: number } | null)[] = [{ height: 0, from: 0 }];
    for (let to = 1; to <= zones.length; to++) {
      let found: { height: number; from: number } | null = null;
      let width = -ZONE_GAP_X, tallest = 0;
      for (let from = to - 1; from >= 0; from--) {
        width += zones[from]!.w + ZONE_GAP_X;
        if (width > limit) break;
        tallest = Math.max(tallest, zones[from]!.h);
        const before = lowest[from];
        if (!before) continue;
        const height = before.height + tallest + (from > 0 ? ZONE_GAP_Y : 0);
        if (!found || height < found.height) found = { height, from };
      }
      lowest.push(found);
    }
    if (!lowest[zones.length]) continue;
    const rows: (readonly Zone[])[] = [];
    for (let to = zones.length; to > 0; to = lowest[to]!.from) rows.unshift(zones.slice(lowest[to]!.from, to));
    const frame = frameOf(rows);
    if (!best || frame < best.frame || (frame === best.frame && rows.length < best.rows.length)) best = { rows, frame };
  }
  return best?.rows ?? [];
}

/** The rows of the board before, when it had the same zones and new ones would not enlarge it enough to move everybody. */
function rowsOf(zones: readonly Zone[], previous: ZoneRows | undefined): (readonly Zone[])[] {
  const made = cutRows(zones);
  const byKey = new Map(zones.map(z => [z.key, z]));
  const before = previous?.map(row => row.flatMap(key => byKey.get(key) ?? []));
  const same = before && previous!.flat().length === zones.length && before.flat().length === zones.length;
  return same && frameOf(before) < frameOf(made) * REMAKE_GAIN ? before : made;
}

/**
 * Where each zone starts, row by row: rows centred on x = 0 from y = 0 down, the zones of one aligned on their top. `previous`: the
 * rows of the board before, kept while the same zones are there, whatever their order now, unless new ones enlarge it clearly.
 *
 * A zone moved by hand (`kept`) stays where it was put, whatever appears, even over another moved by hand; its place in the rows
 * stays empty, so that taking it away moves nobody. The others never land on a zone: one whose place is crowded slides down or
 * right, whichever is shorter (down when equal).
 */
export function placeZones(zones: readonly Zone[], kept: Readonly<Record<string, Spot>>, previous?: ZoneRows): { spots: Map<string, Spot>; rows: ZoneRows } {
  const own = (key: string): Spot | undefined => (Object.hasOwn(kept, key) ? kept[key] : undefined);
  const spots = new Map<string, Spot>();
  const boxes: Box[] = zones.flatMap(({ key, w, h }) => { const o = own(key); return o ? [{ x: o.x, y: o.y, w, h }] : []; });
  const rows = zones.length === 0 ? [] : rowsOf(zones, previous);
  let y = 0;
  for (const row of rows) {
    let x = -widthOf(row) / 2;
    for (const { key, w, h } of row) {
      const wanted: Box = { x, y, w, h };
      let spot = own(key);
      if (!spot) {
        const down = slide(wanted, boxes, 'y'), aside = slide(wanted, boxes, 'x');
        const box = down.y - y <= aside.x - x ? down : aside;
        boxes.push(box);
        spot = { x: box.x, y: box.y };
      }
      spots.set(key, spot);
      x += w + ZONE_GAP_X;
    }
    y += heightOf(row) + ZONE_GAP_Y;
  }
  return { spots, rows: rows.map(row => row.map(z => z.key)) };
}
