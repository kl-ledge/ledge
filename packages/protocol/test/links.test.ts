import { describe, expect, it } from 'vitest';
import { heirsOf, mergeLinks, ServerMessageSchema, SessionLinkSchema, LinksMessageSchema, LINKS_MAX, type Session, type SessionLink } from '../src/index.js';

const hour = (n: number) => `2026-12-30T${String(n).padStart(2, '0')}:00:00.000Z`;
const T1 = hour(10);
const T2 = hour(11);

type Seat = Parameters<typeof heirsOf>[0][number] & Pick<Session, 'exitedAt'>;
const s = (id: string, over: Partial<Seat> = {}): Seat => ({ id, name: 'Ada', state: 'idle', startedAt: hour(1), machineId: 'm1', ...over });
/** Launched at hour 2n and closed an hour later, so that the next one starts after it closed. */
const ended = (id: string, n: number, over: Partial<Seat> = {}) => s(id, { state: 'exited', startedAt: hour(2 * n), exitedAt: hour(2 * n + 1), ...over });
const live = (id: string, n: number, over: Partial<Seat> = {}) => s(id, { startedAt: hour(2 * n), ...over });
const done = (to: string): Seat['handover'] => ({ state: 'done', to, at: T1 });
const from = (id: string): Seat['relieves'] => ({ id, name: 'Otto', at: T1 });
const l = (a: string, b: string, n: number, at: string): SessionLink => ({ a, b, n, at });
const one = () => 'p1';

describe('heirsOf', () => {
  it('follows a handover although the name changes', () => {
    expect([...heirsOf([s('a', { name: 'Otto', state: 'exited', handover: done('b') }), s('b', { name: 'Nova', relieves: from('a') })], one)]).toEqual([['a', 'b']]);
  });

  it('follows either side of a relief', () => {
    expect(heirsOf([s('a', { name: 'Otto', state: 'exited', handover: done('b') }), s('b', { name: 'Nova' })], one)).toEqual(new Map([['a', 'b']]));
    expect(heirsOf([s('a', { name: 'Otto', state: 'exited' }), s('b', { name: 'Nova', relieves: from('a') })], one)).toEqual(new Map([['a', 'b']]));
  });

  it('merges while the relief is launching', () => {
    const relieved = s('a', { name: 'Otto', handover: { state: 'launching', at: T1 } });
    expect(heirsOf([relieved, s('b', { name: 'Nova', relieves: from('a') })], one)).toEqual(new Map([['a', 'b']]));
  });

  it('a relieved session resumed by the user is its own seat again', () => {
    const heirs = heirsOf([s('a', { name: 'Otto', handover: done('b') }), s('b', { name: 'Nova', relieves: from('a') })], one);
    expect(heirs.size).toBe(0);
    expect(mergeLinks([l('a', 'b', 1, T1)], heirs)).toEqual([l('a', 'b', 1, T1)]);
  });

  it('breaks ties on the id, whatever the order given', () => {
    const reliefs = [s('a', { name: 'Otto', state: 'exited' }), s('b', { name: 'Nova', relieves: from('a') }), s('c', { name: 'Iris', relieves: from('a') })];
    const successors = [ended('x', 1), live('y', 2), live('z', 2)];
    for (const order of [(all: Seat[]) => all, (all: Seat[]) => [...all].reverse()]) {
      expect(heirsOf(order(reliefs), one)).toEqual(new Map([['a', 'b']]));
      expect(heirsOf(order(successors), one)).toEqual(new Map([['x', 'y']]));
    }
  });

  it('takes a session exited with no closing date as closed when it started', () => {
    expect(heirsOf([s('a', { state: 'exited' }), live('b', 1)], one)).toEqual(new Map([['a', 'b']]));
  });

  it('ignores a relief whose other session is not known', () => {
    expect(heirsOf([s('a', { handover: done('gone') }), s('b', { name: 'Nova', relieves: from('lost') })], one).size).toBe(0);
  });

  it('chains successive sessions of one name', () => {
    expect(heirsOf([ended('b1', 1), ended('b2', 2), live('b3', 3)], one)).toEqual(new Map([['b1', 'b3'], ['b2', 'b3']]));
  });

  it('follows three thousand sessions of one name quickly', () => {
    const minute = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString();
    const all = Array.from({ length: 3000 }, (_, i) => s(`s${i}`, { state: 'exited', startedAt: minute(2 * i), exitedAt: minute(2 * i + 1) }));
    all.push(s('last', { startedAt: minute(6000) }));
    const started = performance.now();
    const heirs = heirsOf(all, one);
    expect(performance.now() - started).toBeLessThan(200);
    expect(heirs.size).toBe(3000);
    expect(new Set(heirs.values())).toEqual(new Set(['last']));
  });

  it('gives the seat to the earliest successor, whatever the order given, case and accents aside', () => {
    const heirs = heirsOf([live('c', 3, { name: 'élise' }), live('b', 2, { name: 'ELISE ' }), ended('a', 1, { name: 'Élise' })], one);
    expect(heirs).toEqual(new Map([['a', 'b']]));
  });

  it('never merges two live sessions of one name', () => {
    expect(heirsOf([live('x', 1), live('y', 2)], one).size).toBe(0);
  });

  it('never merges a session launched before the previous one closed', () => {
    expect(heirsOf([s('x', { state: 'exited', startedAt: hour(1), exitedAt: hour(5) }), live('y', 1)], one).size).toBe(0);
  });

  it('takes an archived session as ended, closed when it exited or else when it was archived', () => {
    const archived = s('a', { startedAt: hour(1), archivedAt: hour(3) });
    expect(heirsOf([archived, live('b', 2)], one)).toEqual(new Map([['a', 'b']]));
    expect(heirsOf([archived, live('b', 1)], one).size).toBe(0);
    expect(heirsOf([{ ...archived, exitedAt: hour(1) }, live('b', 1)], one)).toEqual(new Map([['a', 'b']]));
  });

  it('never merges across machines or projects', () => {
    expect(heirsOf([ended('a', 1), live('b', 2, { machineId: 'm2' })], one).size).toBe(0);
    const by = (id: string) => (id === 'a' ? 'p1' : null);
    expect(heirsOf([ended('a', 1), live('b', 2)], by).size).toBe(0);
  });

  it('leaves a cycle alone, and whoever leads into it', () => {
    const cycle = [s('a', { name: 'A', handover: done('b') }), s('b', { name: 'B', handover: done('a') }), s('c', { name: 'C', handover: done('a') })];
    expect(heirsOf(cycle, one).size).toBe(0);
  });
});

describe('links', () => {
  it('adds up links under the heir and drops a link to oneself', () => {
    expect(mergeLinks([l('a', 'z', 2, T1), l('b', 'z', 3, T2), l('a', 'b', 1, T1)], new Map([['a', 'b']]))).toEqual([l('b', 'z', 5, T2)]);
  });

  it('keeps a < b once renamed, and the latest date whatever the order', () => {
    const links = [l('a', 'm', 1, T2), l('m', 'z', 1, T1)];
    expect(mergeLinks(links, new Map([['a', 'z']]))).toEqual([l('m', 'z', 2, T2)]);
    expect(links).toEqual([l('a', 'm', 1, T2), l('m', 'z', 1, T1)]);
  });

  it('is one of the server messages', () => {
    expect(ServerMessageSchema.safeParse({ type: 'links', day: '2026-12-30', links: [] }).success).toBe(true);
  });

  it('refuses a link out of order or without a message, a day that is not one, and too many links', () => {
    expect(SessionLinkSchema.safeParse(l('a', 'b', 1, T1)).success).toBe(true);
    expect(SessionLinkSchema.safeParse(l('b', 'a', 1, T1)).success).toBe(false);
    expect(SessionLinkSchema.safeParse(l('a', 'a', 1, T1)).success).toBe(false);
    expect(SessionLinkSchema.safeParse(l('a', 'b', 0, T1)).success).toBe(false);
    expect(LinksMessageSchema.safeParse({ type: 'links', day: 'today', links: [] }).success).toBe(false);
    expect(LinksMessageSchema.safeParse({ type: 'links', day: '2026-12-30', links: Array(LINKS_MAX + 1).fill(l('a', 'b', 1, T1)) }).success).toBe(false);
  });
});
