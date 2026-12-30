/** Where the constellation puts its agents and its zones: pure, in board units, and never a function of time. */

export interface Spot { x: number; y: number }
/** A zone's size and its places; `at`: seat → its place's index. `hub`: the seat at the centre, null in a row or once it left. */
export interface ZonePlan { w: number; h: number; hub: string | null; slots: readonly Spot[]; at: ReadonlyMap<string, number> }

/** Up to this many agents stand in a row; more surround the one who talks most. */
const ROW_MAX = 3;
const ROW_START = 150, ROW_STEP = 230, ROW_MARGIN = 70, ROW_HEIGHT = 310;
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
    slots: seats.map((_, i) => ({ x: ROW_START + i * ROW_STEP, y: ROW_START })),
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

function planConstellation(seats: readonly string[], weight: (a: string, b: string) => number): ZonePlan {
  const weights = seats.map(() => seats.map(() => 0));
  for (let i = 1; i < seats.length; i++) for (let j = 0; j < i; j++) weights[i]![j] = weights[j]![i] = weight(seats[i]!, seats[j]!);
  const talk = weights.map(row => row.reduce((sum, w) => sum + w, 0));
  const [hub, ...others] = seats.map((_, i) => i).sort((a, b) => talk[b]! - talk[a]! || a - b);
  const count = others.length;
  const rx = Math.max(270, count * 56), ry = Math.max(230, count * 36);
  const centre: Spot = { x: rx + 140, y: ry + 125 };
  // An even count is turned by half a step, so that nobody stands right above or below the centre.
  const turn = -Math.PI / 2 + (count % 2 ? 0 : Math.PI / count);
  const ellipse = others.map((_, i) => {
    const angle = (i / count) * 2 * Math.PI + turn;
    return { x: centre.x + rx * Math.cos(angle), y: centre.y + ry * Math.sin(angle) };
  });
  const order = [hub!, ...bringTogether(others, weights, ellipse)];
  return {
    w: 2 * rx + 280, h: 2 * ry + 255, hub: seats[hub!]!, slots: [centre, ...ellipse],
    at: new Map(order.map((seat, place) => [seats[seat]!, place]))
  };
}

/**
 * The places of a zone's agents. Without `prev`, a full plan. With it nobody who is already placed moves, whatever the weights:
 * a leaver frees its place and a newcomer takes the free one closest to those it talks to; only a newcomer without any free place
 * has the zone planned again. The centre is for one who talks: a newcomer nobody wrote to yet takes it only when nothing else is free.
 */
export function planZone(seats: readonly string[], weight: (a: string, b: string) => number, prev?: ZonePlan): ZonePlan {
  const known = prev ? seats.filter(s => prev.at.has(s)) : [];
  if (prev && known.length === seats.length && known.length === prev.at.size) return prev;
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
  return { ...prev, hub, at };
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

/**
 * Where each zone starts: the first at the origin, the others stacked at its right. One moved by hand (`kept`) stays where it was
 * put, whatever appears, even over another moved by hand; its default place stays empty, so that taking it away moves nobody.
 * The others never land on a zone: one whose place is crowded slides down or right, whichever is shorter (down when equal).
 */
export function placeZones(zones: readonly { key: string; w: number; h: number }[], kept: Readonly<Record<string, Spot>>): Map<string, Spot> {
  const own = (key: string): Spot | undefined => (Object.hasOwn(kept, key) ? kept[key] : undefined);
  const spots = new Map<string, Spot>();
  const boxes: Box[] = zones.flatMap(({ key, w, h }) => { const o = own(key); return o ? [{ x: o.x, y: o.y, w, h }] : []; });
  const right = (zones[0]?.w ?? 0) + ZONE_GAP_X;
  let y = 0;
  for (const [i, { key, w, h }] of zones.entries()) {
    const wanted: Box = { ...(i === 0 ? { x: 0, y: 0 } : { x: right, y }), w, h };
    let box = wanted;
    if (!own(key)) {
      const down = slide(wanted, boxes, 'y'), aside = slide(wanted, boxes, 'x');
      box = down.y - wanted.y <= aside.x - wanted.x ? down : aside;
      boxes.push(box);
    }
    if (i > 0) y = box.y + h + ZONE_GAP_Y;
    spots.set(key, own(key) ?? { x: box.x, y: box.y });
  }
  return spots;
}
