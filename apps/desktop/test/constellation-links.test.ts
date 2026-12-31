import { describe, expect, it } from 'vitest';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Session, SessionLink, Task } from '@ledge/protocol';
import { boardLinks, CHIP_HALF, chipNear, chipOn, chipSpot, curveOf, HOT_MS, pointOn, type Curve } from '../src/atelier/constellation/links';

// Local times, as « today » is the local date.
const NOW = new Date(2026, 0, 5, 12, 0).getTime();
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const session = (id: string, extra: Partial<Session> = {}) => fakeSession(id, { name: id, state: 'idle', ...extra });
const sent = (from: string, peer: string | undefined, ms: number) =>
  session(from, { lastMessage: { id: `${from}-m`, to: peer ?? '?', ...(peer ? { peer } : {}), summary: 's', at: ago(ms) } });
const link = (a: string, b: string, n: number, ms: number): SessionLink => ({ a, b, n, at: ago(ms) });
const task = (id: string, giver: string, owner: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: id, giver, giverName: giver, owner, ownerName: owner, state: 'open', at: ago(0), updatedAt: ago(0), log: [], ...extra });
const self = (...ids: string[]) => new Map(ids.map(id => [id, id]));
const lines = (o: Partial<Parameters<typeof boardLinks>[0]> = {}) =>
  boardLinks({ links: [], sessions: [], tasks: [], drawn: self('local:a', 'local:b', 'local:c'), now: NOW, ...o });
const brief = (o: Partial<Parameters<typeof boardLinks>[0]> = {}) => lines(o).map(l => [l.a, l.b, l.count]);
const [A, B, C] = ['local:a', 'local:b', 'local:c'] as const;

describe('the lines of the board', () => {
  it('hot under ten minutes, then old', () => {
    expect(HOT_MS).toBe(600_000);
    const [fresh, old] = lines({ links: [link(A, B, 3, HOT_MS - 1), link(A, C, 2, HOT_MS)] });
    expect(fresh).toEqual({ key: `${A}\n${B}`, a: A, b: B, count: 3, at: NOW - HOT_MS + 1, hot: true, task: null, running: 0, waiting: 0 });
    expect([old!.count, old!.hot]).toEqual([2, false]);
  });

  it('a date ahead of the clock is hot only within ten minutes', () => {
    const [near, far] = lines({ links: [link(A, B, 3, 1 - HOT_MS), link(A, C, 2, -HOT_MS)] });
    expect([near!.hot, far!.hot]).toEqual([true, false]);
  });

  it('an open task has its line without any message', () => {
    const open = task('t', B, A, { state: 'taken' });
    expect(lines({ tasks: [open] })).toEqual([{ key: `${A}\n${B}`, a: A, b: B, count: 0, at: 0, hot: false, task: open, running: 1, waiting: 0 }]);
  });

  it('shows the latest open task of a pair, on the line of its messages', () => {
    const old = task('old', A, B, { updatedAt: ago(60_000) }), latest = task('new', B, A);
    const [line] = lines({ links: [link(A, B, 4, 0)], tasks: [latest, old] });
    expect([line!.count, line!.task?.id]).toEqual([4, 'new']);
  });

  it('counts every open task of a pair, both ways, taken or not; the closed ones are out', () => {
    const tasks = [task('t', A, B, { state: 'taken' }), task('u', B, A, { state: 'taken' }), task('v', A, B), task('w', A, B, { state: 'done' }), task('x', A, C)];
    expect(lines({ links: [link(A, B, 9, 0)], tasks }).map(l => [l.b, l.count, l.running, l.waiting])).toEqual([[B, 9, 2, 1], [C, 0, 0, 1]]);
  });

  it('counts the tasks of a whole relay chain under the session drawn', () => {
    const drawn = new Map([['local:a0', A], [A, A], [B, B]]);
    expect(lines({ drawn, tasks: [task('t', B, 'local:a0', { state: 'taken' }), task('u', A, B)] }).map(l => [l.running, l.waiting])).toEqual([[1, 1]]);
  });

  it('a task given back loses it', () => {
    for (const state of ['done', 'refused', 'dropped'] as const) expect(lines({ tasks: [task('t', A, B, { state })] })).toEqual([]);
  });

  it('a task handed on draws its line between its holder and its giver', () => {
    expect(brief({ tasks: [task('t', A, C, { log: [{ at: ago(0), by: 'b', what: '', op: 'pass', from: B, to: C }] })] })).toEqual([[A, C, 0]]);
  });

  it('a task with Ledge or with itself draws nothing', () => {
    expect(lines({ tasks: [task('t', 'ledge', A), task('u', A, A)] })).toEqual([]);
  });

  it('falls back on lastMessage with an older daemon', () => {
    // The peer is the daemon's own id: the fleet's is on the sender's machine. Both ways still count 1.
    const sessions = [sent(A, 'b', 1000), sent(B, 'a', 2000), sent(C, undefined, 0)];
    expect(lines({ links: null, sessions })).toEqual([{ key: `${A}\n${B}`, a: A, b: B, count: 1, at: NOW - 1000, hot: true, task: null, running: 0, waiting: 0 }]);
  });

  it('falls back per pair, beside a daemon that sends links', () => {
    const sessions = [sent(A, 'b', 0), sent(C, 'a', 0)];
    expect(brief({ links: [link(A, B, 5, 0)], sessions })).toEqual([[A, B, 5], [A, C, 1]]);
  });

  it('a message of another day is no line', () => {
    expect(lines({ links: null, sessions: [sent(A, 'b', 13 * 3_600_000)] })).toEqual([]);
  });

  it('no line to an agent that is not shown', () => {
    const links = [link(A, 'local:gone', 2, 0), link(A, B, 1, 0)];
    expect(brief({ links, drawn: self(A, C), sessions: [sent(C, 'gone', 0)], tasks: [task('t', C, 'local:gone')] })).toEqual([]);
  });

  it('adds up a relay chain under the session drawn, without a line to itself', () => {
    const drawn = new Map([['local:a0', A], [A, A], [B, B]]);
    const links = [link('local:a0', B, 2, 5000), link(A, B, 1, 1000), link(A, 'local:a0', 7, 0)];
    expect(lines({ links, drawn })).toEqual([{ key: `${A}\n${B}`, a: A, b: B, count: 3, at: NOW - 1000, hot: true, task: null, running: 0, waiting: 0 }]);
    expect(brief({ drawn, sessions: [sent('local:a0', 'b', 0)], tasks: [task('t', B, 'local:a0')] })).toEqual([[A, B, 1]]);
  });
});

/** The shortest distance from `spot` to the drawn curve. */
const clearance = (c: Curve, spot: { x: number; y: number }) =>
  Math.min(...Array.from({ length: 101 }, (_, i) => { const p = pointOn(c, i / 100); return Math.hypot(p.x - spot.x, p.y - spot.y); }));

describe('the curve', () => {
  const a = { x: 0, y: 0, r: 30 }, b = { x: 600, y: 0, r: 40 };

  it('is straight from ring to ring when nobody is near', () => {
    const c = curveOf(a, b, [{ x: 300, y: 95 }, { x: 30, y: 0 }, { x: 580, y: 0 }]);
    expect(c).toEqual({ from: { x: 36, y: 0 }, mid: { x: 295, y: 0 }, to: { x: 554, y: 0 } });
    expect(pointOn(c, 0.5)).toEqual({ x: 295, y: 0 });
  });

  it('the curve passes at least 60 px from an agent in the way', () => {
    for (const x of [180, 300, 420]) for (const y of [-94, -40, 0, 40, 94]) expect(clearance(curveOf(a, b, [{ x, y }]), { x, y })).toBeGreaterThanOrEqual(60);
    // It goes round on the other side of where the agent stands.
    expect(curveOf(a, b, [{ x: 300, y: 10 }]).mid.y).toBeLessThan(0);
    expect(curveOf(a, b, [{ x: 300, y: -10 }]).mid.y).toBeGreaterThan(0);
  });
});

describe('the count\'s place', () => {
  const c: Curve = { from: { x: 0, y: 0 }, mid: { x: 500, y: 0 }, to: { x: 1000, y: 0 } };
  const PLACES = [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8];
  const around = (t: number) => { const { x, y } = pointOn(c, t); return { x0: x - 1, y0: y - 1, x1: x + 1, y1: y + 1 }; };
  const covers = (spot: { x: number; y: number }, box: { x0: number; y0: number; x1: number; y1: number }) =>
    spot.x + CHIP_HALF.w > box.x0 && spot.x - CHIP_HALF.w < box.x1 && spot.y + CHIP_HALF.h > box.y0 && spot.y - CHIP_HALF.h < box.y1;

  it('is the middle of a free line', () => {
    expect(chipSpot(c, [])).toEqual({ x: 500, y: 0 });
  });

  it('a chip never covers a label when one of its places is free', () => {
    for (const free of PLACES) {
      // Labels on every other place, narrow enough to leave that one free.
      const taken = PLACES.filter(t => t !== free).map(around);
      const spot = chipSpot(c, taken)!;
      expect(taken.some(box => covers(spot, box))).toBe(false);
    }
  });

  it('leaves a label it only covers once enlarged', () => {
    const label = { x0: 540, y0: -5, x1: 560, y1: 5 };
    expect(chipSpot(c, [label])).toEqual({ x: 500, y: 0 });
    expect(chipSpot(c, [label], 2)).toEqual(pointOn(c, 0.42));
  });

  it('stands beside its line, as near as it can, when every place on it is covered', () => {
    const wall = { x0: -100, y0: -10, x1: 1100, y1: 10 };
    const spot = chipSpot(c, [wall])!;
    expect(covers(spot, wall)).toBe(false);
    expect(spot.x).toBe(500);
    expect(Math.abs(spot.y)).toBeLessThanOrEqual(40);
  });

  it('keeps off a circle, but not off the empty corners around it', () => {
    const round = { x: 500, y: 40, r: 30 };
    const spot = chipSpot(c, [round]);
    expect(spot).not.toEqual({ x: 500, y: 0 });
    expect(chipSpot(c, [{ x: 500 + CHIP_HALF.w + 22, y: CHIP_HALF.h + 22, r: 30 }])).toEqual({ x: 500, y: 0 });
  });

  it('leaves what waits for the user in sight when one agent stands right under the other', () => {
    // Zoomed out to 52 %: the first one's label and its « Your approval » fill what is between the two circles.
    const scale = 0.85 / 0.52, circle = 47;
    const above = { x0: -80 * scale, x1: 80 * scale, y0: circle, y1: circle + 66 * scale }, below = { x: 0, y: 227, r: circle };
    const spot = chipSpot({ from: { x: 0, y: 53 }, mid: { x: 0, y: 113 }, to: { x: 0, y: 174 } }, [{ x: 0, y: 0, r: circle }, above, below], scale, 24)!;
    const half = { w: 24 * scale, h: CHIP_HALF.h * scale };
    expect(spot.x - half.w >= above.x1 || spot.x + half.w <= above.x0 || spot.y - half.h >= above.y1).toBe(true);
    expect(Math.abs(spot.x), 'near enough to be that line’s').toBeLessThanOrEqual(110 * scale);
  });

  it('beside its line only where that line is the nearest; without such a place, nowhere', () => {
    const wall = { x0: -100, y0: -10, x1: 1100, y1: 10 }, along = (y: number): Curve => ({ from: { x: 0, y }, mid: { x: 500, y }, to: { x: 1000, y } });
    // Another line above: the count goes under.
    expect(chipSpot(c, [wall], 1, CHIP_HALF.w, [c, along(-40)])!.y).toBeGreaterThan(0);
    expect(chipSpot(c, [wall], 1, CHIP_HALF.w, [c, along(40)])!.y).toBeLessThan(0);
    // One on each side: anywhere it would be read as theirs.
    expect(chipSpot(c, [wall], 1, CHIP_HALF.w, [c, along(-40), along(40)])).toBeNull();
  });

  it('has no place when everything near its line is covered', () => {
    expect(chipSpot(c, [{ x0: -400, y0: -400, x1: 1400, y1: 400 }])).toBeNull();
  });

  it('a task\'s count goes beside its line rather than over a name, even nearer another line', () => {
    const wall = { x0: -100, y0: -10, x1: 1100, y1: 10 }, along = (y: number): Curve => ({ from: { x: 0, y }, mid: { x: 500, y }, to: { x: 1000, y } });
    expect(chipSpot(c, [wall], 1, CHIP_HALF.w, [c, along(-40), along(40)])).toBeNull();
    expect(covers(chipNear(c, [wall]), wall)).toBe(false);
  });

  it('asked for all the same, covers the edge of a label rather than its middle', () => {
    const c: Curve = { from: { x: 0, y: 0 }, mid: { x: 50, y: 0 }, to: { x: 100, y: 0 } };
    expect(chipOn(c, [{ x0: -20, y0: -200, x1: 50, y1: 200 }])).toEqual(pointOn(c, 0.8));
  });

  it('asked for all the same, covers as little as it can, nearest the middle', () => {
    const all = { x0: -100, y0: -200, x1: 1100, y1: 200 };
    expect(chipOn(c, [all])).toEqual({ x: 500, y: 0 });
    expect(chipOn(c, [all, around(0.5)])).toEqual(pointOn(c, 0.42));
  });
});
