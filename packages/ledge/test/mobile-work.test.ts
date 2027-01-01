import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  LINKS_MAX, mergeLinks, heirsOf, parseBoardCards, PHONE_PAIR_ITEMS_MAX, PhoneServerMessageSchema, PLAIN_MAX,
  type BoardCard, type ClientMessage, type PhoneMissionDetail, type PhoneMissionsBoard, type PhonePairDetail, type PhonePairsState, type PhoneServerMessage, type Projects,
  type ServerMessage, type Session, type SessionLink, type Task, type ThreadItem
} from '@ledge/protocol';
import { evidenceKey } from '../src/mobile/mockups.js';
import { phoneBadge, toPhoneSession } from '../src/mobile/project.js';
import { homesOf, maskOf, withoutPlaces } from '../src/mobile/places.js';
import { phoneBoard, phoneMission } from '../src/mobile/work.js';
import { flush, mk, setup, stopAll } from './helpers/gateway.js';

// Between agents and missions on the phone (docs/contracts/mobile-rework-contract.md, §1, §3, §4).

afterEach(() => { stopAll(); vi.useRealTimers(); });

const at = (m: number) => new Date(Date.UTC(2027, 0, 1, 9, m)).toISOString();
const DAY = '2027-01-01';
type G = ReturnType<typeof setup>;
const all = <T extends PhoneServerMessage['type']>(g: G, type: T, dev = 'dev1') => g.got(dev).filter((m): m is Extract<PhoneServerMessage, { type: T }> => m.type === type);
const last = <T extends PhoneServerMessage['type']>(g: G, type: T, dev = 'dev1') => all(g, type, dev).at(-1)!;
/** What the phone gets passes its own schema and fits a frame. */
const checked = <T extends PhoneServerMessage>(m: T): T => {
  expect(PhoneServerMessageSchema.safeParse(m).error).toBeUndefined();
  expect(Buffer.byteLength(JSON.stringify(m), 'utf8')).toBeLessThanOrEqual(PLAIN_MAX);
  return m;
};

describe('places of the PC', () => {
  it('leaves only the last name of an absolute path, and nothing else changes', () => {
    expect(withoutPlaces('see /home/me/shop/docs/a.html, ~/notes/b.md and C:\\Users\\me\\c.png')).toBe('see …/a.html, …/b.md and …/c.png');
    expect(withoutPlaces('file:///home/me/a.html (/mnt/c/x/y.txt) `/tmp/z`')).toBe('…/a.html (…/y.txt) `…/z`');
    for (const same of ['https://example.com/home/a', 'the route /fr/ and and/or 1/2', 'docs/mockups/cart.html', 'GET /api/queue']) expect(withoutPlaces(same)).toBe(same);
  });
  it('reads a path with spaces, glued to what is before it, or of another shape', () => {
    for (const [said, kept] of [
      ['in C:\\Users\\Zoé Martin\\Documents\\a.txt now', 'in …/a.txt now'], ['see /mnt/c/Users/Zoé Martin/a.txt now', 'see …/a.txt now'],
      ['open "/mnt/c/Users/zoé martin/My notes/b c.txt" now', 'open "…/b c.txt" now'], ["open 'C:\\Users\\zoé martin' now", "open '…' now"],
      ['cwd:/home/zoe/shop', 'cwd:…/shop'], ['-I/home/zoe/include', '-I…/include'], ['--dir=/home/zoe/x', '--dir=…/x'],
      ['vscode://file/home/zoe/a.ts:12', '…/a.ts:12'], ['//wsl.localhost/Ubuntu/home/zoe/a.ts', '…/a.ts'], ['\\\\wsl.localhost\\Ubuntu\\home\\zoe\\a.ts', '…/a.ts'],
      ['/c/Users/zoe/a.ts', '…/a.ts'], ['in /home/zoe.', 'in ….'], ['/home/zoe/ and /Users/zoe', '… and …'], ['C:\\Users\\zoe', '…']
    ] as const) expect(withoutPlaces(said), said).toBe(kept);
    for (const same of ['src/home/page.tsx', 'apps/Users/list.ts', 'https://example.com/Users/zoe/x', 'say "no" or "yes"', 'd\'accord']) expect(withoutPlaces(same)).toBe(same);
  });
  it('takes away the person\'s own home first, wherever it is, and the roots of their projects', () => {
    const mask = maskOf({ homes: homesOf({ home: '/data/people/zoe', env: { PATH: '/usr/bin:/mnt/c/Users/Zoé Martin/AppData/bin' } }), roots: ['/workspace/shop', 'D:\\dev\\shop'] });
    for (const [said, kept] of [
      ['/data/people/zoe', '…'], ['x/data/people/zoe/a.ts', 'x…/a.ts'], ['C:\\Users\\zoé martin\\a.txt', '…/a.txt'], ['/c/users/Zoé Martin', '…'],
      ['~/.claude/projects/-data-people-zoe-shop', '…/…-shop'], ['in /workspace/other/b.ts', 'in …/b.ts'], ['/workspaces/b.ts', '/workspaces/b.ts']
    ] as const) expect(mask(said), said).toBe(kept);
    expect(withoutPlaces('/workspace/other/b.ts')).toBe('/workspace/other/b.ts');
  });
  it('leaves the words alone when the home is a folder of its own at the root', () => {
    const mask = maskOf({ homes: homesOf({ home: '/root', env: {} }), roots: [] });
    for (const same of ['run as a non-root user', 'src/root/a.ts', 'https://example.com/root/a']) expect(mask(same)).toBe(same);
    expect(mask('in /root/shop/a.ts or /root')).toBe('in …/a.ts or …');
  });
  it('stays quick on a long text', () => {
    for (const long of ['x', '/home/', '/home/a ', 'C:', 'C:\\Users\\a ', '~/a', '\\\\', '"/home/a ', "'C:\\a ", 'a://', '/mnt/c/Users/A B ', 'a.b-'].map(x => x.repeat(Math.ceil(200_000 / x.length))).concat(`/home/a${'.'.repeat(200_000)}x`)) {
      const from = performance.now();
      withoutPlaces(long);
      expect(performance.now() - from, long.slice(0, 20)).toBeLessThan(400);
    }
  });
});

describe('a session\'s question', () => {
  const reply = { text: 'Done in /home/me/shop.\n\nShall I open /home/me/shop/a.md?', at: at(1) };
  it('follows the daemon\'s flag, without a path', () => {
    expect(toPhoneSession(mk('a', { state: 'idle', lastReply: reply, asks: true }), at(0)).asks).toEqual({ text: 'Shall I open …/a.md?' });
    expect(toPhoneSession(mk('a', { state: 'idle', lastReply: reply }), at(0)).asks).toBeUndefined();
    expect(toPhoneSession(mk('a', { state: 'idle', asks: true }), at(0)).asks).toBeUndefined();
  });
  it('is the one the daemon kept, whatever the agent said since to another one', () => {
    const s = mk('a', { state: 'idle', lastReply: { text: 'Got it.', at: at(2) }, asks: true, question: 'In `/home/me/shop/a.md`, shall I go on?' });
    expect(toPhoneSession(s, at(0)).asks).toEqual({ text: 'In …/a.md, shall I go on?' });
    expect(toPhoneSession({ ...s, asks: undefined }, at(0)).asks).toBeUndefined();
  });
  it('counts in no badge', () => {
    expect(phoneBadge([mk('a', { state: 'idle', lastReply: reply, asks: true })], [])).toBe(phoneBadge([mk('a', { state: 'idle', lastReply: reply })], []));
  });
});

const task = (id: string, giver: string, owner: string, x: Partial<Task> = {}): Task => ({
  id, title: `Task ${id}`, giver, giverName: giver, owner, ownerName: owner, state: 'taken', at: at(1), updatedAt: at(2),
  log: [{ at: at(1), by: giver, what: 'given', op: 'give', from: giver, to: owner }], ...x
});
const sent = (id: string, peer: string, m: number, x: Partial<Extract<ThreadItem, { kind: 'sent' }>> = {}): ThreadItem =>
  ({ kind: 'sent', id, at: at(m), turn: 1, to: peer, peer, text: `text ${id}`, status: 'read', ...x }) as ThreadItem;
const received = (id: string, peer: string, m: number, x: Partial<Extract<ThreadItem, { kind: 'received' }>> = {}): ThreadItem =>
  ({ kind: 'received', id, at: at(m), turn: 1, from: peer, peer, text: `text ${id}`, ...x }) as ThreadItem;

/** A gateway whose daemon counts `links` and holds `tasks`, both of which a test may change. */
function pairs(o: { links?: SessionLink[]; tasks?: Task[]; sessions?: Session[] } = {}) {
  const world = { links: o.links ?? [], tasks: o.tasks ?? [] };
  const g: G = setup({ tasks: () => world.tasks, deps: {
    pairs: { links: () => ({ type: 'links', day: DAY, links: mergeLinks(world.links, heirs()) }), heirs: () => heirs() }
  } });
  const heirs = () => heirsOf([...g.sessions.values()], () => null);
  g.sessions.clear();
  for (const s of o.sessions ?? [mk('a'), mk('b'), mk('c')]) g.sessions.set(s.id, s);
  return { g, world };
}

describe('the links between agents', () => {
  it('says `daemon.pairs` only when the daemon counts them, and refuses the reads otherwise', async () => {
    const on = pairs().g, off = setup();
    for (const g of [on, off]) g.send('dev1', { type: 'snapshot.request' });
    off.send('dev1', { type: 'pairs.watch' });
    off.send('dev1', { type: 'pair.show', rid: 'r1', a: 'a', b: 'b' });
    await flush();
    expect(last(on, 'snapshot').daemon.pairs).toBe(true);
    expect(last(off, 'snapshot').daemon.pairs).toBeUndefined();
    expect(all(off, 'error').map(m => m.request)).toEqual(['pairs.watch', 'pair.show']);
  });

  it('joins the day\'s messages and the open tasks, a pair with tasks alone included', async () => {
    const { g } = pairs({
      links: [{ a: 'a', b: 'b', n: 3, at: at(5) }, { a: 'a', b: 'gone', n: 9, at: at(5) }],
      tasks: [task('t1', 'b', 'a'), task('t2', 'a', 'b', { state: 'open' }), task('t3', 'a', 'b', { state: 'done' }), task('t4', 'c', 'b', { updatedAt: at(7) }), task('t5', 'a', 'ledge'), task('t6', 'a', 'a')]
    });
    g.send('dev1', { type: 'pairs.watch' });
    await flush();
    expect(checked(last(g, 'pairs.state'))).toEqual({ type: 'pairs.state', day: DAY, links: [{ a: 'a', b: 'b', n: 3, at: at(5), open: 2 }, { a: 'b', b: 'c', n: 0, at: at(7), open: 1 }] });
  });

  it('gives a relieved session\'s links and tasks to its heir', async () => {
    const old = mk('old', { state: 'exited', archivedAt: at(3), handover: { state: 'done', at: at(3), to: 'heir' } as Session['handover'] });
    const { g } = pairs({ sessions: [old, mk('heir'), mk('b')], links: [{ a: 'b', b: 'old', n: 2, at: at(2) }], tasks: [task('t1', 'b', 'old')] });
    g.threads.set('old', [sent('m1', 'b', 2)]);
    g.send('dev1', { type: 'pairs.watch' });
    g.send('dev1', { type: 'pair.show', rid: 'r1', a: 'heir', b: 'b' });
    await flush();
    expect(last(g, 'pairs.state').links).toEqual([{ a: 'b', b: 'heir', n: 2, at: at(2), open: 1 }]);
    const d = checked(last(g, 'pair.detail'));
    expect(d.messages).toEqual([expect.objectContaining({ from: 'heir', to: 'b', text: 'text m1' })]);
    expect(d.tasks).toEqual([expect.objectContaining({ id: 't1', giver: 'b', owner: 'heir' })]);
  });

  it('tells each change once, at most one a second, to who follows them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { g, world } = pairs({ links: [{ a: 'a', b: 'b', n: 1, at: at(1) }] });
    g.send('dev1', { type: 'pairs.watch' });
    g.send('dev2', { type: 'snapshot.request' });
    await flush();
    const change = (n: number) => { world.links = [{ a: 'a', b: 'b', n, at: at(1) }]; g.gw.forward({ type: 'links', day: DAY, links: world.links }); };
    change(2); change(3);
    await flush();
    expect(all(g, 'pairs.state')).toHaveLength(1);
    vi.advanceTimersByTime(999); await flush();
    expect(all(g, 'pairs.state')).toHaveLength(1);
    vi.advanceTimersByTime(1); await flush();
    expect(all(g, 'pairs.state').map(m => m.links[0]!.n)).toEqual([1, 3]);
    // Nothing new to say: a session that only moves on, or the same count again.
    change(3); g.gw.forward({ type: 'session.updated', session: mk('a', { lastActivityAt: at(9) }) });
    vi.advanceTimersByTime(1000); await flush();
    expect(all(g, 'pairs.state')).toHaveLength(2);
    world.tasks = [task('t1', 'a', 'b')];
    g.gw.forward({ type: 'task.updated', task: world.tasks[0]! });
    vi.advanceTimersByTime(1000); await flush();
    expect(last(g, 'pairs.state').links[0]).toMatchObject({ n: 3, open: 1 });
    expect(all(g, 'pairs.state', 'dev2')).toEqual([]);
  });

  it('a session archived takes its links away', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { g } = pairs({ links: [{ a: 'a', b: 'b', n: 1, at: at(1) }] });
    g.send('dev1', { type: 'pairs.watch' });
    await flush();
    const gone = mk('b', { archivedAt: at(2), state: 'exited' });
    g.sessions.set('b', gone);
    g.gw.forward({ type: 'session.updated', session: gone });
    vi.advanceTimersByTime(1000); await flush();
    expect(last(g, 'pairs.state').links).toEqual([]);
  });

  it('fits a frame with as many links as a daemon counts', () => {
    const ids = Array.from({ length: 110 }, () => randomUUID());
    const links: SessionLink[] = [];
    for (const a of ids) for (const b of ids) if (a < b && links.length < LINKS_MAX) links.push({ a, b, n: 99_999, at: at(links.length % 60) });
    const { g } = pairs({ sessions: ids.map(id => mk(id)), links });
    g.send('dev1', { type: 'pairs.watch' });
    return flush().then(() => { expect(checked(last(g, 'pairs.state')).links.length).toBeGreaterThan(1000); });
  });
});

describe('a pair\'s detail', () => {
  const show = async (g: G, a = 'a', b = 'b', rid = 'r1') => {
    g.send('dev1', { type: 'pair.show', rid, a, b });
    await flush();
    return checked(last(g, 'pair.detail'));
  };

  it('has each message once, newest first, from both threads; never one that failed, nor another agent\'s', async () => {
    const { g } = pairs();
    g.threads.set('a', [sent('m1', 'b', 1, { received: 'r1', summary: 'Hello' }), received('r2', 'b', 2, { sent: 'm2' }), sent('m3', 'c', 3), received('r4', 'b', 4), sent('m5', 'b', 5, { status: 'failed' })]);
    g.threads.set('b', [received('r1', 'a', 1, { sent: 'm1' }), sent('m2', 'a', 2, { received: 'r2' })]);
    const d = await show(g);
    expect(d.messages.map(m => [m.from, m.to, m.at, m.text])).toEqual([['b', 'a', at(4), 'text r4'], ['b', 'a', at(2), 'text m2'], ['a', 'b', at(1), 'text m1']]);
    expect(d.messages[2]!.summary).toBe('Hello');
    expect(new Set(d.messages.map(m => m.id)).size).toBe(3);
    expect(d).toMatchObject({ rid: 'r1' });
    expect(d.more).toBeUndefined();
  });

  it('has a message once when only one of the two threads names the other\'s', async () => {
    const { g } = pairs();
    g.threads.set('a', [sent('m1', 'b', 1, { received: 'x1' }), sent('m2', 'b', 2)]);
    g.threads.set('b', [received('x1', 'a', 1), received('x2', 'a', 2, { sent: 'm2' }), received('x3', 'a', 3)]);
    g.send('dev1', { type: 'pair.show', rid: 'r1', a: 'a', b: 'b' });
    await flush();
    // The third was written from a thread the daemon no longer has.
    expect(last(g, 'pair.detail').messages.map(m => m.id)).toEqual(['b/x3', 'a/m2', 'a/m1']);
  });

  it('answers for the heir when the phone still asks for the one it relieved', async () => {
    const old = mk('old', { state: 'exited', archivedAt: at(3), handover: { state: 'done', at: at(3), to: 'heir' } as Session['handover'] });
    const { g } = pairs({ sessions: [old, mk('heir'), mk('b')] });
    g.threads.set('old', [sent('m1', 'b', 2)]);
    g.send('dev1', { type: 'pair.show', rid: 'r1', a: 'b', b: 'old' });
    g.send('dev1', { type: 'pair.show', rid: 'r2', a: 'old', b: 'b' });
    await flush();
    for (const d of all(g, 'pair.detail')) expect(d.messages).toEqual([expect.objectContaining({ from: 'heir', to: 'b' })]);
    expect(all(g, 'pair.detail')).toHaveLength(2);
  });

  it('leaves out OpenRig\'s own messages and a helper\'s, as Desktop does: a link may then have none', async () => {
    const { g } = pairs({ links: [{ a: 'a', b: 'b', n: 2, at: at(2) }] });
    g.threads.set('a', [sent('m1', 'b', 1, { rig: { kind: 'message', raw: '' } }), received('m2', 'b', 2, { rig: { kind: 'message', raw: '' } }), sent('m3', 'b', 3, { helperId: 'h1' })]);
    expect((await show(g)).messages).toEqual([]);
  });

  it('says a name it cut', async () => {
    const { g } = pairs({ tasks: [task('t1', 'a', 'b', { giverName: 'n'.repeat(200) })] });
    expect((await show(g)).tasks[0]).toMatchObject({ cut: true, giverName: `${'n'.repeat(79)}…` });
  });

  it('has the tasks of the two, the open ones first, with their journal', async () => {
    const { g } = pairs({ tasks: [
      task('t1', 'a', 'b', { state: 'done', result: 'ok', updatedAt: at(9), log: [{ at: at(1), by: 'a', what: 'given', op: 'give' }, { at: at(9), by: 'b', what: 'done', op: 'done' }] }),
      task('t2', 'b', 'a', { text: 'Do it', updatedAt: at(3) }), task('t3', 'a', 'c')
    ] });
    const d = await show(g);
    expect(d.tasks.map(t => t.id)).toEqual(['t2', 't1']);
    expect(d.tasks[0]).toMatchObject({ giverName: 'b', ownerName: 'a', state: 'taken', text: 'Do it' });
    expect(d.tasks[1]).toMatchObject({ result: 'ok', log: [{ at: at(1), op: 'give', by: 'a' }, { at: at(9), op: 'done', by: 'b' }] });
  });

  it('says so for an agent the phone does not know, and answers the asker alone', async () => {
    const { g } = pairs();
    expect(await show(g, 'a', 'nobody')).toEqual({ type: 'pair.detail', rid: 'r1', messages: [], tasks: [], error: 'unknown_session' });
    expect(all(g, 'pair.detail', 'dev2')).toEqual([]);
  });

  it('holds the largest pair in a frame: the newest 50, cut and said so, no path', async () => {
    const big = 'é/home/me/shop/x '.repeat(4000);
    const { g } = pairs({ tasks: Array.from({ length: 80 }, (_, i) => task(`t${i}`, 'a', 'b', { title: big, text: big, result: big, log: Array.from({ length: 200 }, () => ({ at: at(1), by: big, what: big, op: 'note' as Task['log'][number]['op'], note: big })) })) });
    g.threads.set('a', Array.from({ length: 80 }, (_, i) => sent(`m${i}`, 'b', i % 60, { text: `${i} ${big}`, summary: big })));
    const d: PhonePairDetail = await show(g);
    expect(d.messages.length).toBeLessThanOrEqual(PHONE_PAIR_ITEMS_MAX);
    expect(d.messages.length).toBeGreaterThan(20);
    expect(d.messages[0]!.at).toBe(at(59));
    expect([d.more, d.messages[0]!.cut, d.tasks[0]!.cut]).toEqual([true, true, true]);
    expect(JSON.stringify(d)).not.toContain('/home/');
  });
});

const card = (id: string, x: Partial<BoardCard> = {}): BoardCard => ({ holder: { seat: 'dev-back@shop' }, id, column: 'running', kind: 'working', since: at(1), title: `Card ${id}`, asks: [], updates: 0, ...x });
type Board = Extract<ServerMessage, { type: 'openrig.boardChanged' }>;
type Detail = Extract<ServerMessage, { type: 'openrig.cardDetail' }>;
const boardOf = (cards: unknown[], x: Partial<Board> = {}): Board => ({ type: 'openrig.boardChanged', openrig: 'ok', gate: { state: 'ready', isDefault: true, appAnswers: true, message: '/home/me/gate' },
  coordinator: { seat: 'coord-agent@ledge', state: 'ready', handling: 1 }, missions: [{ id: 'ledge-shop', title: 'Shop' }], cards, readAt: at(2), fullReadAt: at(2), ...x });
const detailOf = (id: string, x: Partial<Detail> = {}): Detail => ({ type: 'openrig.cardDetail', requestId: '', id, thread: [], proofs: [], history: [], tasks: [], reports: [], ...x });

/** A gateway over a daemon that answers the Missions screen as Desktop's; `tell` is how that daemon pushes a later board. */
function missions(o: { off?: true; board?: Board; detail?: Partial<Detail>; done?: { ok: boolean; qitemId?: string; error?: string }; silent?: true; holder?: string; hold?: Promise<void>; broken?: string } = {}) {
  const acts: ClientMessage[] = [], askers = new Set<(m: ServerMessage) => void>();
  const dispatch = async (msg: ClientMessage, reply: (m: ServerMessage) => void) => {
    if (o.silent) return;
    switch (msg.type) {
      case 'openrig.board': if (o.broken === 'board') throw new Error('no board'); askers.add(reply); return reply({ ...(o.board ?? boardOf([card('q1')])), requestId: msg.requestId });
      case 'openrig.card': acts.push(msg); return reply({ ...detailOf(msg.id, o.detail), requestId: msg.requestId });
      case 'openrig.request': acts.push(msg); return reply({ type: 'openrig.requested', requestId: msg.requestId, ...(o.done ?? { ok: true, qitemId: 'qitem-new' }) });
    }
  };
  const g = setup({ dispatch, deps: o.off ? {} : { missions: {
    detail: async id => { if (o.broken === 'detail') throw new Error('no row'); return detailOf(id, { tasks: [{ id: 't1', title: 'Check', seat: 'qa@shop', state: 'running', at: at(1) }], ...o.detail }); },
    // As the daemon's: a seat not allowed is refused, the holder it finds itself (`o.holder`) too.
    note: async (m, seats) => { if (o.broken === 'note') throw new Error('no answer'); const to = m.to ?? o.holder ?? 'dev-back@shop'; if (!seats.includes(to)) return { ok: false, error: 'not_found' }; acts.push(m); await o.hold; return o.done ?? { ok: true }; }
  } } });
  return { g, acts, askers, tell: (b: Board) => { for (const r of askers) r(b); } };
}

describe('the missions', () => {
  it('says `daemon.missions` only with the daemon\'s OpenRig, and refuses everything otherwise', async () => {
    const on = missions().g, { g: off, acts } = missions({ off: true });
    for (const g of [on, off]) g.send('dev1', { type: 'snapshot.request' });
    off.send('dev1', { type: 'missions.watch' });
    off.send('dev1', { type: 'mission.show', rid: 'r1', id: 'q1' });
    const op = randomUUID();
    off.send('dev1', { type: 'mission.request', op, id: 'req-00000001', text: 'go' });
    await flush();
    expect(last(on, 'snapshot').daemon.missions).toBe(true);
    expect(last(off, 'snapshot').daemon.missions).toBeUndefined();
    expect(all(off, 'error').map(m => m.request)).toEqual(['missions.watch', 'mission.show']);
    expect(off.results('dev1').at(-1)).toMatchObject({ op, status: 'rejected', reason: 'unavailable' });
    expect(acts).toEqual([]);
  });

  it('gives Desktop\'s board, then each change, to who follows it alone', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { g, askers, tell } = missions({ board: boardOf([card('q1', { denied: { tool: 'Bash', text: 'rm /home/me/x', at: at(1), earlier: [{ tool: 'Bash', text: 'ls', at: at(1) }] } })]) });
    g.send('dev1', { type: 'missions.watch' });
    g.send('dev2', { type: 'snapshot.request' });
    await flush();
    const m = checked(last(g, 'missions.board'));
    expect(m).toMatchObject({ openrig: 'ok', missions: [{ id: 'ledge-shop' }], coordinator: { seat: 'coord-agent@ledge' }, readAt: at(2) });
    expect(parseBoardCards(m.cards)[0]!.denied).toEqual({ tool: 'Bash', text: 'rm …/x', at: at(1) });
    expect(m).not.toHaveProperty('gate');
    // Asked again: still one asker for the daemon, which tells it each change.
    g.send('dev1', { type: 'missions.watch' });
    vi.advanceTimersByTime(3000); await flush();
    expect(askers.size).toBe(1);
    tell(boardOf([card('q1'), card('q2')]));
    vi.advanceTimersByTime(3000); await flush();
    expect(parseBoardCards(last(g, 'missions.board').cards).map(c => c.id)).toEqual(['q1', 'q2']);
    expect(all(g, 'missions.board')).toHaveLength(3);
    expect(all(g, 'missions.board', 'dev2')).toEqual([]);
  });

  it('sends at most one board every three seconds, the latest, which always goes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { g, tell } = missions();
    g.send('dev1', { type: 'missions.watch' }); await flush();
    for (const n of [2, 3, 4]) { tell(boardOf(Array.from({ length: n }, (_, i) => card(`q${i}`)))); vi.advanceTimersByTime(900); await flush(); }
    expect(all(g, 'missions.board')).toHaveLength(1);
    vi.advanceTimersByTime(300); await flush();
    expect(all(g, 'missions.board').map(b => b.cards.length)).toEqual([1, 4]);
    // Back to what the phone has before its turn comes: nothing to send.
    tell(boardOf([card('x')])); tell(boardOf(Array.from({ length: 4 }, (_, i) => card(`q${i}`))));
    vi.advanceTimersByTime(9000); await flush();
    expect(all(g, 'missions.board')).toHaveLength(2);
  });

  it('sends no board once it stopped, and leaves no timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { g, tell } = missions(), before = vi.getTimerCount();
    g.send('dev1', { type: 'missions.watch' }); await flush();
    tell(boardOf([card('q1'), card('q2')]));
    expect(vi.getTimerCount()).toBe(before + 1);
    g.gw.stop();
    expect(vi.getTimerCount()).toBe(before);
    vi.advanceTimersByTime(9000); await flush();
    expect(all(g, 'missions.board')).toHaveLength(1);
  });

  it('gives the same board again after it said OpenRig could not be read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const o: Parameters<typeof missions>[0] = {};
    const { g, tell } = missions(o);
    g.send('dev1', { type: 'missions.watch' }); await flush();
    o.silent = true;
    g.send('dev1', { type: 'missions.watch' }); await flush();
    vi.advanceTimersByTime(3000); await flush();
    expect(last(g, 'missions.board').openrig).toBe('unreachable');
    // Said once, however often the daemon reads it again.
    const told = all(g, 'missions.board').length;
    for (let i = 0; i < 3; i++) { tell(boardOf([], { openrig: 'unreachable', missions: [], coordinator: undefined, readAt: undefined })); vi.advanceTimersByTime(3000); await flush(); }
    expect(all(g, 'missions.board')).toHaveLength(told);
    tell(boardOf([card('q1')]));
    vi.advanceTimersByTime(3000); await flush();
    expect(last(g, 'missions.board').openrig).toBe('ok');
  });

  it('gives what it follows again to a phone whose queue was cut', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const links = { type: 'links' as const, day: DAY, links: [{ a: 'a', b: 'b', n: 1, at: at(1) }] };
    const both = setup({ dispatch: async (msg, reply) => { if (msg.type === 'openrig.board') reply({ ...boardOf([card('q1')]), requestId: msg.requestId }); },
      deps: { missions: { detail: async id => detailOf(id), note: async () => ({ ok: true }) }, pairs: { links: () => links, heirs: () => new Map() } } });
    for (const type of ['snapshot.request', 'pairs.watch', 'missions.watch']) both.send('dev1', { type });
    await flush();
    vi.advanceTimersByTime(3000);
    let release!: (ok: boolean) => void;
    const real = both.fm.mobile.send, before = both.got('dev1').length;
    both.fm.mobile.send = (d, t) => { both.fm.mobile.send = real; both.fm.sent.push([d, t]); return new Promise<boolean>(res => { release = res; }); };
    for (let i = 0; i < 302; i++) both.gw.forward({ type: 'session.removed', id: `gone-${i}` });
    await flush(); release(true); await flush();
    vi.advanceTimersByTime(3000); await flush();
    const after = both.got('dev1').slice(before + 1).map(m => m.type);
    expect(after).toEqual(expect.arrayContaining(['snapshot', 'pairs.state', 'missions.board']));
  });

  it('does not send the whole board again because it was read again', async () => {
    const { g, tell } = missions();
    g.send('dev1', { type: 'missions.watch' }); await flush();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    tell(boardOf([card('q1')], { readAt: at(30), fullReadAt: at(30) }));
    vi.advanceTimersByTime(9000); await flush();
    expect(all(g, 'missions.board')).toHaveLength(1);
  });

  it('answers a second phone without telling the first again what it has', async () => {
    const { g } = missions();
    g.send('dev1', { type: 'missions.watch' }); await flush();
    g.send('dev2', { type: 'missions.watch' }); await flush();
    expect(all(g, 'missions.board')).toHaveLength(1);
    expect(all(g, 'missions.board', 'dev2')).toHaveLength(1);
  });

  it('says OpenRig cannot be read when no board comes', async () => {
    const { g } = missions({ silent: true });
    g.send('dev1', { type: 'missions.watch' });
    g.send('dev1', { type: 'mission.show', rid: 'r1', id: 'q1' });
    await flush();
    expect(last(g, 'missions.board')).toMatchObject({ openrig: 'unreachable', cards: [] });
    expect(last(g, 'mission.detail')).toMatchObject({ rid: 'r1', id: 'q1', error: 'unreachable' });
  });

  it('gives a card\'s detail, its agents with their session, without a path', async () => {
    const { g, acts } = missions({
      board: boardOf([card('q1', { holder: { seat: 'dev-back@shop' }, lead: 'lead@shop' })]),
      detail: {
        thread: [{ at: at(1), by: 'lead@shop', text: 'see /home/me/shop/a.md', kind: 'note' }],
        tasks: [{ id: 't1', title: 'Cart', seat: 'dev-front@shop', state: 'running', at: at(1) }],
        history: [{ at: at(1), from: 'ledge@external', to: 'lead@shop', state: 'done', title: 'x' }, { at: at(2), from: 'lead@shop', to: 'qa@shop', state: 'pending' }],
        proofs: [{ kind: 'evidence', label: '/home/me/shop/docs/mockups/cart.html', ref: '/home/me/shop/docs/mockups/cart.html' }, { kind: 'pr', label: '#12', ref: 'https://github.com/acme/shop/pull/12', state: 'open' }],
        reports: [{ id: 'n1', at: at(3), by: 'lead@shop', title: 'Done', text: 'In ~/shop/out.txt', unseen: true }],
        request: { at: at(0), text: 'Tidy /home/me/shop', followups: [], answers: [] },
        mockups: [{ path: '/home/me/shop/docs/mockups/cart.html', name: 'cart.html', kind: 'html', source: 'evidence' }]
      }
    });
    const rig = (seat: string) => ({ name: 'shop', seat }) as Session['rig'];
    g.sessions.set('s-old', mk('s-old', { rig: rig('dev-back@shop'), state: 'exited', startedAt: at(0) }));
    g.sessions.set('s-back', mk('s-back', { rig: rig('dev-back@shop'), startedAt: at(1) }));
    g.sessions.set('s-gone', mk('s-gone', { rig: rig('lead@shop'), state: 'exited', archivedAt: at(2) }));
    g.send('dev1', { type: 'missions.watch' });
    await flush();
    g.send('dev1', { type: 'mission.show', rid: 'r1', id: 'q1' });
    await flush();
    const d = checked(last(g, 'mission.detail'));
    expect(acts).toEqual([expect.objectContaining({ type: 'openrig.card', id: 'q1' })]);
    expect(d.seats).toEqual([{ seat: 'dev-back@shop', session: 's-back' }, { seat: 'lead@shop' }, { seat: 'dev-front@shop' }, { seat: 'qa@shop' }]);
    // The key is the digest of the whole path, which the phone never gets: the same as its mockup's `ref`.
    expect(d.proofs).toEqual([{ kind: 'evidence', label: '…/cart.html', ref: '…/cart.html', evidenceKey: evidenceKey('/home/me/shop/docs/mockups/cart.html') }, { kind: 'pr', label: '#12', ref: 'https://github.com/acme/shop/pull/12', state: 'open' }]);
    expect(d.reports[0]).toMatchObject({ text: 'In …/out.txt', unseen: true });
    expect(JSON.stringify(d)).not.toMatch(/\/home\/|~\//);
    expect(d).not.toHaveProperty('mockups');
    expect(all(g, 'mission.detail', 'dev2')).toEqual([]);
  });

  it('gives a request to the coordinator, as Desktop\'s form does', async () => {
    const { g, acts } = missions();
    const op = randomUUID(), ask = { type: 'mission.request', op, id: 'req-00000001', text: 'Tidy the shop' };
    g.send('dev1', ask); await flush();
    g.send('dev1', ask); await flush();
    expect(acts).toEqual([expect.objectContaining({ type: 'openrig.request', id: 'req-00000001', text: 'Tidy the shop', target: { kind: 'coordinator' }, urgency: 'routine', askBeforeTeam: true })]);
    expect(g.results('dev1').map(r => r.status)).toEqual(['received', 'applied', 'applied']);
    expect(all(g, 'mission.done')).toEqual([{ type: 'mission.done', op, ok: true }, { type: 'mission.done', op, ok: true }]);
  });

  it('says the person\'s words to an agent, or relaunches with the phone\'s own id', async () => {
    const { g, acts } = missions();
    g.send('dev1', { type: 'mission.note', op: randomUUID(), card: 'q1', mode: 'say_now', to: 'qa@shop', text: 'Go on', noteId: 'note-00000001' });
    await flush();
    g.send('dev1', { type: 'mission.note', op: randomUUID(), card: 'q1', mode: 'relaunch', text: 'Again', noteId: 'note-00000002' });
    await flush();
    expect(acts[0]).toMatchObject({ type: 'openrig.note', qitemId: 'q1', mode: 'say_now', to: 'qa@shop', text: 'Go on' });
    expect(acts[1]).toMatchObject({ type: 'openrig.note', qitemId: 'q1', mode: 'relaunch', relaunchId: 'note-00000002' });
    expect(acts[1]).not.toHaveProperty('to');
  });

  describe('the limits of what a phone writes', () => {
    const note = (x: object = {}) => ({ type: 'mission.note', op: randomUUID(), card: 'q1', mode: 'say_now', text: 'Go on', noteId: 'note-00000001', ...x });
    const refusedBy = async (o: Parameters<typeof missions>[0], m: object) => {
      const { g, acts } = missions(o);
      g.send('dev1', m); await flush();
      expect(acts).toEqual([]);
      const end = g.results('dev1').at(-1)!, done = last(g, 'mission.done');
      expect(done.ok).toBe(false);
      return [end.status, end.reason, done.error];
    };
    it('refuses text that is not plain', async () => {
      for (const text of ['a\u001bb', 'a\rb', 'a\u0000b', 'a\u202eb', 'a\u009bb']) {
        expect(await refusedBy({}, note({ text }))).toEqual(['rejected', 'untypable', 'untypable']);
        expect(await refusedBy({}, { type: 'mission.request', op: randomUUID(), id: 'req-00000001', text })).toEqual(['rejected', 'untypable', 'untypable']);
      }
    });
    it('keeps its lines and tabs', async () => {
      const { g, acts } = missions();
      g.send('dev1', note({ text: 'One\r\n\ttwo\nthree' }));
      g.send('dev1', { type: 'mission.request', op: randomUUID(), id: 'req-00000001', text: 'One\r\ntwo' });
      await flush();
      expect(acts.map(a => (a as { text: string }).text).sort()).toEqual(['One\n\ttwo\nthree', 'One\ntwo']);
    });
    it('takes only a card of the last board, and one of its agents', async () => {
      for (const mode of ['say_now', 'relaunch']) {
        expect(await refusedBy({}, note({ mode, card: 'q7' }))).toEqual(['rejected', 'not_found', 'not_found']);
        // The seat the daemon finds by itself follows the same rule.
        expect(await refusedBy({ holder: 'other@team' }, note({ mode }))).toEqual(['failed', undefined, 'not_found']);
      }
      for (const to of ['other@team', 'ledge@external']) expect(await refusedBy({}, note({ to }))).toEqual(['rejected', 'not_found', 'not_found']);
    });
    it('refuses while the board or the card cannot be read', async () => {
      expect(await refusedBy({ silent: true }, note())).toEqual(['failed', undefined, 'unreachable']);
      expect(await refusedBy({ board: boardOf([], { openrig: 'stopped' }) }, note())).toEqual(['failed', undefined, 'unreachable']);
      expect(await refusedBy({ detail: { error: 'unreachable' } }, note())).toEqual(['failed', undefined, 'unreachable']);
    });
    it('says the same words once, sent twice, even at the same time', async () => {
      let free!: () => void;
      const { g, acts } = missions({ hold: new Promise<void>(res => { free = res; }) });
      g.send('dev1', note()); g.send('dev1', note()); await flush();
      free(); await flush();
      g.send('dev1', note()); await flush();
      expect(acts).toHaveLength(1);
      expect(all(g, 'mission.done').map(d => d.ok)).toEqual([true, true, true]);
      g.send('dev1', note({ text: 'Other words' })); await flush();
      expect(acts).toHaveLength(1);
      expect(g.results('dev1').at(-1)).toMatchObject({ status: 'rejected', reason: 'conflict' });
      // Another phone's ids are its own.
      g.send('dev2', note()); await flush();
      expect(acts).toHaveLength(2);
    });
    it('does not say again words that may have gone, unless they are a new note', async () => {
      const { g, acts } = missions({ done: { ok: false, error: 'uncertain' } });
      g.send('dev1', note()); await flush();
      g.send('dev1', note()); await flush();
      expect(acts).toHaveLength(1);
      expect(all(g, 'mission.done').map(d => d.error)).toEqual(['uncertain', 'uncertain']);
      g.send('dev1', note({ noteId: 'note-00000002' })); await flush();
      expect(acts).toHaveLength(2);
    });
    it('answers when the card\'s read or the note itself breaks', async () => {
      for (const broken of ['board', 'detail', 'note']) {
        const o: Parameters<typeof missions>[0] = { broken };
        const { g } = missions(o);
        for (const mode of ['say_now', 'relaunch']) { g.send('dev1', note({ mode })); await flush(); }
        expect(all(g, 'mission.done').map(d => [d.ok, d.error]), broken).toEqual(broken === 'note' ? [[false, 'uncertain'], [false, 'uncertain']] : [[false, 'unreachable'], [false, 'unreachable']]);
        expect(g.results('dev1').filter(r => r.status === 'failed')).toHaveLength(2);
      }
    });
    it('lets words that were refused be sent again', async () => {
      const o: Parameters<typeof missions>[0] = { done: { ok: false, error: 'openrig_stopped' } };
      const { g, acts } = missions(o);
      g.send('dev1', note()); await flush();
      o.done = { ok: true };
      g.send('dev1', note()); await flush();
      expect(acts).toHaveLength(2);
      expect(last(g, 'mission.done').ok).toBe(true);
    });
  });

  it('tells the daemon\'s refusal, and answers an operation the schema refuses', async () => {
    const { g } = missions({ done: { ok: false, error: 'no_coordinator' } });
    const op = randomUUID(), bad = randomUUID(), badNote = randomUUID();
    g.send('dev1', { type: 'mission.request', op, id: 'req-00000001', text: 'go' });
    g.send('dev1', { type: 'mission.request', op: bad, id: 'x', text: 'go' });
    g.send('dev1', { type: 'mission.note', op: badNote, card: 'q1', mode: 'comment', text: 'go', noteId: 'note-00000001' });
    await flush();
    expect(last(g, 'mission.done')).toEqual({ type: 'mission.done', op, ok: false, error: 'no_coordinator' });
    expect(g.results('dev1').filter(r => r.op === op).at(-1)!.status).toBe('failed');
    for (const o of [bad, badNote]) expect(g.results('dev1').filter(r => r.op === o)).toEqual([expect.objectContaining({ status: 'rejected', reason: 'invalid' })]);
  });

  it('the same operation id for other words is another operation', async () => {
    const { g, acts } = missions();
    const note = { type: 'mission.note', op: randomUUID(), card: 'q1', mode: 'say_now', text: 'Go on', noteId: 'note-00000001' };
    g.send('dev1', note); await flush();
    g.send('dev1', { ...note, card: 'q2' }); await flush();
    expect(acts).toHaveLength(1);
    expect(g.results('dev1').at(-1)).toMatchObject({ status: 'rejected', reason: 'conflict' });
  });

  it('the same operation id for the same words elsewhere is another operation', async () => {
    const note = { type: 'mission.note', card: 'q1', mode: 'say_now', to: 'qa@shop', text: 'Go on', noteId: 'note-00000001' };
    for (const other of [{ card: 'q2' }, { mode: 'relaunch' }, { to: 'dev@shop' }, { noteId: 'note-00000002' }]) {
      const { g, acts } = missions();
      const op = randomUUID();
      g.send('dev1', { ...note, op }); await flush();
      g.send('dev1', { ...note, op, ...other }); await flush();
      expect(acts, JSON.stringify(other)).toHaveLength(1);
      expect(g.results('dev1').at(-1)!.status).toBe('rejected');
    }
  });
});

describe('the largest missions', () => {
  const big = '€/home/me/x '.repeat(6000);
  it('a board fits a frame: what waits on the person stays, the last cards go, and it says so', () => {
    const cards = Array.from({ length: 3000 }, (_, i) => card(`q${i}`, { title: big.slice(0, 300), column: i < 20 ? 'mine' : 'delivered', waitsOn: { kind: 'question', text: big }, fact: big.slice(0, 300), denied: { tool: 'Bash', text: big, at: at(1) } }));
    const m: PhoneMissionsBoard = checked(phoneBoard(boardOf(cards, { missions: cards.map(c => ({ id: c.id, title: c.title })) })));
    expect(parseBoardCards(m.cards).slice(0, 20).every(c => c.column === 'mine')).toBe(true);
    expect(m.cards.length).toBeGreaterThan(100);
    expect(m.partial).toBe(true);
    expect(JSON.stringify(m)).not.toContain('/home/');
  });
  it('a card says what was cut of it, and the board what it left out', () => {
    const long = phoneBoard(boardOf([card('q1', { denied: { tool: 'Bash', text: 'x'.repeat(5000), at: at(1) } }), card('q2')]));
    expect(parseBoardCards(long.cards).map(c => c.partial)).toEqual([true, undefined]);
    expect(long.partial).toBeUndefined();
    expect(phoneBoard(boardOf([], { missions: [{ id: 'm', title: 'x'.repeat(400) }] })).partial).toBe(true);
  });
  it('a detail fits a frame, keeps the newest and says it is partial', () => {
    const many = <T,>(f: (i: number) => T) => Array.from({ length: 400 }, (_, i) => f(i));
    const text = big.slice(0, 16_000), line = big.slice(0, 300);
    const m: PhoneMissionDetail = checked(phoneMission('r1', detailOf('q1', {
      thread: many(i => ({ at: at(i % 60), by: 'a@b', text: `${i} ${text}`, kind: 'note' as const })), tasks: many(i => ({ id: `t${i}`, title: line, seat: `s${i}@b`, state: 'running' as const, at: at(1), text: line })),
      reports: Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, at: at(1), by: 'a@b', title: line, text: big.slice(0, 64_000) })), proofs: many(() => ({ kind: 'evidence' as const, label: text, ref: text })),
      request: { at: at(1), text, followups: many(() => ({ at: at(1), text })), answers: many(() => ({ at: at(1), question: text, text })) }
    }), []));
    expect(m.error).toBe('partial');
    expect(m.thread.at(-1)!.text.startsWith('399 ')).toBe(true);
    expect(m.reports[0]).toMatchObject({ id: 'n0', cut: true });
    expect(m.request!.text.length).toBeGreaterThan(200);
  });
  it('a small detail is whole', () => {
    expect(phoneMission('r1', detailOf('q1', { thread: [{ at: at(1), by: 'a@b', text: 'x'.repeat(16_000), kind: 'note' }] }), []).error).toBeUndefined();
  });
});

it('the folders of the person\'s projects are places too, as they are now', async () => {
  let path = '/workspace/shop';
  const projects = () => ({ projects: [{ id: 'p1', name: 'Shop', color: 'red', description: '', repos: [{ machine: 'local', path }] }], rules: [] }) as unknown as Projects;
  const g = setup({ deps: { projects } });
  g.sessions.set('a', mk('a', { state: 'idle', lastReply: { text: '', at: at(1) }, asks: true, question: 'Shall I open /workspace/shop/a.md or /depot/b.md?' }));
  g.send('dev1', { type: 'snapshot.request' }); await flush();
  const asked = () => last(g, 'snapshot').sessions.find(s => s.id === 'a')!.asks!.text;
  expect(asked()).toBe('Shall I open …/a.md or /depot/b.md?');
  path = '/depot/shop';
  g.gw.forward({ type: 'projects', projects: projects() });
  g.send('dev1', { type: 'snapshot.request' }); await flush();
  expect(asked()).toBe('Shall I open /workspace/shop/a.md or …/b.md?');
});

describe('a phone that asks nothing new', () => {
  it('gets nothing new', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { g, world } = pairs({ tasks: [task('t1', 'a', 'b')] });
    g.send('dev1', { type: 'snapshot.request' });
    await flush();
    world.links = [{ a: 'a', b: 'b', n: 1, at: at(1) }];
    g.gw.forward({ type: 'links', day: DAY, links: world.links });
    g.gw.forward(boardOf([card('q1')]));
    vi.advanceTimersByTime(5000); await flush();
    expect(g.got('dev1').map(m => m.type).filter(t => /^(pair|mission)/.test(t))).toEqual([]);
  });
});
