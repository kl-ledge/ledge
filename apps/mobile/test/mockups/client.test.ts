import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PHONE_MOCKUP_PART_BYTES, type PhoneClientMessage, type PhoneServerMessage } from '@ledge/protocol';
import { createMockups, MOCKUP_ANSWER_MS } from '../../src/mockups/client';

afterEach(() => { vi.useRealTimers(); });
const KEY = 'A'.repeat(22);
/** A link to a PC that holds one page, `body`; `twist` alters or drops (null) what it answers. */
function pc(body: Buffer, twist: (m: PhoneServerMessage) => PhoneServerMessage | null = m => m) {
  const sent: PhoneClientMessage[] = [], on = new Set<(m: PhoneServerMessage) => void>(), subs = new Set<() => void>();
  let state: 'ready' | 'offline' = 'ready', unanswered = 0, most = 0;
  const say = (m: PhoneServerMessage) => { const t = twist(m); if (t) queueMicrotask(() => { unanswered--; for (const f of on) f(t); }); };
  const link = {
    state: () => state as never, subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; }, onMessage: (f: (m: PhoneServerMessage) => void) => { on.add(f); return () => { on.delete(f); }; },
    async send(m: PhoneClientMessage) {
      if (state !== 'ready') return false;
      sent.push(m);
      if (m.type !== 'mockup.close') most = Math.max(most, ++unanswered);
      if (m.type === 'mockup.open') say({ type: 'mockup.head', rid: m.rid, mime: 'text/html', size: body.length, parts: Math.ceil(body.length / PHONE_MOCKUP_PART_BYTES), sha256: createHash('sha256').update(body).digest('hex') });
      if (m.type === 'mockup.part') say({ type: 'mockup.data', rid: m.rid, n: m.n, data: body.subarray(m.n * PHONE_MOCKUP_PART_BYTES, (m.n + 1) * PHONE_MOCKUP_PART_BYTES).toString('base64') });
      if (m.type === 'mockups.list') say({ type: 'mockups.listing', rid: m.rid, items: [], more: 3 });
      return true;
    }
  };
  return { sent, link, most: () => most, fall() { state = 'offline'; for (const f of subs) f(); }, types: () => sent.map(m => m.type) };
}
const page = Buffer.from(`<p>${'é'.repeat(PHONE_MOCKUP_PART_BYTES)}</p>`);

describe('a mockup on the phone', () => {
  it('asks for one piece at a time, says how far it is, puts the page together and frees it', async () => {
    const p = pc(page), seen: number[] = [];
    const f = await createMockups(p.link).open(KEY, 'page', { onProgress: n => seen.push(n) });
    expect(f.kind).toBe('html');
    expect(Buffer.from(f.bytes).equals(page)).toBe(true);
    expect(p.most()).toBe(1);
    expect(seen).toEqual([0, PHONE_MOCKUP_PART_BYTES, 2 * PHONE_MOCKUP_PART_BYTES, page.length]);
    expect(p.types()).toEqual(['mockup.open', 'mockup.part', 'mockup.part', 'mockup.part', 'mockup.close']);
  });

  it.each<[string, (m: PhoneServerMessage) => PhoneServerMessage]>([
    ['a byte changed', m => (m.type === 'mockup.data' && m.n === 1 ? { ...m, data: `AAAA${m.data.slice(4)}` } : m)],
    ['a piece too short', m => (m.type === 'mockup.data' && m.n === 2 ? { ...m, data: 'AAAA' } : m)],
    ['another piece', m => (m.type === 'mockup.data' ? { ...m, n: m.n + 1 } : m)],
    ['more than it announced', m => (m.type === 'mockup.head' ? { ...m, size: 10, parts: 1 } : m)],
    ['a count of pieces its size does not make', m => (m.type === 'mockup.head' ? { ...m, parts: 18 } : m)],
    ['a kind it cannot show', m => (m.type === 'mockup.head' ? { ...m, mime: 'image/svg+xml' } : m)]
  ])('refuses %s', async (_, twist) => {
    const p = pc(page, twist);
    await expect(createMockups(p.link).open(KEY, 'page')).rejects.toMatchObject({ reason: 'damaged' });
    expect(p.types().at(-1)).toBe('mockup.close');
  });

  it('refuses a thumb past a thumb\'s size', async () => {
    await expect(createMockups(pc(Buffer.alloc(1024 * 1024 + 1)).link).open(KEY, 'thumb')).rejects.toMatchObject({ reason: 'damaged' });
  });

  it('gives the PC\'s reason', async () => {
    const p = pc(page, m => ('rid' in m ? { type: 'mockup.failed', rid: m.rid!, error: 'too_large' } : m));
    await expect(createMockups(p.link).open(KEY, 'page')).rejects.toMatchObject({ reason: 'too_large' });
  });

  it('cancelled: nothing more is asked, and the PC is told', async () => {
    const c = new AbortController(), p = pc(page);
    await expect(createMockups(p.link).open(KEY, 'page', { signal: c.signal, onProgress: n => { if (n) c.abort(); } })).rejects.toMatchObject({ reason: 'cancelled' });
    expect(p.types()).toEqual(['mockup.open', 'mockup.part', 'mockup.close']);
  });

  it('ends with the link, and with a PC that says nothing', async () => {
    const p = pc(page, () => null), going = createMockups(p.link).open(KEY, 'page');
    p.fall();
    await expect(going).rejects.toMatchObject({ reason: 'offline' });
    await expect(createMockups(p.link).list({ session: 's1' })).rejects.toMatchObject({ reason: 'offline' });
    vi.useFakeTimers();
    const silent = expect(createMockups(pc(page, () => null).link).list({ session: 's1' })).rejects.toMatchObject({ reason: 'timeout' });
    await vi.advanceTimersByTimeAsync(MOCKUP_ANSWER_MS);
    await silent;
  });

  it('lists, and gives the list\'s error', async () => {
    expect(await createMockups(pc(page).link).list({ card: 'c1' })).toEqual({ items: [], more: 3 });
    const p = pc(page, m => (m.type === 'mockups.listing' ? { ...m, error: 'unknown' } : m));
    await expect(createMockups(p.link).list({ card: 'c1' })).rejects.toMatchObject({ reason: 'unknown' });
  });
});
