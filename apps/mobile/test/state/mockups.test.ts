import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUSY_MS, createMockupDesk, sameMockup, type MockupDesk } from '../../src/state/mockups';
import { mock, mockupPc } from '../mockups/pc';
import { fakeLink } from './helpers';

let desk: MockupDesk | undefined;
let urls = 0;
beforeEach(() => { urls = 0; Object.assign(URL, { createObjectURL: vi.fn(() => `blob:${urls++}`), revokeObjectURL: vi.fn() }); });
afterEach(() => { desk?.close(); desk = undefined; });
const S = { session: 'a' };
const world = (items = [mock('one.html', { shots: [{ key: 's'.repeat(22), name: 'one.png' }] }), mock('two.html')]) => {
  const f = fakeLink('ready'), pc = mockupPc(f, { a: items });
  desk = createMockupDesk(f.link);
  return { f, pc, desk };
};
const go = (signal = new AbortController().signal) => ({ signal, onProgress: () => undefined });
const text = (b: { bytes: Uint8Array }) => new TextDecoder().decode(b.bytes);

describe('the lists', () => {
  it('are asked once per connection, however many screens want them, and again when told', async () => {
    const { pc, desk } = world();
    const [a, b] = await Promise.all([desk.load(S), desk.load(S)]);
    expect([a.items.length, b.items.length, pc.listed()]).toEqual([2, 2, 1]);
    await desk.load(S);
    expect(pc.listed()).toBe(1);
    await desk.load(S, { again: true });
    expect(pc.listed()).toBe(2);
  });

  it('keep what was known while they come again or fail, and a failed one can be asked again', async () => {
    const { f, pc, desk } = world();
    await desk.load(S);
    f.set('pc_offline');
    expect(desk.listing(S)?.items).toHaveLength(2);
    expect(await desk.load(S)).toMatchObject({ status: 'failed', why: 'offline', items: [{ name: 'one.html' }, { name: 'two.html' }] });
    f.set('ready');
    expect(await desk.load(S)).toMatchObject({ status: 'ready' });
    expect(pc.listed()).toBe(2);
  });

  it('are asked again past the age a screen allows, and not before', async () => {
    const { pc, desk } = world([mock('one.html')]);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await desk.load(S, { older: 1000 });
      vi.setSystemTime(Date.now() + 900);
      await desk.load(S, { older: 1000 });
      expect(pc.listed()).toBe(1);
      vi.setSystemTime(Date.now() + 200);
      await desk.load(S);
      expect(pc.listed()).toBe(1);
      await desk.load(S, { older: 1000 });
      expect(pc.listed()).toBe(2);
    } finally { vi.useRealTimers(); }
  });

  it('forget, with the link, what ties a mockup to its question: the PC may come back with other ties', async () => {
    const { f, pc, desk } = world([mock('one.html', { source: 'evidence', by: 'a@shop', ref: 'r1', givers: [{ by: 'a@shop', ref: 'r1' }, { by: 'b@shop', ref: 'r1' }] })]);
    await desk.load(S);
    f.set('pc_offline');
    expect(JSON.stringify(desk.listing(S))).not.toContain('r1');
    expect(desk.listing(S)?.items[0]).toMatchObject({ name: 'one.html', by: 'a@shop' });
    f.set('ready');
    expect((await desk.load(S)).items[0]).toMatchObject({ ref: 'r1' });
    expect(pc.listed()).toBe(2);
  });

  it('are forgotten, thumbs included, once the PC may be another one', async () => {
    const { f, desk } = world([mock('one.png')]);
    const [one] = (await desk.load(S)).items;
    desk.want(one!);
    await vi.waitFor(() => expect(desk.thumb(one!)).toBeDefined());
    f.set('unpaired');
    expect([desk.listing(S), desk.thumb(one!)]).toEqual([undefined, undefined]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:0');
  });

  it('keep the ones left out once shown, even after the link fell', async () => {
    const { f, pc, desk } = world();
    pc.more = 3;
    expect(await desk.load(S)).toMatchObject({ more: 3 });
    expect(await desk.load(S, { all: true })).toMatchObject({ more: 0 });
    f.set('pc_offline'); f.set('ready');
    expect(await desk.load(S)).toMatchObject({ more: 0 });
  });
});

describe('a page', () => {
  it('opens under this connection’s key when its own is from before the link fell', async () => {
    const { f, pc, desk } = world();
    const old = (await desk.load(S)).items[1]!;
    f.set('pc_offline'); pc.rekey(); f.set('ready');
    expect(text(await desk.open(S, old, go()))).toBe('<h1>two.html</h1>');
    expect([pc.listed(), pc.opened('page')]).toEqual([2, ['two.html']]);
  });

  it('asks for the list again when the PC forgot the key, once', async () => {
    const { pc, desk } = world();
    const old = (await desk.load(S)).items[1]!;
    pc.rekey();
    expect(text(await desk.open(S, old, go()))).toBe('<h1>two.html</h1>');
    pc.refused = { 'two.html': 'expired' };
    await expect(desk.open(S, desk.listing(S)!.items[1]!, go())).rejects.toMatchObject({ reason: 'expired' });
    expect(pc.listed()).toBe(3);
  });

  it('is gone when the new list no longer has it', async () => {
    const { pc, desk } = world();
    const old = (await desk.load(S)).items[1]!;
    pc.rekey(); pc.lists.a!.pop();
    await expect(desk.open(S, old, go())).rejects.toMatchObject({ reason: 'gone' });
    pc.rekey(); pc.lists.a!.push(mock('two.html', { missing: true }));
    await expect(desk.open(S, old, go())).rejects.toMatchObject({ reason: 'gone' });
    // Each time the refused key alone: the missing one is not tried.
    expect(pc.opened('page')).toHaveLength(2);
  });

  it('is one at a time: the one before is given back first', async () => {
    const { pc, desk } = world();
    const [one, two] = (await desk.load(S)).items;
    pc.hold = true;
    const first = desk.open(S, one!, go());
    first.catch(() => undefined);
    await vi.waitFor(() => expect(pc.held).toHaveLength(1));
    const second = desk.open(S, two!, go());
    await expect(first).rejects.toMatchObject({ reason: 'cancelled' });
    await vi.waitFor(() => expect(pc.held).toHaveLength(2));
    expect(pc.asked.map(m => m.type).slice(1)).toEqual(['mockup.open', 'mockup.part', 'mockup.close', 'mockup.open', 'mockup.part']);
    pc.go();
    expect(text(await second)).toBe('<h1>two.html</h1>');
  });

  it('fails at once while the link is down', async () => {
    const { f, desk } = world();
    const [one] = (await desk.load(S)).items;
    f.set('pc_offline');
    await expect(desk.open(S, one!, go())).rejects.toMatchObject({ reason: 'offline' });
  });
});

describe('the thumbs', () => {
  const pictures = ['a.png', 'b.png', 'c.png'].map(n => () => mock(n));

  it('come one at a time, only for what is shown and has one', async () => {
    const { pc, desk } = world([mock('plain.html'), mock('gone.png', { missing: true }), ...pictures.map(p => p())]);
    const { items } = await desk.load(S);
    pc.hold = true;
    desk.want(items[0]!); desk.want(items[1]!); desk.want(items[2]!); desk.want(items[3]!)();
    desk.want(items[4]!);
    await vi.waitFor(() => expect(pc.held).toHaveLength(1));
    expect(pc.opened('thumb')).toEqual(['a.png']);
    pc.go();
    await vi.waitFor(() => expect(desk.thumb(items[4]!)).toBe('blob:1'));
    expect(pc.opened('thumb')).toEqual(['a.png', 'c.png']);
  });

  it('wait while a page comes', async () => {
    const { pc, desk } = world([mock('page.html'), ...pictures.map(p => p())]);
    const { items } = await desk.load(S);
    pc.hold = true;
    const page = desk.open(S, items[0]!, go());
    await vi.waitFor(() => expect(pc.held).toHaveLength(1));
    desk.want(items[1]!);
    await Promise.resolve();
    expect(pc.opened('thumb')).toEqual([]);
    pc.go();
    await page;
    await vi.waitFor(() => expect(desk.thumb(items[1]!)).toBeDefined());
  });

  it('wait a moment when the PC has too many files open, then are asked again', async () => {
    const { pc, desk } = world(pictures.map(p => p()));
    pc.refused = { 'a.png': 'busy' };
    const { items } = await desk.load(S);
    desk.want(items[0]!);
    await vi.waitFor(() => expect(pc.asked.at(-1)!.type).toBe('mockup.close'));
    pc.refused = {};
    await new Promise(r => setTimeout(r, BUSY_MS / 2));
    expect(pc.opened('thumb')).toEqual(['a.png']);
    await vi.waitFor(() => expect(desk.thumb(items[0]!)).toBeDefined(), { timeout: 2 * BUSY_MS });
    expect(pc.opened('thumb')).toEqual(['a.png', 'a.png']);
  });

  it('are not asked twice for one the PC refused, and are freed in the end', async () => {
    const { pc, desk } = world(pictures.map(p => p()));
    pc.refused = { 'a.png': 'read_failed' };
    const { items } = await desk.load(S);
    desk.want(items[0]!); desk.want(items[1]!);
    await vi.waitFor(() => expect(desk.thumb(items[1]!)).toBeDefined());
    desk.want(items[0]!);
    expect(pc.opened('thumb')).toEqual(['a.png', 'b.png']);
    desk.close();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:0');
  });
});

it('the same mockup in a newer list: its title and date tell namesakes apart', () => {
  const old = mock('index.html', { title: 'B', at: '2026-12-01T10:00:00.000Z' });
  const list = [mock('index.html', { title: 'A' }), mock('index.html', { title: 'B' }), mock('index.html', { title: 'B', at: old.at }), mock('index.html', { title: 'B', at: old.at, source: 'project' })];
  expect(sameMockup(list, old)).toBe(list[2]);
  expect(sameMockup(list.slice(0, 2), old)).toBe(list[1]);
  expect(sameMockup([list[0]!], old)).toBe(list[0]);
  expect(sameMockup([list[3]!], old)).toBeUndefined();
});
