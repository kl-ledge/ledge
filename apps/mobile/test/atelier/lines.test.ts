import { describe, expect, it } from 'vitest';
import { chipWidth, CHIP_H, planLines, pointOn, type Line } from '../../src/atelier/lines';
import { AVATAR, FACE_Y, NODE_H, NODE_W, planZone, type Link, type Spot } from '../../src/atelier/place';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${String(i).padStart(2, '0')}`);
const counted = (l: Link) => ({ ...l, n: 12, open: 2 });
const star = (all: string[]) => all.slice(1).map(b => counted({ a: all[0]!, b }));
const ring = (all: string[]) => all.map((id, i) => [id, all[(i + 1) % all.length]!].sort()).map(([a, b]) => counted({ a: a!, b: b! }));

interface Box { x0: number; x1: number; y0: number; y1: number }
const apart = (p: Box, q: Box) => p.x1 <= q.x0 || q.x1 <= p.x0 || p.y1 <= q.y0 || q.y1 <= p.y0;
const chipBox = (l: Line): Box => ({ x0: l.chip.x - chipWidth(l) / 2, x1: l.chip.x + chipWidth(l) / 2, y0: l.chip.y - CHIP_H / 2, y1: l.chip.y + CHIP_H / 2 });
const face = (p: Spot) => ({ x: p.x, y: p.y - NODE_H / 2 + FACE_Y });
/** What an agent covers: its round, then its name and its line of state under it. */
const boxes = (p: Spot): Box[] => [
  { x0: p.x - AVATAR / 2, x1: p.x + AVATAR / 2, y0: face(p).y - AVATAR / 2, y1: face(p).y + AVATAR / 2 },
  { x0: p.x - NODE_W / 2, x1: p.x + NODE_W / 2, y0: face(p).y + AVATAR / 2, y1: p.y + NODE_H / 2 }
];

describe('the links of a project on the map', () => {
  for (const width of [296, 366, 500]) for (const [what, links] of [['a star', star], ['a ring', ring]] as const) for (const n of [3, 7, 20]) {
    it(`${what} of ${n} in ${width} px: each count stands alone, off the agents, inside the project, on its own line`, () => {
      const all = ids(n), plan = planZone(all, links(all), width), { lines } = planLines(plan, links(all), width);
      expect(lines).toHaveLength(links(all).length);
      for (const [i, l] of lines.entries()) {
        const box = chipBox(l);
        expect(box.x0).toBeGreaterThanOrEqual(0);
        expect(box.x1).toBeLessThanOrEqual(width);
        for (const p of Object.values(plan.at)) for (const b of boxes(p)) expect(apart(box, b)).toBe(true);
        for (const q of lines.slice(i + 1)) expect(apart(box, chipBox(q))).toBe(true);
        const near = Math.min(...Array.from({ length: 101 }, (_, k) => pointOn(l, k / 100)).map(p => Math.hypot(p.x - l.chip.x, p.y - l.chip.y)));
        expect(near).toBeLessThan(6);
      }
    });
  }

  it('two agents side by side: the count is in the middle of a straight line', () => {
    const links = [counted({ a: 'a', b: 'b' })], plan = planZone(['a', 'b'], links, 366);
    const [line] = planLines(plan, links, 366).lines;
    expect(line!.chip).toEqual({ x: (plan.at.a!.x + plan.at.b!.x) / 2, y: face(plan.at.a!).y });
  });

  it('goes round an agent that stands between the two', () => {
    const at = { a: { x: 76, y: 71 }, b: { x: 250, y: 71 }, c: { x: 424, y: 71 } };
    const [line] = planLines({ height: 142, at }, [counted({ a: 'a', b: 'c' })], 500).lines;
    const round = face(at.b);
    for (let k = 0; k <= 50; k++) { const p = pointOn(line!, k / 50); expect(Math.hypot(p.x - round.x, p.y - round.y)).toBeGreaterThan(AVATAR / 2); }
  });

  it('in a full project, goes round the two agents in between, and no count sits on the line of another link', () => {
    // Three rows, 188 px apart: the two at the ends of the middle one talk past the two between them, the first two talk together.
    const row = (y: number, names: string[]) => names.map((n, i) => [n, { x: 132 + i * 264, y }] as const);
    const at = Object.fromEntries([...row(71, ['h', 'i', 'j', 'k']), ...row(259, ['a', 'b', 'c', 'd']), ...row(447, ['l', 'm', 'n', 'o'])]);
    const { lines } = planLines({ height: 518, at }, [counted({ a: 'a', b: 'b' }), counted({ a: 'a', b: 'd' }), counted({ a: 'i', b: 'l' }), counted({ a: 'h', b: 'm' })], 1056);
    for (const l of lines) {
      const along = Array.from({ length: 101 }, (_, k) => pointOn(l, k / 100));
      for (const [id, spot] of Object.entries(at)) if (id !== l.a && id !== l.b) for (const p of along) expect(Math.hypot(p.x - face(spot).x, p.y - face(spot).y), `${l.a}-${l.b} by ${id}`).toBeGreaterThan(AVATAR / 2);
      for (const q of lines) if (q !== l) { const b = chipBox(q); for (const p of along) expect(p.x > b.x0 + 12 && p.x < b.x1 - 12 && p.y > b.y0 + 5 && p.y < b.y1 - 5, `${l.a}-${l.b} under ${q.a}-${q.b}`).toBe(false); }
    }
  });

  it('leaves out a link whose agent is not in the project', () => {
    expect(planLines(planZone(['a'], [], 366), [counted({ a: 'a', b: 'z' })], 366).lines).toEqual([]);
  });

  const mesh = (all: string[]) => [...new Set(all.flatMap((a, i) => [7 * i + 3, i + 1].map(k => [a, all[k % all.length]!].sort().join(' '))))]
    .map(k => k.split(' ') as [string, string]).filter(([a, b]) => a !== b).slice(0, all.length).map(([a, b]) => counted({ a, b }));
  const placesOf = (lines: Line[]) => lines.map(l => [l.a, l.b, l.chip]);

  it('a count that gains a digit moves no other, and its own no further than it must', () => {
    const all = ids(60), links = mesh(all), plan = planZone(all, links, 366), before = planLines(plan, links, 366).lines;
    for (const i of [0, 17, 42]) {
      const grown = links.map((l, k) => (k === i ? { ...l, n: 1234 } : l)), after = planLines(plan, grown, 366, before).lines;
      const others = (lines: Line[]) => placesOf(lines.filter(l => l.a !== links[i]!.a || l.b !== links[i]!.b));
      expect(others(after)).toEqual(others(before));
      for (const [k, l] of after.entries()) for (const m of after.slice(k + 1)) expect(apart(chipBox(l), chipBox(m))).toBe(true);
    }
  });

  it('a count that grows stays where it is while it has the room there, even off the middle of its line', () => {
    const at = { a: { x: 100, y: 73 }, b: { x: 500, y: 73 } }, one = counted({ a: 'a', b: 'b' }), [line] = planLines({ height: 146, at }, [one], 600).lines;
    const aside = { ...line!, chip: { x: 260, y: 36 } };
    expect(planLines({ height: 146, at }, [{ ...one, n: 1234 }], 600, [aside]).lines[0]!.chip).toEqual(aside.chip);
  });

  it('agents that moved have their links drawn again', () => {
    const all = ids(7), links = star(all), old = planLines(planZone(all, links, 500), links, 500).lines, plan = planZone(all, links, 366);
    expect(planLines(plan, links, 366, old)).toEqual(planLines(plan, links, 366));
  });

  // The bound is some ten times what it takes here; before, it took far more than that bound.
  it('looks near the middle first: 60 agents and 60 links cost a bounded work', () => {
    const all = ids(60), links = mesh(all), plan = planZone(all, links, 366);
    expect(links.length).toBe(60);
    const t0 = performance.now();
    for (let i = 0; i < 5; i++) planLines(plan, links, 366);
    expect((performance.now() - t0) / 5).toBeLessThan(150);
  });
});
