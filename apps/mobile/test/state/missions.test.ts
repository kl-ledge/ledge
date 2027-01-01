import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PhoneServerMessage } from '@ledge/protocol';
import { ACT_MS, createMissions, MISSIONS_KEY, noteKey, READ_MS, REASON_MS, REQUEST_KEY, type MissionsStore } from '../../src/state/missions';
import { UNCERTAIN_MS } from '../../src/state/operations';
import { createStore, type MobileStore } from '../../src/state/store';
import { fakeWork } from '../fakeWork';
import { fakeLink, MemoryStorage, snapshot } from './helpers';

const open: { missions: MissionsStore; store: MobileStore }[] = [];
afterEach(() => { for (const o of open.splice(0)) { o.missions.close(); o.store.close(); } vi.useRealTimers(); });

const snap = (offered = true) => { const s = snapshot([], 'WSL') as Extract<PhoneServerMessage, { type: 'snapshot' }>; return offered ? { ...s, daemon: { ...s.daemon, missions: true as const } } : s; };
function setup(offered = true, storage = new MemoryStorage(), at: Parameters<typeof fakeLink>[0] = 'ready') {
  const f = fakeLink(at);
  const store = createStore(f.link, storage);
  const missions = createMissions(f.link, store, storage);
  open.push({ missions, store });
  if (at === 'ready') f.deliver(snap(offered));
  return { ...f, store, missions, storage, state: () => missions.getState() };
}
const KEY = noteKey('card-cart', 'say_now', 'dev-front@boutique');
const tick = () => Promise.resolve();

describe('the board', () => {
  it('is asked once per link, kept for an offline start, and then not said to be live', () => {
    const t = setup();
    t.missions.follow(); t.missions.follow();
    expect(t.of('missions.watch')).toHaveLength(1);
    expect(t.state()).toMatchObject({ board: null, loading: true });
    t.deliver(fakeWork().board);
    expect(t.state()).toMatchObject({ live: true, loading: false });
    expect(t.state().board!.cards).toHaveLength(5);
    const again = setup(true, t.storage, 'pc_offline');
    again.missions.follow();
    expect(again.state()).toMatchObject({ live: false });
    expect(again.state().board!.cards.map(c => c.id)).toContain('card-pay');
    expect(t.storage.getItem(MISSIONS_KEY)).not.toBeNull();
  });
  it('is not asked of a PC that has none', () => {
    const t = setup(false);
    t.missions.follow();
    expect(t.of('missions.watch')).toHaveLength(0);
  });
  it('unanswered, says so and can be asked again; the last one stays', () => {
    vi.useFakeTimers();
    const t = setup();
    t.missions.follow();
    vi.advanceTimersByTime(READ_MS + 1);
    expect(t.state()).toMatchObject({ failed: true, loading: false });
    t.missions.retry();
    expect(t.of('missions.watch')).toHaveLength(2);
    expect(t.state().failed).toBe(false);
  });
  it('keeps its last cards while OpenRig is out of reach, not once it is gone', () => {
    const t = setup();
    t.missions.follow();
    t.deliver(fakeWork().board);
    t.deliver({ ...fakeWork().board, openrig: 'unreachable', cards: [], missions: [] });
    expect(t.state().board).toMatchObject({ openrig: 'unreachable' });
    expect(t.state().board!.cards).toHaveLength(5);
    t.deliver({ ...fakeWork().board, openrig: 'absent', cards: [], missions: [] });
    expect(t.state().board!.cards).toHaveLength(0);
  });
});

describe('a detail', () => {
  const answer = (t: ReturnType<typeof setup>, error?: string, rid = t.of('mission.show').at(-1)!.rid) =>
    t.deliver({ type: 'mission.detail', rid, id: 'card-cart', ...fakeWork().missions['card-cart']!, ...(error ? { error } : {}) });
  it('keeps what it showed while it is read again, and when the next read fails', () => {
    vi.useFakeTimers();
    const t = setup();
    t.missions.show('card-cart');
    expect(t.state().details['card-cart']).toEqual({ loading: true });
    answer(t);
    t.missions.show('card-cart');
    expect(t.state().details['card-cart']).toMatchObject({ loading: true, data: { id: 'card-cart' } });
    vi.advanceTimersByTime(READ_MS + 1);
    expect(t.state().details['card-cart']).toMatchObject({ loading: false, error: 'unavailable', data: { id: 'card-cart' } });
  });
  it('ignores the answer to an older read', () => {
    const t = setup();
    t.missions.show('card-cart');
    const first = t.of('mission.show')[0]!.rid;
    t.missions.show('card-cart');
    answer(t, undefined, first);
    expect(t.state().details['card-cart']).toEqual({ loading: true });
  });
  it('shows what a partial one has; another word shows nothing', () => {
    const t = setup();
    t.missions.show('card-cart'); answer(t, 'unknown_card');
    expect(t.state().details['card-cart']).toEqual({ loading: false, error: 'unknown_card' });
    t.missions.show('card-cart'); answer(t, 'partial');
    expect(t.state().details['card-cart']?.data?.error).toBe('partial');
  });
});

describe('what the person sends', () => {
  const note = (t: ReturnType<typeof setup>, text = 'Garde le total en bas') => { const end = t.missions.note('card-cart', 'say_now', text, 'dev-front@boutique'); const m = t.of('mission.note').at(-1)!; return { end, op: m.op, noteId: m.noteId }; };
  it('ends once the PC says so, whichever of its two messages comes first', async () => {
    for (const order of [['done', 'result'], ['result', 'done']]) {
      const t = setup();
      const { end, op } = note(t);
      t.deliver({ type: 'operation.result', op, status: 'received' });
      expect(t.state().acts[KEY]?.phase).toBe('received');
      for (const m of order) t.deliver(m === 'done' ? { type: 'mission.done', op, ok: true } : { type: 'operation.result', op, status: 'applied' });
      expect((await end).phase).toBe('done');
      expect(t.state().acts[KEY]?.phase).toBe('done');
    }
  });
  it('fails with the PC\'s word, whichever comes first', async () => {
    for (const order of [['done', 'result'], ['result', 'done']]) {
      const t = setup();
      const { end, op } = note(t);
      for (const m of order) t.deliver(m === 'done' ? { type: 'mission.done', op, ok: false, error: 'untypable' } : { type: 'operation.result', op, status: 'failed' });
      expect(await end).toMatchObject({ phase: 'failed', error: 'untypable' });
      expect(t.state().acts[KEY]).toMatchObject({ phase: 'failed', error: 'untypable' });
    }
  });
  it('is uncertain when the PC says so, says nothing, or never says why', () => {
    vi.useFakeTimers();
    const said = setup(); const a = note(said);
    said.deliver({ type: 'mission.done', op: a.op, ok: false, error: 'uncertain' });
    said.deliver({ type: 'operation.result', op: a.op, status: 'failed' });
    expect(said.state().acts[KEY]?.phase).toBe('uncertain');
    const silent = setup(); note(silent);
    vi.advanceTimersByTime(UNCERTAIN_MS + 1);
    expect(silent.state().acts[KEY]?.phase).toBe('uncertain');
    const slow = setup(); const c = note(slow);
    slow.deliver({ type: 'operation.result', op: c.op, status: 'received' });
    vi.advanceTimersByTime(UNCERTAIN_MS + 1);
    expect(slow.state().acts[KEY]?.phase).toBe('received');
    vi.advanceTimersByTime(ACT_MS);
    expect(slow.state().acts[KEY]?.phase).toBe('uncertain');
    const mute = setup(); const d = note(mute);
    mute.deliver({ type: 'operation.result', op: d.op, status: 'failed' });
    vi.advanceTimersByTime(REASON_MS + 1);
    expect(mute.state().acts[KEY]?.phase).toBe('uncertain');
  });
  it('is uncertain when the link falls, and a late end still settles it', async () => {
    const t = setup();
    const { end, op } = note(t);
    t.set('pc_offline');
    expect((await end).phase).toBe('uncertain');
    t.set('ready');
    t.deliver({ type: 'mission.done', op, ok: true });
    expect(t.state().acts[KEY]?.phase).toBe('done');
  });
  it('keeps the id of the same words sent again, even after a reload; other words, or words that arrived, take a new one', () => {
    const t = setup();
    const a = note(t);
    t.deliver({ type: 'mission.done', op: a.op, ok: false, error: 'uncertain' });
    const b = note(t);
    expect([b.noteId === a.noteId, b.op === a.op]).toEqual([true, false]);
    const reloaded = setup(true, t.storage);
    expect(note(reloaded).noteId).toBe(a.noteId);
    t.deliver({ type: 'mission.done', op: b.op, ok: false, error: 'conflict' });
    const other = note(t, 'Autre chose');
    expect(other.noteId).not.toBe(a.noteId);
    t.deliver({ type: 'mission.done', op: other.op, ok: true });
    expect(note(t, 'Autre chose').noteId).not.toBe(other.noteId);
  });
  it('sent again under the same id after the PC said uncertain, and takes a new one only when the person insists', () => {
    const t = setup();
    const a = note(t);
    t.deliver({ type: 'mission.done', op: a.op, ok: false, error: 'uncertain' });
    expect(t.state().acts[KEY]).toMatchObject({ phase: 'uncertain', told: true });
    void t.missions.note('card-cart', 'say_now', 'Garde le total en bas', 'dev-front@boutique', true);
    const b = t.of('mission.note').at(-1)!;
    expect(b.noteId).not.toBe(a.noteId);
    t.deliver({ type: 'mission.done', op: b.op, ok: false, error: 'uncertain' });
    expect(note(t).noteId).toBe(b.noteId);
  });
  it('sends nothing twice at once, and says what never left', async () => {
    const t = setup();
    void t.missions.request('Une page de retours'); void t.missions.request('Une page de retours');
    expect(t.of('mission.request')).toHaveLength(1);
    const off = setup(true, new MemoryStorage(), 'pc_offline');
    expect((await off.missions.request('x')).phase).toBe('unsent');
    expect(off.state().acts[REQUEST_KEY]?.phase).toBe('unsent');
    await tick();
  });
  it('forgets everything of a PC this phone is no longer linked to', () => {
    const t = setup();
    t.missions.follow();
    t.deliver(fakeWork().board); note(t);
    t.set('unpaired');
    expect(t.state()).toMatchObject({ board: null, acts: {}, details: {} });
    expect(t.storage.getItem(MISSIONS_KEY)).toBeNull();
  });
});
