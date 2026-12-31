import { describe, expect, it } from 'vitest';
import { placeZones, planZone, type Spot, type ZonePlan } from '../src/atelier/constellation/place';

const names = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);
/** Messages between pairs, written « a-b »; both ways. */
const talk = (pairs: Record<string, number>) => (a: string, b: string) => pairs[`${a}-${b}`] ?? pairs[`${b}-${a}`] ?? 0;
const silence = () => 0;
const spot = (p: ZonePlan, seat: string): Spot => p.slots[p.at.get(seat)!]!;
const places = (p: ZonePlan) => Object.fromEntries([...p.at.keys()].sort().map(s => [s, spot(p, s)]));
const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

describe('planZone', () => {
  it('three agents in a row', () => {
    const p = planZone(['a', 'b', 'c'], silence);
    expect(places(p)).toEqual({ a: { x: 170, y: 150 }, b: { x: 400, y: 150 }, c: { x: 630, y: 150 } });
    expect([p.w, p.h, p.hub]).toEqual([800, 310, null]);
    expect(planZone(['a'], silence)).toMatchObject({ w: 340, h: 310, hub: null });
  });

  it('hub is the one who talks most', () => {
    const p = planZone(['a', 'b', 'c', 'd'], talk({ 'c-a': 2, 'c-b': 2, 'c-d': 1, 'a-b': 2 }));
    expect(p.hub).toBe('c');
    expect([p.w, p.h]).toEqual([820, 715]);
    expect(spot(p, 'c')).toEqual({ x: 410, y: 355 });
  });

  it('the ellipse grows with the agents', () => {
    const p = planZone(names(11), silence);
    expect([p.w, p.h]).toEqual([2 * 560 + 280, 2 * 360 + 255]);
    expect(p.slots).toHaveLength(11);
  });

  it('agents that talk are neighbours', () => {
    // `h` talks to everyone; a and b, c and d are given apart from each other.
    const p = planZone(['h', 'a', 'c', 'e', 'b', 'd'], talk({ 'h-a': 9, 'h-b': 9, 'h-c': 9, 'h-d': 9, 'h-e': 9, 'a-b': 5, 'c-d': 5 }));
    expect(p.hub).toBe('h');
    const gap = (x: string, y: string) => { const d = Math.abs(p.at.get(x)! - p.at.get(y)!); return Math.min(d, 5 - d); };
    expect([gap('a', 'b'), gap('c', 'd')]).toEqual([1, 1]);
  });

  it('leaves no pair whose swap would shorten the lines', () => {
    const seats = names(12);
    const weight = (a: string, b: string) => { const [i, j] = [Number(a.slice(1)), Number(b.slice(1))].sort((x, y) => x - y) as [number, number]; return (i * 7 + j * 13) % 5; };
    const p = planZone(seats, weight);
    // The hub's own lines are left out, as in the approved mockup: only neighbours around the ellipse are compared.
    const ring = seats.filter(s => s !== p.hub);
    const cost = (at: ReadonlyMap<string, number>) => ring.reduce((c, a, i) => c + ring.slice(0, i).reduce((d, b) => d + weight(a, b) * apart(p.slots[at.get(a)!]!, p.slots[at.get(b)!]!), 0), 0);
    const now = cost(p.at);
    for (const a of ring) for (const b of ring) {
      const swapped = new Map(p.at).set(a, p.at.get(b)!).set(b, p.at.get(a)!);
      expect(cost(swapped)).toBeGreaterThan(now - 0.01);
    }
  });

  it('same places whatever the weights once planned', () => {
    const seats = names(6);
    const p = planZone(seats, talk({ 's0-s1': 3 }));
    expect(planZone(seats, talk({ 's4-s5': 90, 's4-s2': 90 }), p)).toBe(p);
    expect(planZone([...seats].reverse(), silence, p)).toBe(p);
  });

  it('a zone takes the size of its agents again after an exit, down to a row and to one', () => {
    let here = names(9), p = planZone(here, silence);
    while (here.length > 1) {
      here = here.filter((_, i) => i !== Math.floor(here.length / 2));
      p = planZone(here, silence, p);
      const fresh = planZone(here, silence);
      expect([p.w, p.h, p.slots], `${here.length} agents`).toEqual([fresh.w, fresh.h, fresh.slots]);
      expect([...p.at.values()].sort((x, y) => x - y)).toEqual(here.map((_, i) => i));
    }
  });

  it('after an exit the centre stays, and the others keep their order around it', () => {
    const p = planZone(names(9), talk({ 's0-s1': 3 }));
    const ring = (q: ZonePlan) => [...q.at].filter(([, place]) => place !== 0).sort((a, b) => a[1] - b[1]).map(([s]) => s);
    const gone = ring(p)[3]!;
    const left = planZone(names(9).filter(s => s !== gone), silence, p);
    expect(left.hub).toBe(p.hub);
    const [was, now] = [ring(p).filter(s => s !== gone), ring(left)], turn = now.indexOf(was[0]!);
    expect([...now.slice(turn), ...now.slice(0, turn)]).toEqual(was);
    // Turned as little as can be: nobody goes across the zone.
    const from = (q: ZonePlan, s: string) => ({ x: spot(q, s).x - q.slots[0]!.x, y: spot(q, s).y - q.slots[0]!.y });
    for (const s of now) expect(apart(from(p, s), from(left, s)), s).toBeLessThan(p.w / 4);
  });

  it('one who comes as another leaves takes its place, nobody moves', () => {
    const p = planZone(names(6), talk({ 's0-s1': 3 }));
    const next = planZone([...names(6).filter(s => s !== 's3'), 'new'], silence, p);
    const { s3, ...others } = places(p);
    expect(places(next)).toEqual({ ...others, new: s3 });
    expect([next.w, next.h]).toEqual([p.w, p.h]);
  });

  it('a newcomer takes the free place closest to those it talks to', () => {
    const p = planZone(names(9), silence);
    const ring = names(9).filter(s => s !== p.hub), gone = [ring[0]!, ring[4]!];
    const next = planZone([...names(9).filter(s => !gone.includes(s)), 'x', 'y'], talk({ [`x-${ring[5]!}`]: 4, [`y-${ring[1]!}`]: 4 }), p);
    expect([spot(next, 'x'), spot(next, 'y')]).toEqual([spot(p, ring[4]!), spot(p, ring[0]!)]);
  });

  it('once the centre left, the one who talks most of those who stay takes it', () => {
    const p = planZone(names(6), talk({ 's2-s0': 9, 's2-s1': 9 }));
    expect(p.hub).toBe('s2');
    expect(planZone(['s0', 's1', 's3', 's4', 's5'], talk({ 's4-s0': 2, 's4-s1': 1 }), p).hub).toBe('s4');
  });

  it('a constellation that becomes a row reads from left to right as it stood', () => {
    const p = planZone(names(5), silence);
    const here = names(5).filter(s => s !== p.hub).slice(0, 3);
    const row = planZone(here, silence, p);
    expect([row.w, row.h, row.hub]).toEqual([800, 310, null]);
    const across = (q: ZonePlan) => [...here].sort((a, b) => spot(q, a).x - spot(q, b).x || spot(q, a).y - spot(q, b).y);
    expect(across(row)).toEqual(across(p));
  });

  it('a row that grows keeps its first agents where they are', () => {
    const two = planZone(['a', 'b'], silence);
    expect(places(planZone(['new', 'b', 'a'], silence, two))).toEqual({ ...places(two), new: { x: 630, y: 150 } });
  });

  it('a row that loses its first closes up, in its order', () => {
    const left = planZone(['b', 'c'], silence, planZone(['a', 'b', 'c'], silence));
    expect(places(left)).toEqual({ b: { x: 170, y: 150 }, c: { x: 400, y: 150 } });
  });

  it('a silent newcomer leaves the empty centre to one who talks', () => {
    const p = planZone(names(6), silence);
    const [hub, gone] = [p.hub!, names(6).find(s => s !== p.hub)!];
    const next = planZone([...names(6).filter(s => s !== hub && s !== gone), 'quiet', 'other'], silence, p);
    expect([spot(next, 'quiet'), next.hub]).toEqual([spot(p, gone), 'other']);
  });

  it('keeps its promises through a day of arrivals and departures', () => {
    let seed = 7;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const weight = (a: string, b: string) => (Number(a.slice(1)) * Number(b.slice(1)) * 31) % 5;
    let here = names(1), next = 1, plan = planZone(here, weight), largest = 0;
    for (let step = 0; step < 600; step++) {
      // Up to thirty, then down to one, and again, by one to three at a time, one update in five mixing both.
      const growing = Math.floor(step / 60) % 2 === 0;
      const mixed = random(5) === 0;
      if (!growing || mixed) for (let k = random(3) + 1; k > 0 && here.length > 1; k--) { const gone = random(here.length); here = here.filter((_, i) => i !== gone); }
      if (growing || mixed) for (let k = random(3) + 1; k > 0 && here.length < 30; k--) here = [...here, `s${next++}`];
      const was = plan;
      plan = planZone(here, weight, was);
      largest = Math.max(largest, here.length);
      expect([...plan.at.keys()].sort()).toEqual([...here].sort());
      expect(new Set(plan.at.values()).size).toBe(here.length);
      const spots = here.map(s => spot(plan, s));
      for (const [i, a] of spots.entries()) for (const b of spots.slice(0, i)) expect(apart(a, b)).toBeGreaterThanOrEqual(190);
      // The zone is always as large as its agents ask, and the same number moves nobody.
      expect(plan.slots).toHaveLength(here.length);
      if (here.length === was.slots.length) for (const s of here) if (was.at.has(s)) expect(plan.at.get(s)).toBe(was.at.get(s));
    }
    expect(largest).toBe(30);
  });

  it('plans again when no place is free', () => {
    const p = planZone([...names(5), 'new'], talk({ 'new-s1': 5, 'new-s2': 5 }), planZone(names(5), silence));
    expect([p.slots.length, p.at.size, p.hub]).toEqual([6, 6, 'new']);
  });

  it('plans thirty agents who all talk in under 20 ms', () => {
    const weight = (a: string, b: string) => (Number(a.slice(1)) * Number(b.slice(1)) * 31) % 17;
    planZone(names(30), weight);
    const runs = Array.from({ length: 5 }, () => { const t = performance.now(); planZone(names(30), weight); return performance.now() - t; });
    expect(Math.min(...runs)).toBeLessThan(20);
  });

  it('no two agents closer than 190 px for 1 to 30 agents', () => {
    for (let n = 1; n <= 30; n++) {
      const p = planZone(names(n), silence);
      expect(new Set(p.at.values()).size).toBe(n);
      for (const [i, a] of p.slots.entries()) {
        for (const b of p.slots.slice(0, i)) expect(apart(a, b)).toBeGreaterThanOrEqual(190);
        expect(a.x >= 100 && a.x <= p.w - 100 && a.y >= 100 && a.y <= p.h - 100).toBe(true);
      }
    }
  });
});

describe('placeZones', () => {
  type Zone = { key: string; w: number; h: number };
  const zone = (key: string, w: number, h: number): Zone => ({ key, w, h });
  const zones = [zone('a', 760, 310), zone('b', 300, 310), zone('c', 530, 400)];
  const spots = (...args: Parameters<typeof placeZones>) => placeZones(...args).spots;
  /** The scale at which these boxes fit a frame 1.5 wide and 1 high. */
  const scaleOf = (all: readonly Zone[], at: ReadonlyMap<string, Spot>) => {
    const side = (axis: 'x' | 'y', size: 'w' | 'h') => Math.max(...all.map(z => at.get(z.key)![axis] + z[size])) - Math.min(...all.map(z => at.get(z.key)![axis]));
    return 1 / Math.max(side('x', 'w') / 1.5, side('y', 'h'));
  };
  const five = [zone('tall', 820, 715), zone('wide', 800, 310), zone('two', 570, 310), zone('duo', 570, 310), zone('one', 340, 310)];

  it('lays rows centred on each other, zones of a row aligned on their top', () => {
    const { rows, spots: at } = placeZones(zones, {});
    expect(rows).toEqual([['a', 'b'], ['c']]);
    expect([...at]).toEqual([['a', { x: -565, y: 0 }], ['b', { x: 265, y: 0 }], ['c', { x: -265, y: 370 }]]);
    expect(placeZones([], {})).toEqual({ rows: [], spots: new Map() });
    expect(placeZones([zones[0]!], {}).spots.get('a')).toEqual({ x: -380, y: 0 });
  });

  it('five uneven zones fill a 3:2 frame', () => {
    const { rows, spots: at } = placeZones(five, {});
    expect(rows).toEqual([['tall', 'wide'], ['two', 'duo', 'one']]);
    // Against the first with all the others stacked at its right.
    const stack = new Map(five.map((z, i) => [z.key, i === 0 ? { x: 0, y: 0 } : { x: 890, y: (i - 1) * 370 }]));
    expect(scaleOf(five, at) / scaleOf(five, stack)).toBeGreaterThan(1.25);
  });

  it('no other row breaks in the same order fit at a larger scale', () => {
    let seed = 3;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let run = 0; run < 60; run++) {
      const all = Array.from({ length: 1 + random(7) }, (_, i) => zone(`z${i}`, 340 + random(6) * 230, 310 + random(4) * 200));
      const { rows, spots: at } = placeZones(all, {});
      expect(rows.flat()).toEqual(all.map(z => z.key));
      let best = 0;
      for (let breaks = 0; breaks < 2 ** (all.length - 1); breaks++) {
        const made: Zone[][] = [[]];
        all.forEach((z, i) => { if (i > 0 && breaks & (1 << (i - 1))) made.push([]); made.at(-1)!.push(z); });
        const w = Math.max(...made.map(r => r.reduce((sum, z) => sum + z.w + 70, -70))), h = made.reduce((sum, r) => sum + Math.max(...r.map(z => z.h)) + 60, -60);
        best = Math.max(best, 1 / Math.max(w / 1.5, h));
      }
      expect(scaleOf(all, at)).toBeCloseTo(best, 10);
    }
  });

  it('a zone that grows sends nobody to another row', () => {
    const { rows } = placeZones(five, {});
    // It now has the most agents, so it comes first in the order, and yet stays in its row.
    const grown = [zone('duo', 800, 310), five[0]!, five[1]!, five[2]!, five[4]!];
    expect(placeZones(grown, {}).rows).not.toEqual(rows);
    const next = placeZones(grown, {}, rows);
    expect(next.rows).toEqual(rows);
    // The other row has not moved at all.
    for (const key of ['tall', 'wide']) expect(next.spots.get(key)).toEqual(spots(five, {}).get(key));
  });

  it('the rows are made again for a clearly larger scale, or when a zone appears or leaves', () => {
    const line = [five.map(z => z.key)];
    expect(placeZones(five, {}, line).rows).toEqual([['tall', 'wide'], ['two', 'duo', 'one']]);
    const { rows } = placeZones(five, {});
    expect(placeZones(five.slice(1), {}, rows)).toEqual(placeZones(five.slice(1), {}));
    const more = [...five, zone('new', 340, 310)];
    expect(placeZones(more, {}, rows)).toEqual(placeZones(more, {}));
  });

  it('a zone moved by hand stays', () => {
    const kept = { b: { x: -1400, y: 25 } };
    expect(spots(zones, kept).get('b')).toEqual(kept.b);
    // The place it left stays empty: the others do not move.
    for (const key of ['a', 'c']) expect(spots(zones, kept).get(key)).toEqual(spots(zones, {}).get(key));
    // Another zone that appears, first or not, does not move it, nor does another one moved by hand onto it.
    expect(spots([zone('new', 900, 900), ...zones], kept).get('b')).toEqual(kept.b);
    expect(spots(zones, { ...kept, a: { x: -1380, y: 30 } })).toEqual(new Map([['a', { x: -1380, y: 30 }], ['b', kept.b], ['c', { x: -265, y: 370 }]]));
  });

  it('a zone never lands on one moved by hand', () => {
    const boxes = [...zones, zone('d', 300, 310)];
    // A small nudge of the first pushes its neighbour aside, not under it.
    expect(spots(zones, { a: { x: -560, y: 0 } }).get('b')).toEqual({ x: 270, y: 0 });
    const clear = (p: ReadonlyMap<string, Spot>, kept: Record<string, Spot>) => boxes.every((m, i) => boxes.slice(0, i).every(n => {
      const s = p.get(m.key)!, t = p.get(n.key)!;
      return (m.key in kept && n.key in kept) || s.x >= t.x + n.w + 70 || t.x >= s.x + m.w + 70 || s.y >= t.y + n.h + 60 || t.y >= s.y + m.h + 60;
    }));
    for (const key of ['a', 'b', 'c', 'd']) for (let x = -1500; x <= 1500; x += 150) for (let y = -600; y <= 1500; y += 150) {
      const kept = { [key]: { x, y }, ...(key === 'c' ? {} : { c: { x: 300, y: 200 } }) };
      expect(clear(spots(boxes, kept), kept), `${key} at ${x}, ${y}`).toBe(true);
    }
  });
});
