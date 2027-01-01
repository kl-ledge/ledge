import { describe, expect, it } from 'vitest';
import { NODE_H, NODE_W, planZone, type Link } from '../../src/atelier/place';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${String(i).padStart(2, '0')}`);
/** Everyone talks to the first agent. */
const star = (all: string[]): Link[] => all.slice(1).map(b => ({ a: all[0]!, b }));

/** The width of a project on a 390 px phone, and on a tablet with its map alone. */
const WIDTHS = [366, 500];

describe('the places of a project on the map', () => {
  for (const width of WIDTHS) for (const n of [1, 2, 3, 7, 20]) {
    it(`${n} agents in ${width} px: no two overlap, names included, and none leaves the project`, () => {
      const all = ids(n), plan = planZone(all, star(all), width);
      expect(Object.keys(plan.at).sort()).toEqual(all);
      const spots = all.map(id => plan.at[id]!);
      for (const [i, p] of spots.entries()) {
        expect(p.x - NODE_W / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + NODE_W / 2).toBeLessThanOrEqual(width);
        expect(p.y - NODE_H / 2).toBeGreaterThanOrEqual(0);
        expect(p.y + NODE_H / 2).toBeLessThanOrEqual(plan.height);
        for (const q of spots.slice(i + 1)) {
          expect(Math.abs(p.x - q.x) >= NODE_W || Math.abs(p.y - q.y) >= NODE_H).toBe(true);
        }
      }
    });
  }

  it('keeps every agent where it was when only the links change', () => {
    const all = ids(7), before = planZone(all, [], 366);
    expect(planZone(all, star(all), 366, before.at).at).toEqual(before.at);
  });

  it('a newcomer moves nobody', () => {
    const all = ids(7), before = planZone(all.slice(0, 6), star(all.slice(0, 6)), 366);
    const after = planZone(all, star(all), 366, before.at);
    for (const id of all.slice(0, 6)) expect(after.at[id]).toEqual(before.at[id]);
  });

  it('draws the same map for the same agents, whatever order the links come in', () => {
    const all = ids(7), links = star(all);
    expect(planZone(all, [...links].reverse(), 366)).toEqual(planZone(all, links, 366));
  });
});
