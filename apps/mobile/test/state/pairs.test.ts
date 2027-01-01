import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhonePairsState, PhoneServerMessage } from '@ledge/protocol';
import { createPairs, pairKey, READ_MS } from '../../src/state/pairs';
import { createStore } from '../../src/state/store';
import { answerWork, fakeWork, WORK_SESSIONS } from '../fakeWork';
import { fakeLink, MemoryStorage, snapshot } from './helpers';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const pc = (pairs = true): PhoneServerMessage => {
  const s = snapshot(WORK_SESSIONS) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  return { ...s, daemon: { ...s.daemon, ...(pairs ? { pairs: true as const } : {}) } };
};
function start(o: { pairs?: boolean } = {}) {
  const f = fakeLink('ready'), store = createStore(f.link, new MemoryStorage()), pairs = createPairs(f.link, store), work = fakeWork();
  f.deliver(pc(o.pairs));
  /** The PC answers what was asked and not answered yet. */
  let done = 0;
  const answer = () => { for (const m of f.sent.slice(done)) for (const r of answerWork(work, m) ?? []) f.deliver(r); done = f.sent.length; };
  return { ...f, store, pairs, work, answer };
}

describe('the links between agents, followed from the PC', () => {
  it('asks once, and keeps what the PC sends then', () => {
    const t = start();
    t.pairs.watch();
    t.pairs.watch();
    expect(t.of('pairs.watch')).toHaveLength(1);
    expect(t.pairs.getState().links).toBeNull();
    t.answer();
    expect(t.pairs.getState().links).toEqual(t.work.pairs.links);
    const next: PhonePairsState = { ...t.work.pairs, links: [] };
    t.deliver(next);
    expect(t.pairs.getState().links).toEqual([]);
  });

  it('asks nothing of a PC that does not send them', () => {
    const t = start({ pairs: false });
    t.pairs.watch();
    const close = t.pairs.open('w1', 'w2');
    expect([...t.of('pairs.watch'), ...t.of('pair.show')]).toEqual([]);
    close();
  });

  it('asks again on a new link, once its snapshot came', () => {
    const t = start();
    t.pairs.watch();
    t.answer();
    t.set('handshaking');
    expect(t.pairs.getState().links).toHaveLength(2);
    t.set('ready');
    expect(t.of('pairs.watch')).toHaveLength(1);
    t.deliver(pc());
    expect(t.of('pairs.watch')).toHaveLength(2);
  });

  it('forgets them, and what was read, when the PC is back at a version that sends none', () => {
    const t = start();
    t.pairs.watch();
    t.pairs.open('w1', 'w2');
    t.answer();
    t.set('handshaking');
    t.set('ready');
    t.deliver(pc(false));
    expect(t.pairs.getState()).toEqual({ links: null, partial: false, details: {} });
    vi.advanceTimersByTime(2 * READ_MS);
    expect(t.pairs.getState().details).toEqual({});
  });

  it('forgets the links with the PC', () => {
    const t = start();
    t.pairs.watch();
    t.answer();
    t.set('signed_out');
    expect(t.pairs.getState().links).toBeNull();
  });
});

describe('the conversation of two agents', () => {
  const key = pairKey('w2', 'w1');
  it('reads the pair in the order of the contract, whoever is named first', () => {
    const t = start();
    t.pairs.open('w2', 'w1');
    expect(t.of('pair.show')).toMatchObject([{ a: 'w1', b: 'w2' }]);
    expect(t.pairs.getState().details[key]).toEqual({ loading: true });
    t.answer();
    expect(t.pairs.getState().details[key]).toMatchObject({ loading: false, data: { messages: [{ id: 'w2/m3' }, { id: 'w1/m2' }, { id: 'w2/m1' }] } });
  });

  it('says it cannot be read once the PC has been silent too long, and can be asked again', () => {
    const t = start();
    t.pairs.open('w1', 'w2');
    vi.advanceTimersByTime(READ_MS);
    expect(t.pairs.getState().details[key]).toEqual({ loading: false, error: 'unavailable' });
    t.pairs.retry('w1', 'w2');
    t.answer();
    expect(t.pairs.getState().details[key]?.data?.messages).toHaveLength(3);
    expect(t.pairs.getState().details[key]?.error).toBeUndefined();
  });

  it('reads it again while it is open when its link changes, keeping what is shown; not once closed', () => {
    const t = start();
    t.pairs.watch();
    const close = t.pairs.open('w1', 'w2');
    t.answer();
    const changed = (n: number): PhonePairsState => ({ ...t.work.pairs, links: t.work.pairs.links.map(l => (l.a === 'w1' ? { ...l, n } : l)) });
    t.deliver(changed(4));
    expect(t.of('pair.show')).toHaveLength(2);
    expect(t.pairs.getState().details[key]).toMatchObject({ loading: true, data: { messages: [{}, {}, {}] } });
    t.answer();
    // Another pair's link is not this one's.
    t.deliver({ ...changed(4), links: changed(4).links.map(l => (l.a === 'w2' ? { ...l, open: 9 } : l)) });
    expect(t.of('pair.show')).toHaveLength(2);
    close();
    t.deliver(changed(5));
    expect(t.of('pair.show')).toHaveLength(2);
  });

  it('a task taken changes no count: an open pair is read again from time to time', () => {
    const t = start();
    t.pairs.open('w1', 'w2');
    t.answer();
    vi.advanceTimersByTime(30_000);
    expect(t.of('pair.show')).toHaveLength(2);
  });

  it('ignores an answer older than the last question', () => {
    const t = start();
    t.pairs.open('w1', 'w2');
    t.pairs.retry('w1', 'w2');
    const [first, last] = t.of('pair.show');
    t.deliver({ type: 'pair.detail', rid: last!.rid, messages: [], tasks: [] });
    t.deliver({ type: 'pair.detail', rid: first!.rid, messages: [], tasks: [], error: 'unavailable' });
    expect(t.pairs.getState().details[key]).toMatchObject({ loading: false, data: { messages: [] } });
    expect(t.pairs.getState().details[key]?.error).toBeUndefined();
  });

  it('opened offline, it is read once the PC is back', () => {
    const t = start();
    t.set('pc_offline');
    t.pairs.open('w1', 'w2');
    expect(t.of('pair.show')).toEqual([]);
    t.set('ready');
    t.deliver(pc());
    expect(t.of('pair.show')).toHaveLength(1);
  });

  it('closed, it listens to nothing', () => {
    const t = start(), before = t.listening();
    t.pairs.close();
    expect(t.listening()).toBeLessThan(before);
  });
});
