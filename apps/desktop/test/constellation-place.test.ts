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
    expect(places(p)).toEqual({ a: { x: 150, y: 150 }, b: { x: 380, y: 150 }, c: { x: 610, y: 150 } });
    expect([p.w, p.h, p.hub]).toEqual([760, 310, null]);
    expect(planZone(['a'], silence)).toMatchObject({ w: 300, h: 310, hub: null });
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

  it("a leaver's place goes to the next one, nobody moves", () => {
    const p = planZone(names(6), talk({ 's0-s1': 3 }));
    const left = planZone(names(6).filter(s => s !== 's3'), silence, p);
    const { s3, ...others } = places(p);
    expect(places(left)).toEqual(others);
    expect([left.w, left.h]).toEqual([p.w, p.h]);
    expect(places(planZone([...left.at.keys(), 'new'], silence, left))).toEqual({ ...others, new: s3 });
  });

  it('a newcomer takes the free place closest to those it talks to', () => {
    const p = planZone(names(9), silence);
    const ring = names(9).filter(s => s !== p.hub);
    const gone = [ring[0]!, ring[4]!];
    const holes = planZone(names(9).filter(s => !gone.includes(s)), silence, p);
    for (const [friend, place] of [[ring[1]!, ring[0]!], [ring[5]!, ring[4]!]] as const) {
      const next = planZone([...holes.at.keys(), 'new'], talk({ [`new-${friend}`]: 4 }), holes);
      expect(spot(next, 'new')).toEqual(spot(p, place));
    }
  });

  it('the centre left empty has no hub until someone takes it', () => {
    const p = planZone(names(4), talk({ 's2-s0': 1, 's2-s1': 1 }));
    const left = planZone(['s0', 's1', 's3'], silence, p);
    expect([p.hub, left.hub]).toEqual(['s2', null]);
    expect(planZone(['s0', 's1', 's3', 'new'], silence, left).hub).toBe('new');
  });

  it("a relay keeps its seat's place, also when its first session is deleted", () => {
    // The seat id is the first session's: a relay changes nothing here. Once that session is deleted the seat takes another
    // id, in the same update, and the place just freed goes to it although another one was free and closer to its friend.
    const p = planZone(names(8), silence);
    const ring = names(8).filter(s => s !== p.hub);
    const hole = planZone(names(8).filter(s => s !== ring[0]), silence, p);
    const seats = [...hole.at.keys()].map(s => (s === ring[3] ? 'heir' : s));
    const after = planZone(seats, talk({ [`heir-${ring[1]!}`]: 50 }), hole);
    expect(spot(after, 'heir')).toEqual(spot(p, ring[3]!));
  });

  it('a row that grows keeps its first agents where they are', () => {
    const two = planZone(['a', 'b'], silence);
    expect(places(planZone(['new', 'b', 'a'], silence, two))).toEqual({ ...places(two), new: { x: 610, y: 150 } });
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
  const zones = [{ key: 'a', w: 760, h: 310 }, { key: 'b', w: 300, h: 310 }, { key: 'c', w: 530, h: 400 }];

  it('puts the first at the origin and stacks the others at its right', () => {
    expect([...placeZones(zones, {})]).toEqual([['a', { x: 0, y: 0 }], ['b', { x: 830, y: 0 }], ['c', { x: 830, y: 370 }]]);
  });

  it('a zone moved by hand stays', () => {
    const kept = { b: { x: -400, y: 25 } };
    expect(placeZones(zones, kept).get('b')).toEqual(kept.b);
    // The others do not move because one was.
    expect(placeZones(zones, kept).get('c')).toEqual({ x: 830, y: 370 });
    expect(placeZones(zones, { a: { x: 5, y: 5 } }).get('b')).toEqual({ x: 830, y: 0 });
    expect(placeZones([zones[2]!, zones[1]!], kept).get('b')).toEqual(kept.b);
  });
});
