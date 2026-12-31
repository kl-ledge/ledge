import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LINKS_MAX, LinksMessageSchema, type Session, type ThreadItem } from '@ledge/protocol';
import { paths } from '../src/paths.js';
import { DayLinks } from '../src/daemon/dayLinks.js';

type Sent = Extract<ThreadItem, { kind: 'sent' }>;
type Notice = Extract<ThreadItem, { kind: 'notice' }>;
type Received = Extract<ThreadItem, { kind: 'received' }>;
/** A moment of the test's day, in the machine's own time zone as the daemon counts it. */
const local = (h: number, m = 0, s = 0, day = 15) => new Date(2026, 9, day, h, m, s);
const DAY = '2026-10-15';
const sent = (id: string, peer: string | undefined, extra: Partial<Sent> = {}): Sent => ({ kind: 'sent', id, at: local(10).toISOString(), turn: 1, to: peer ?? 'all', ...(peer ? { peer } : {}), text: 'x', status: 'sending', ...extra });
const received = (id: string, peer: string, extra: Partial<Received> = {}): Received => ({ kind: 'received', id, at: local(10).toISOString(), turn: 1, from: peer, peer, text: 'x', ...extra });
const task = (id: string, peer: string, extra: Partial<Notice> = {}): Notice => ({ kind: 'notice', id, at: local(10).toISOString(), turn: 1, notice: 'other', task: 'k1', taskOp: 'give', outgoing: true, name: peer, peer, text: 'x', ...extra });
const session = (id: string, extra: Partial<Session> = {}): Session => ({
  id, name: id, tool: 'claude', cwd: '/w', project: 'w', title: id, tmuxSession: `ledge-${id}`, state: 'working', helpers: [],
  startedAt: local(8).toISOString(), lastActivityAt: local(8).toISOString(), source: 'launcher', ...extra
});

let file: string, clock: Date;
const open: DayLinks[] = [];
/** One daemon's counter on the test's file, loaded. */
async function start(seed: Array<[string, ThreadItem[]]> = []): Promise<DayLinks> {
  const links = new DayLinks({ file, now: () => clock });
  open.push(links);
  await links.load(() => seed);
  return links;
}
/** What the clients get, checked against the wire's schema: one bad link would make them drop the whole message. */
const told = (links: DayLinks, sessions: Session[] = []) => LinksMessageSchema.parse(links.message(sessions, () => null));
const counts = (links: DayLinks, sessions: Session[] = []) => told(links, sessions).links.map(l => [l.a, l.b, l.n]);

beforeEach(() => { file = join(mkdtempSync(join(tmpdir(), 'ledge-links-')), 'links.json'); clock = local(12); });
afterEach(() => { for (const l of open.splice(0)) l.stop(); vi.useRealTimers(); });

describe('DayLinks', () => {
  it('counts a message once through sending, delivered and read', async () => {
    const links = await start(); const changed = vi.fn(); links.onChange(changed);
    links.note('b', sent('t1', 'a'));
    links.note('b', sent('t1', 'a', { status: 'delivered' }));
    links.note('b', sent('t1', 'a', { status: 'read', received: 'recv-1-0' }));
    links.note('a', received('recv-1-0', 'b', { sent: 't1' }));
    expect(told(links)).toEqual({ type: 'links', day: DAY, links: [{ a: 'a', b: 'b', n: 1, at: local(10).toISOString() }] });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('adds both ways up, dated by the last message', async () => {
    const links = await start();
    links.note('a', sent('t1', 'b', { at: local(11).toISOString() }));
    links.note('b', sent('t2', 'a', { at: local(10).toISOString() }));
    expect(told(links).links).toEqual([{ a: 'a', b: 'b', n: 2, at: local(11).toISOString() }]);
  });

  it('counts one per recipient for a message to several', async () => {
    const links = await start();
    links.note('a', sent('t1', undefined, { status: 'delivered' }));
    links.note('b', received('recv-1-0', 'a'));
    links.note('c', received('recv-1-0', 'a'));
    expect(counts(links)).toEqual([['a', 'b', 1], ['a', 'c', 1]]);
  });

  it('does not count a failed one', async () => {
    const links = await start();
    links.note('a', sent('t1', 'b', { status: 'failed' }));
    expect(counts(links)).toEqual([]);
    links.note('a', sent('t2', 'b'));
    links.note('a', sent('t3', 'b', { at: local(11).toISOString() }));
    links.note('a', sent('t3', 'b', { at: local(11).toISOString(), status: 'failed' }));
    expect(told(links).links).toEqual([{ a: 'a', b: 'b', n: 1, at: local(10).toISOString() }]);
    links.note('a', sent('t2', 'b', { status: 'failed' }));
    expect(counts(links)).toEqual([]);
    // Sent again under the same id, this time for good.
    links.note('a', sent('t2', 'b', { status: 'delivered' }));
    expect(counts(links)).toEqual([['a', 'b', 1]]);
  });

  it('counts a task given once, and not its return', async () => {
    const links = await start();
    links.note('a', task('task-k1-0', 'b')); links.note('a', task('task-k1-0', 'b'));
    links.note('b', task('notice-1-0', 'a', { outgoing: undefined, taskOp: undefined })); // the other side of the same exchange
    expect(counts(links)).toEqual([['a', 'b', 1]]);
    for (const [i, taskOp] of (['done', 'refuse', 'cancel'] as const).entries()) links.note('b', task(`task-k1-${i + 1}`, 'a', { taskOp }));
    expect(counts(links)).toEqual([['a', 'b', 1]]);
    links.note('b', task('task-k1-9', 'c', { taskOp: 'pass' }));
    expect(counts(links)).toEqual([['a', 'b', 1], ['b', 'c', 1]]);
  });

  it("counts an OpenRig handoff once, on the giver's side", async () => {
    const links = await start();
    const row = (id: string, peer: string, extra: Partial<Notice> = {}) => task(id, peer, { task: undefined, taskOp: undefined, rig: { kind: 'handoff', raw: 'rig queue handoff' }, ...extra });
    links.note('a', row('t1', 'b')); links.note('a', row('t1', 'b', { status: 'delivered' }));
    links.note('b', row('rig-1-0', 'a', { outgoing: undefined }));
    expect(counts(links)).toEqual([['a', 'b', 1]]);
    links.note('a', row('t2', 'b')); links.note('a', row('t2', 'b', { status: 'refused' }));
    expect(counts(links)).toEqual([['a', 'b', 1]]);
  });

  it('counts once when the sender clears before the message is read', async () => {
    const links = await start();
    links.note('a', sent('t1', 'b')); links.note('a', sent('t1', 'b', { status: 'delivered' }));
    const late = received('recv-1-0', 'a', { at: local(10, 1).toISOString() });
    links.note('b', late); links.note('b', late);
    expect(counts(links)).toEqual([['a', 'b', 1]]);
    // Only one received item is that message; the next one, sent to several, is another.
    links.note('b', received('recv-2-0', 'a', { at: local(10, 2).toISOString() }));
    expect(counts(links)).toEqual([['a', 'b', 2]]);
    // Neither is one once the sent card was read.
    links.note('a', sent('t2', 'b')); links.note('a', sent('t2', 'b', { status: 'read' }));
    links.note('b', received('recv-3-0', 'a', { at: local(10, 3).toISOString() }));
    expect(counts(links)).toEqual([['a', 'b', 4]]);
    // The histories read again at a restart add nothing.
    await links.flush(); links.stop();
    expect(counts(await start([['b', [late]]]))).toEqual([['a', 'b', 4]]);
  });

  it('remembers over a restart which message is not read yet', async () => {
    const before = await start(); before.note('a', sent('t1', 'b')); await before.flush(); before.stop();
    const after = await start(); after.note('b', received('recv-1-0', 'a'));
    expect(counts(after)).toEqual([['a', 'b', 1]]);
  });

  it('counts neither a message to oneself nor an unreadable date', async () => {
    const links = await start();
    links.note('a', sent('t1', 'a'));
    links.note('a', sent('t2', 'b', { at: 'soon' }));
    expect(counts(links)).toEqual([]);
  });

  it('keeps counts over a restart and a /clear', async () => {
    const before = await start();
    before.note('a', sent('t1', 'b')); before.note('a', sent('t2', 'b'));
    await before.flush(); before.stop();
    const after = await start();
    expect(counts(after)).toEqual([['a', 'b', 2]]);
    after.note('a', sent('t2', 'b', { status: 'read' }));
    expect(counts(after)).toEqual([['a', 'b', 2]]);
  });

  it('takes back a message the restart failed', async () => {
    const before = await start();
    before.note('a', sent('t1', 'b')); before.note('a', sent('t2', 'b', { status: 'delivered' }));
    await before.flush(); before.stop();
    const after = await start([['a', [sent('t1', 'b', { status: 'failed' }), sent('t2', 'b', { status: 'delivered' })]]]);
    expect(counts(after)).toEqual([['a', 'b', 1]]);
  });

  it('recovers what a hard kill left unsaved', async () => {
    const before = await start(); before.note('a', sent('t1', 'b')); await before.flush();
    before.note('a', sent('t2', 'b')); before.stop(); // killed before its save
    const after = await start([['a', [sent('t1', 'b', { status: 'read' }), sent('t2', 'b', { status: 'delivered' })]]]);
    expect(counts(after)).toEqual([['a', 'b', 2]]);
  });

  it('counts a session found again under its id, whose items start over', async () => {
    const links = await start();
    links.note('a', received('rig-1-0', 'b'));
    links.note('a', received('rig-1-0', 'b')); // OpenRig typed the same block again
    expect(counts(links)).toEqual([['a', 'b', 1]]);
    links.note('a', received('rig-1-0', 'b', { at: local(11).toISOString() }));
    expect(counts(links)).toEqual([['a', 'b', 2]]);
  });

  it("seeds the first day from the histories, today's items only", async () => {
    const items: ThreadItem[] = [sent('t0', 'b', { at: local(23, 0, 0, 14).toISOString() }), sent('t1', 'b', { status: 'read' }), { kind: 'prompt', id: 'p', at: local(9).toISOString(), turn: 1, text: 'x' }];
    const links = await start([['a', items], ['b', [received('recv-1-0', 'a', { sent: 't1' })]]]);
    expect(counts(links)).toEqual([['a', 'b', 1]]);
    // The seeded start is kept: the next daemon no longer needs the histories.
    await links.flush(); links.stop();
    expect(counts(await start())).toEqual([['a', 'b', 1]]);
  });

  it("starts over from the histories when the file is another day's", async () => {
    const before = await start(); before.note('a', sent('t1', 'b')); await before.flush(); before.stop();
    clock = local(9, 0, 0, 16);
    const after = await start([['a', [sent('t1', 'b'), sent('t2', 'c', { at: local(8, 0, 0, 16).toISOString() })]]]);
    expect(told(after)).toMatchObject({ day: '2026-10-16', links: [{ a: 'a', b: 'c', n: 1 }] });
  });

  it('logs an unreadable file and rebuilds the day from the histories', async () => {
    // Not JSON (the parser quotes the file), then JSON the schema refuses.
    for (const [bad, kind] of [['{"private-text', 'SyntaxError'], [JSON.stringify({ day: DAY, links: [{ a: 'private-text', b: 'b', n: 'x', at: local(10).toISOString() }], seen: {} }), 'ZodError']] as const) {
      writeFileSync(file, bad);
      writeFileSync(paths().log, '');
      const links = await start([['a', [sent('t1', 'b')]]]);
      expect(counts(links)).toEqual([['a', 'b', 1]]);
      const logged = readFileSync(paths().log, 'utf8');
      expect(logged).toContain(`day's links unreadable, rebuilt from the histories: ${kind}\n`);
      expect(logged).not.toContain('private-text');
      links.stop();
    }
  });

  it('writes 1 s after the last change', async () => {
    const links = await start();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    links.note('a', sent('t1', 'b'));
    await vi.advanceTimersByTimeAsync(900);
    links.note('a', sent('t2', 'b'));
    await vi.advanceTimersByTimeAsync(900);
    expect(existsSync(file)).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    vi.useRealTimers();
    await vi.waitFor(() => expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ day: DAY, links: [{ a: 'a', b: 'b', n: 2 }], seen: { 'a/t1': {}, 'a/t2': {} } }));
  });

  it('saves under steady traffic', async () => {
    const links = await start();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    for (let i = 0; i < 12; i++) { links.note('a', sent(`t${i}`, 'b')); await vi.advanceTimersByTimeAsync(500); }
    links.stop(); vi.useRealTimers();
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
  });

  it('restarts at local midnight and tells it', async () => {
    vi.useFakeTimers({ now: local(23, 59, 59) });
    const links = new DayLinks({ file }); open.push(links);
    await links.load(() => []);
    links.note('a', sent('t1', 'b', { at: local(23, 59, 58).toISOString() }));
    const changed = vi.fn(); links.onChange(changed);
    await vi.advanceTimersByTimeAsync(1000);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(told(links)).toEqual({ type: 'links', day: '2026-10-16', links: [] });
    // Yesterday's message, read only now, is not today's.
    links.note('a', sent('t1', 'b', { at: local(23, 59, 58).toISOString(), status: 'read' }));
    expect(counts(links)).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('a clock moved back an hour the same day changes nothing', async () => {
    const links = await start(); links.note('a', sent('t1', 'b'));
    const changed = vi.fn(); links.onChange(changed);
    clock = local(11);
    links.note('a', sent('t1', 'b', { status: 'read' }));
    expect(counts(links)).toEqual([['a', 'b', 1]]);
    expect(changed).not.toHaveBeenCalled();
  });

  it("adds a relay's messages under the session that remains", async () => {
    const links = await start();
    links.note('old', sent('t1', 'b')); links.note('new', sent('t2', 'b')); links.note('old', sent('t3', 'new')); links.note('old', task('task-k1-1', 'new', { taskOp: 'pass' }));
    const sessions = [session('old', { state: 'exited', exitedAt: local(11).toISOString(), handover: { state: 'done', to: 'new' } as Session['handover'] }), session('new', { startedAt: local(11).toISOString() }), session('b')];
    expect(counts(links, sessions)).toEqual([['b', 'new', 2]]);
  });

  it('keeps the most recent links past the cap', async () => {
    const links = await start();
    const at = (i: number) => new Date(local(1).getTime() + i * 1000).toISOString();
    for (let i = 0; i <= LINKS_MAX; i++) links.note('a', sent(`t${i}`, `p${i}`, { at: at(i) }));
    const all = told(links).links;
    expect(all).toHaveLength(LINKS_MAX);
    expect(all.some(l => l.b === 'p0')).toBe(false);
    expect(all.some(l => l.b === `p${LINKS_MAX}`)).toBe(true);
  });
});
