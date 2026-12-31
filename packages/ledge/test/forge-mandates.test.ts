import { beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForgeActionSchema, ForgeDelegateSchema, PrProposalSchema, prKey, type ForgeDelegate, type MergeEnd, type PrDetail, type PrText, type PullRequest, type Session } from '@ledge/protocol';
import type { Closed, CopyRequest } from '../src/daemon/forge/copies.js';
import { createForgeDesk, DESK_KEEP_MS } from '../src/daemon/forge/desk.js';
import { createMandates, lineIn, LOOK_AGAIN_MS, MERGE_WAIT_MS, type StartRequest } from '../src/daemon/forge/mandates.js';
import { holdsSecret } from '../src/daemon/forge/run.js';
import { ForgeError, ForgeRefusal } from '../src/daemon/forge/types.js';
import { PR_USAGE, prArgs } from '../src/cli/pr.js';
import { parseLedgeCommand } from '../src/cli/send.js';

const HEAD = 'a'.repeat(40), NEXT = 'b'.repeat(40), URL_ = 'https://gitlab.example/acme/shop/-/merge_requests/41', KEY = prKey(URL_), ID = 'gitlab.example/acme/shop#41';
const T0 = Date.parse('2026-12-31T10:00:00.000Z');
const PATCH = '@@ -1,3 +1,4 @@\n one\n-two\n+TWO\n+three\n four';
let dir: string, clock: number;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-')); clock = T0; });

/** A forge, copies and sessions on doubles, whose desk is a real file. */
function world() {
  const pr: PullRequest = { id: ID, forge: 'gitlab', host: 'gitlab.example', repo: 'acme/shop', number: 41, ref: '!41', url: URL_, title: 'Fix the cart', state: 'open', branch: 'fix/cart', target: 'main', headSha: HEAD,
    pipeline: 'ok', approvals: { given: 1 }, mergeable: true, conflict: false, openThreads: 1, updatedAt: '2026-12-31T09:00:00.000Z', sessions: ['on-branch'], roles: ['author'], author: 'me', me: 'me' };
  const said = (id: string, author: string, at: string, body = 'x') => ({ id, author, at, body });
  const detail: PrDetail = { pr, description: 'd', author: 'me', reviewers: [], labels: [], issues: [], jobs: [], commits: [], mergeCommand: '', mergeBlockers: [], fork: false,
    threads: [{ id: 'd1', resolvable: true, resolved: false, file: 'src/a.ts', line: 2, comments: [said('1', 'pim', '2026-12-31T08:00:00.000Z', 'Why?')] }],
    files: [{ path: 'src/a.ts', added: 2, removed: 1, patch: PATCH }, { path: 'src/big.ts', added: 1, removed: 0, more: true }] };
  const w = {
    pr, detail, said, listed: true, reads: 0, merges: [] as string[], asked: [] as CopyRequest[], removed: [] as string[], told: [] as Array<[string, string]>, starts: [] as StartRequest[], cancelled: [] as string[], ends: [] as MergeEnd[],
    onMerge: async (): Promise<void> => { pr.state = 'merged'; }, onOpen: async (_o: CopyRequest): Promise<void> => {}, onClose: (_p: string): Closed => ({ removed: true }), onStart: async (): Promise<void> => {},
    sessions: new Map<string, Session>()
  };
  const add = (id: string, state: Session['state'] = 'idle') => w.sessions.set(id, { id, name: `N-${id}`, tool: 'codex', state, cwd: `/w/${id}` } as Session);
  add('on-branch'); add('elsewhere');
  const boot = () => {
    const desk = createForgeDesk(join(dir, 'desk.json'), () => clock);
    const m = createMandates({
      desk, now: () => clock, session: id => w.sessions.get(id), local: async () => '/owner/shop',
      forge: {
        state: () => ({ type: 'forge.state', prs: w.listed ? [structuredClone(pr)] : [], forges: [] }),
        async detail() { w.reads++; return structuredClone(detail); }, async file() { return '@@ -0,0 +1 @@\n+big'; },
        async act(_id, a) { if (a.kind !== 'merge') throw new Error('not a merge'); w.merges.push(a.headSha); await w.onMerge(); return { command: '' }; }
      },
      copies: { async open(o) { w.asked.push(o); await w.onOpen(o); return { path: `/copies/${w.asked.length}`, cloned: false }; }, async close(p) { w.removed.push(p); return w.onClose(p); } },
      async start(r) { w.starts.push(r); await w.onStart(); add('new', 'working'); return w.sessions.get('new')!; },
      tell: (id, text) => { w.told.push([id, text]); return true; }, inside: path => [...w.sessions.values()].filter(s => s.state !== 'exited' && s.cwd === path).map(s => s.id), onEnded: e => { w.ends.push(e); if (e.outcome === 'cancelled') w.cancelled.push(e.reason!); }
    });
    return { desk, m };
  };
  return Object.assign(w, { boot, add });
}
const ask = (o: Partial<ForgeDelegate> = {}) => ({ prId: ID, kind: 'fix' as const, threads: ['d1'], followUp: false, mergeAfter: false, prompt: 'Mind the tests', launch: { tool: 'claude' as const }, ...o });
/** Until what was started in the background is over: no file has been read or written for a while, however slow the disk is. */
const settle = async (): Promise<void> => {
  for (let quiet = 0; quiet < 20; quiet++) {
    await new Promise(r => setTimeout(r, 2));
    if (process.getActiveResourcesInfo().some(x => /^(?:FSReq|CloseReq)/.test(x))) quiet = 0;
  }
};
async function handed(o: Partial<ForgeDelegate> = {}) {
  const w = world(), b = w.boot();
  await b.m.delegate(ask(o)); await settle();
  return { w, ...b, mandate: () => b.desk.mandate(KEY)!, texts: () => b.desk.state().texts?.[KEY] ?? [], propose: (...texts: unknown[]) => b.m.command('new', '!41', { op: 'propose', proposal: { head: w.pr.headSha, texts } }) };
}
const general = { at: { kind: 'general' }, body: 'Done' }, reply = { at: { kind: 'reply', threadId: 'd1' }, body: 'Because', why: 'read the code' };
const line = (n: number, side: 'old' | 'new' = 'new') => ({ at: { kind: 'line', path: 'src/a.ts', line: n, side }, body: `about ${n}` });

describe('handing a request over', () => {
  it('starts a new agent in a copy at the last commit, with the owner\'s words and the rules', async () => {
    const { w, mandate } = await handed({ launch: ForgeDelegateSchema.shape.launch.parse({ tool: 'omp', approval: 'write' }) });
    expect(w.asked).toMatchObject([{ host: 'gitlab.example', repo: 'acme/shop', number: 41, headSha: HEAD, local: '/owner/shop' }]);
    expect(w.starts[0]).toMatchObject({ cwd: '/copies/1', launch: { tool: 'omp', approval: 'write' } });
    const told = w.starts[0]!.prompt;
    for (const s of ['Mind the tests', 'd1', 'git push origin HEAD:refs/heads/fix/cart', 'Jamais de --force', 'Ne publie, ne commente, n’approuve et ne fusionne rien']) expect(told).toContain(s);
    expect(mandate()).toMatchObject({ kind: 'fix', state: 'working', session: 'new', tool: 'codex', name: 'N-new', threads: ['d1'], copies: ['/copies/1'] });
  });
  it('a review writes no code and pushes nothing; a follow-up goes on a branch of its own', async () => {
    const a = await handed({ kind: 'review', threads: [] });
    expect(a.w.starts[0]!.prompt).toContain('n’écris aucun code, ne fais aucun commit, ne pousse rien');
    expect(a.w.starts[0]!.prompt).not.toContain('git push');
    dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-'));
    const b = await handed({ followUp: true });
    expect(b.w.starts[0]!.prompt).toContain('Ne pousse rien sur fix/cart');
    expect(b.w.starts[0]!.prompt).not.toContain('HEAD:refs/heads/fix/cart');
  });
  it('an agent already on the branch keeps its folder; another one gets a copy', async () => {
    const w = world(), { m, desk } = w.boot();
    expect(await m.delegate(ask({ launch: undefined, session: 'on-branch' }))).toEqual({ session: 'on-branch' }); await settle();
    expect([w.asked, w.told[0]![0], desk.mandate(KEY)]).toMatchObject([[], 'on-branch', { folder: '/w/on-branch', session: 'on-branch', state: 'working' }]);
    expect(w.told[0]![1]).toContain('ledge pr show 41,');
    dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-'));
    const x = world(), y = x.boot();
    await y.m.delegate(ask({ launch: undefined, session: 'elsewhere' })); await settle();
    expect([x.asked.length, y.desk.mandate(KEY)!.folder]).toEqual([1, '/copies/1']);
  });
  it('a correction is for the owner\'s own request, not from a fork nor an unknown place; a review is for any', async () => {
    const w = world(), { m } = w.boot();
    w.detail.fork = true;
    await expect(m.delegate(ask())).rejects.toMatchObject({ code: 'not_offered' });
    delete w.detail.fork;
    await expect(m.delegate(ask())).rejects.toMatchObject({ code: 'not_offered' });
    w.detail.fork = false; w.pr.roles = ['reviewer'];
    await expect(m.delegate(ask())).rejects.toMatchObject({ code: 'not_offered' });
    await expect(m.delegate(ask({ kind: 'review', mergeAfter: true }))).rejects.toMatchObject({ code: 'invalid' });
    await expect(m.delegate(ask({ kind: 'review', threads: ['gone'] }))).rejects.toMatchObject({ code: 'stale' });
    w.pr.branch = '--force';
    w.pr.roles = ['author'];
    await expect(m.delegate(ask())).rejects.toMatchObject({ code: 'not_offered' });
    w.detail.fork = true;
    await m.delegate(ask({ kind: 'review' }));
    expect(w.starts).toEqual([]);
  });
  it('one agent at a time, even asked twice at once', async () => {
    const w = world(), { m } = w.boot();
    const r = await Promise.allSettled([m.delegate(ask()), m.delegate(ask())]); await settle();
    expect(r.map(x => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    await expect(m.delegate(ask())).rejects.toMatchObject({ code: 'busy' });
    expect(w.starts.length).toBe(1);
  });
  it('says it clones, and a clone or a launch that fails leaves the request free, with the reason', async () => {
    const w = world(), { m, desk } = w.boot(), seen: string[] = [];
    desk.onChange(() => { seen.push(desk.mandate(KEY)!.state); });
    w.onOpen = async o => { o.onClone!(); while (!seen.includes('cloning')) await new Promise(r => setTimeout(r, 1)); throw new ForgeError('error', 'no space left'); };
    await m.delegate(ask({ mergeAfter: true })); await settle();
    expect(seen).toContain('cloning');
    expect(desk.mandate(KEY)).toMatchObject({ state: 'failed', error: 'no space left' });
    expect(desk.mandate(KEY)!.mergeAfter).toBeUndefined();
    w.onOpen = async () => {}; w.onStart = async () => { throw new Error('codex is not installed'); };
    await m.delegate(ask()); await settle();
    expect([desk.mandate(KEY), w.removed]).toMatchObject([{ state: 'failed', error: 'codex is not installed', copies: [] }, ['/copies/2']]);
  });
  it('the request is free again only once its failure is written down', async () => {
    const w = world(), { m, desk } = w.boot();
    w.onStart = async () => { throw new Error('codex is not installed'); };
    await m.delegate(ask());
    for (;;) {
      const { state, error, copies } = desk.mandate(KEY)!;
      const busy = await m.delegate(ask()).then(() => false, (e: ForgeRefusal) => e.code === 'busy');
      if (!busy) { expect({ state, error, copies }).toEqual({ state: 'failed', error: 'codex is not installed', copies: [] }); break; }
      await new Promise(r => setTimeout(r, 1));
    }
    await settle();
  });
  it('a daemon stopped while it started the agent says so', async () => {
    const w = world(), a = w.boot();
    w.onOpen = () => new Promise(() => {});
    await a.m.delegate(ask()); await settle(); a.m.close();
    const b = w.boot(); await b.m.tick();
    expect(b.desk.mandate(KEY)).toMatchObject({ state: 'failed', error: 'Ledge stopped before the agent was started' });
  });
});

describe('the agent\'s texts', () => {
  it('wait for the owner as proposed, each checked on its own', async () => {
    const h = await handed();
    const r = await h.propose(reply, line(2), line(1), line(4, 'old'), line(9), { at: { kind: 'reply', threadId: 'nope' }, body: 'x' }, { ...general, body: 'key ghp_abcdefghijklmnop' }, { ...general, body: 'x'.repeat(65537) }, { nope: 1 },
      { at: { kind: 'request', branch: 'fix/next', target: 'main', title: 'Next' }, body: 'x' }, { at: { kind: 'line', path: 'src/big.ts', line: 1, side: 'new' }, body: 'b' }, { ...general, state: 'kept' });
    expect(r.texts!.map(t => t.reason === undefined)).toEqual([true, true, true, false, false, false, false, false, false, false, true, false]);
    expect(h.texts().map(t => [t.state, t.by, t.headSha])).toEqual(Array(4).fill(['proposed', 'new', HEAD]));
    // The line as it reads, and an unchanged one by both its numbers.
    expect(h.texts()[1]!.at).toEqual({ kind: 'line', path: 'src/a.ts', line: 2, side: 'new', code: '+TWO' });
    expect(h.texts()[2]!.at).toMatchObject({ line: 1, otherLine: 1, code: ' one' });
    expect(h.texts()[0]).toMatchObject({ why: 'read the code' });
    expect(JSON.stringify(h.desk.state())).not.toMatch(/answers|Mind the tests|copies/);
  });
  it('proposed again, a text replaces the one not sorted yet, never one the owner kept', async () => {
    const h = await handed();
    await h.propose(reply); await h.propose({ ...reply, body: 'Better' });
    expect(h.texts().map(t => t.body)).toEqual(['Better']);
    const { id, at } = h.texts()[0]!;
    await h.desk.setText(URL_, { id, at, body: 'Mine now', state: 'kept', headSha: HEAD });
    expect((await h.propose({ ...reply, body: 'Again' })).texts![0]!.reason).toContain('déjà gardé');
    expect(h.texts()).toMatchObject([{ body: 'Mine now', state: 'kept', by: 'new', why: 'read the code' }]);
  });
  it('a text the owner corrected or kept is never written over, even back to sort', async () => {
    const h = await handed();
    await h.propose(reply);
    const { id, at } = h.texts()[0]!;
    await h.desk.setText(URL_, { id, at, body: 'MY OWN WORDS', state: 'kept', headSha: HEAD });
    h.w.detail.threads[0]!.comments.push(h.w.said('2', 'pim', '2026-12-31T10:05:00.000Z')); h.w.pr.updatedAt = '2026-12-31T10:05:00.000Z';
    await h.m.tick();
    expect(h.texts()[0]).toMatchObject({ state: 'proposed', note: 'answered' });
    expect((await h.propose({ ...reply, body: 'agent again' })).texts![0]!.reason).toContain('déjà gardé');
    expect(h.texts().map(t => t.body)).toEqual(['MY OWN WORDS']);
    expect(JSON.stringify(h.desk.state())).not.toContain('touched');
    // Put aside, it leaves its place to another.
    await h.desk.setText(URL_, { id, at, body: 'MY OWN WORDS', state: 'dropped', headSha: HEAD });
    expect((await h.propose({ ...reply, body: 'agent again' })).texts![0]!.id).toBeDefined();
  });
  it('a text only set on another commit is still the agent’s to correct', async () => {
    const h = await handed();
    await h.propose(line(2));
    const { id, at, body } = h.texts()[0]!;
    await h.desk.setText(URL_, { id, at: { ...at, line: 3 } as PrText['at'], body, state: 'proposed', headSha: NEXT });
    await h.desk.setText(URL_, { id, at, body, state: 'proposed', headSha: HEAD });
    expect((await h.propose({ ...line(2), body: 'agent again' })).texts![0]!.id).toBe(id);
    await h.desk.setText(URL_, { id, at, body: 'MINE', state: 'proposed', headSha: HEAD });
    await h.desk.setText(URL_, { id, at, body: 'MINE', state: 'proposed', headSha: NEXT });
    expect((await h.propose({ ...line(2), body: 'agent again' })).texts![0]!.reason).toContain('déjà gardé');
  });
  it('a line is taken only with the commit the agent read, and refused once another is there', async () => {
    const h = await handed({ kind: 'review' });
    expect(h.w.starts[0]!.prompt).toContain('"head"');
    const at = (head?: string) => h.m.command('new', '!41', { op: 'propose', proposal: { ...(head ? { head } : {}), texts: [line(2), general] } });
    expect((await at()).texts!.map(t => t.reason ?? 'ok')).toEqual([expect.stringContaining('"head"'), 'ok']);
    h.w.pr.headSha = NEXT; h.w.detail.files[0]!.patch = PATCH.replace('-1,3 +1,4', '-1,3 +1,5').replace(' one', ' one\n+INSERTED');
    expect((await at(HEAD.slice(0, 8))).texts![0]!.reason).toContain(NEXT.slice(0, 8));
    expect((await at(NEXT)).texts![0]!.id).toBeDefined();
    expect(h.texts().find(t => t.at.kind === 'line')).toMatchObject({ headSha: NEXT, at: { code: '+INSERTED' } });
  });
  it('two texts for one place in one file: the second is refused and says so', async () => {
    const h = await handed();
    const r = await h.propose(line(2), { ...line(2), body: 'Another' }, general, general);
    expect(r.texts!.map(t => t.reason ?? 'ok')).toEqual(['ok', expect.stringContaining('même endroit'), 'ok', expect.stringContaining('même endroit')]);
    expect(h.texts().map(t => t.body)).toEqual(['about 2', 'Done']);
  });
  it('only the session it is handed to is heard, under any of the request\'s names', async () => {
    const h = await handed();
    await expect(h.m.command('elsewhere', '!41', { op: 'propose', proposal: { texts: [general] } })).rejects.toMatchObject({ code: 'invalid' });
    await expect(h.m.command('elsewhere', '!41', { op: 'done', summary: 'x' })).rejects.toThrow();
    for (const mr of ['41', '#41', URL_, `${URL_}/`, ID]) expect((await h.m.command('new', mr, { op: 'show' })).show!.brief).toContain('Mind the tests');
    await expect(h.m.command('new', '!4', { op: 'show' })).rejects.toThrow();
    expect(h.texts()).toEqual([]);
  });
  it('a kept text goes back to sort when its thread is answered or its line changes, not when the line only has a new commit around it', async () => {
    const h = await handed();
    await h.propose(reply, line(2), line(3));
    const keep = async (t: PrText, headSha = HEAD) => h.desk.setText(URL_, { id: t.id, at: t.at, body: t.body, state: 'kept', headSha });
    for (const t of h.texts()) await keep(t);
    await h.m.tick();
    expect(h.texts().map(t => t.state)).toEqual(['kept', 'kept', 'kept']);
    h.w.detail.threads[0]!.comments.push(h.w.said('2', 'pim', '2026-12-31T10:05:00.000Z'));
    h.w.pr.headSha = NEXT; h.w.detail.files[0]!.patch = PATCH.replace('TWO', 'Two');
    await h.m.tick();
    expect(h.texts().map(t => [t.state, t.note])).toEqual([['proposed', 'answered'], ['proposed', 'moved'], ['kept', undefined]]);
    // Kept again, it stays so.
    for (const t of h.texts().slice(0, 2)) await keep(t, NEXT);
    h.w.pr.updatedAt = '2026-12-31T10:06:00.000Z';
    await h.m.tick();
    expect(h.texts().map(t => [t.state, t.note])).toEqual([['kept', undefined], ['kept', undefined], ['kept', undefined]]);
  });
  it('keeps a line with its sign, as the forges give it, and does not take a new sign for a new line', async () => {
    const h = await handed();
    h.w.detail.files[0]!.patch = '@@ -1,2 +1,3 @@\n one\n+  return ttl;\n+\n';
    await h.propose(line(2), line(3));
    expect(h.texts().map(t => t.at)).toMatchObject([{ code: '+  return ttl;' }, { code: '+' }]);
    for (const t of h.texts()) await h.desk.setText(URL_, { id: t.id, at: t.at, body: t.body, state: 'kept', headSha: HEAD });
    h.w.pr.headSha = NEXT; h.w.detail.files[0]!.patch = '@@ -1,3 +1,3 @@\n one\n   return ttl;\n\n';
    await h.m.tick();
    expect(h.texts().map(t => t.state)).toEqual(['kept', 'kept']);
    h.w.pr.headSha = 'c'.repeat(40); h.w.detail.files[0]!.patch = '@@ -1,3 +1,3 @@\n one\n     return ttl;\n\n';
    await h.m.tick();
    expect(h.texts().map(t => t.state)).toEqual(['proposed', 'kept']);
  });
  it('a very long line, kept only in part, is not said changed when it did not', async () => {
    const h = await handed(), long = `@@ -1,1 +1,2 @@\n one\n+${'x'.repeat(2500)}`;
    h.w.detail.files[0]!.patch = long;
    await h.propose(line(2));
    h.w.pr.headSha = NEXT; await h.m.tick();
    expect(h.texts()[0]!.note).toBeUndefined();
  });
  it('keeps what it found of earlier remarks and where to begin, only about this request', async () => {
    const h = await handed({ kind: 'review' });
    await h.m.command('new', '!41', { op: 'propose', proposal: { checks: [{ threadId: 'd1', ok: true, body: 'fixed' }, { threadId: 'no', ok: true, body: 'x' }], startWith: 'src/a.ts' } });
    expect(h.mandate()).toMatchObject({ checks: [{ threadId: 'd1' }], startWith: 'src/a.ts' });
    expect(h.mandate().checks!.length).toBe(1);
  });
  it('the commands it is given can be typed as they are: a # would start a comment', async () => {
    const h = await handed(), lines = h.w.starts[0]!.prompt.split('\n').filter(l => l.startsWith('- ledge pr '));
    expect(lines.map(l => l.split(' ').slice(1, 5).join(' '))).toEqual(['ledge pr show 41', 'ledge pr propose 41', 'ledge pr done 41']);
    for (const l of lines) expect(parseLedgeCommand(l.slice(2).split(' ').slice(0, 4).join(' '))).toMatchObject({ cmd: 'pr' });
    expect((await h.m.command('new', '41', { op: 'show' })).show).toBeDefined();
    expect(PR_USAGE).not.toMatch(/ #41/);
  });
  // A light model fills in the example it is given: a follow-up only told of in the rules was left out by a real one.
  it('the example of texts holds the follow-up when one is asked for, and can be read', async () => {
    const example = (prompt: string) => JSON.parse(/ --file <fichier\.json> .*?(\{ "head".*\] \})/.exec(prompt)![1]!) as { texts: Array<{ at: { kind: string; target?: string } }> };
    const kinds = async (o: Partial<ForgeDelegate>) => { dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-')); const e = example((await handed(o)).w.starts[0]!.prompt); expect(PrProposalSchema.safeParse({ ...e, head: HEAD }).error).toBeUndefined(); return e.texts; };
    expect((await kinds({ followUp: true }))[0]!.at).toMatchObject({ kind: 'request', target: 'main' });
    expect((await kinds({})).map(t => t.at.kind)).toEqual(['reply', 'line', 'general']);
  });
  it('its texts are in the language of those they are for: they go out in the owner\'s name', async () => {
    for (const o of [{}, { followUp: true }, { kind: 'review' as const }]) {
      dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-'));
      expect((await handed(o)).w.starts[0]!.prompt).toContain('chaque réponse dans la langue du fil');
    }
  });
  it('no command a session has publishes, approves, comments or merges', async () => {
    for (const { shape } of ForgeActionSchema.options) {
      const kind = shape.kind.value;
      expect(parseLedgeCommand(`ledge pr ${kind} !41`)).toEqual({ cmd: 'pr', args: [kind, '!41'] });
      expect(prArgs([kind, '!41'])).toBeUndefined();
      expect(prArgs([kind, '!41', '--file', 'x.json'])).toBeUndefined();
    }
    const h = await handed();
    await h.propose(reply, general); await h.m.command('new', '!41', { op: 'done', summary: 'All good', head: HEAD }); await settle();
    expect([h.w.merges, h.texts().map(t => t.state)]).toEqual([[], ['proposed', 'proposed']]);
  });
});

describe('the end of a mandate', () => {
  it('a session that ends before it is done is said stopped, its texts stay; taken up again, it goes on', async () => {
    const h = await handed();
    await h.propose(reply);
    h.w.add('new', 'exited'); await h.m.tick();
    expect([h.mandate().state, h.texts().length]).toEqual(['stopped', 1]);
    h.w.add('new', 'working'); await h.m.tick();
    expect(h.mandate().state).toBe('working');
    await h.m.command('new', '!41', { op: 'done', summary: 'Fixed' });
    h.w.sessions.delete('new'); await h.m.tick();
    expect(h.mandate()).toMatchObject({ state: 'done', summary: 'Fixed' });
  });
  it('the copy goes with the request, once no session works in it; one that may hold work stays and says why', async () => {
    const h = await handed();
    await h.m.tick(); expect(h.w.removed).toEqual([]);
    h.w.pr.state = 'closed'; await h.m.tick(); expect(h.w.removed).toEqual([]);
    h.w.onClose = () => ({ kept: 'it holds commits that are not pushed', why: 'unpushed' });
    h.w.add('new', 'exited'); await h.m.tick(); await h.m.tick();
    expect([h.w.removed, h.desk.state().mandates![0]!.kept]).toEqual([['/copies/1'], { path: '/copies/1', why: 'it holds commits that are not pushed' }]);
    // The desk does not forget where it is.
    h.w.pr.updatedAt = new Date(clock - DESK_KEEP_MS).toISOString();
    h.desk.sync([h.w.pr], new Set(['gitlab.example']));
    expect(h.mandate().copies).toEqual(['/copies/1']);
    h.w.onClose = () => ({ removed: true });
    const again = h.w.boot(); await again.m.tick();
    expect(again.desk.mandate(KEY)).toMatchObject({ copies: [] });
    expect(again.desk.mandate(KEY)!.kept).toBeUndefined();
  });
  it('the copy also goes when the request left the lists for a day, not when it is only missing from one read', async () => {
    const h = await handed(), all = new Set(['gitlab.example']);
    h.desk.sync([h.w.pr], all); h.w.add('new', 'exited');
    h.w.listed = false; h.desk.sync([], all); await h.m.tick();
    expect(h.w.removed).toEqual([]);
    h.w.add('new', 'working'); clock += 24 * 60 * 60_000 + 1; await h.m.tick();
    expect(h.w.removed).toEqual([]);
    h.w.add('new', 'exited'); await h.m.tick();
    expect(h.w.removed).toEqual(['/copies/1']);
  });
  it('a copy an agent still works in is not moved to another commit under it: that agent goes on there, another waits', async () => {
    const h = await handed();
    h.w.sessions.get('new')!.cwd = '/copies/1';
    await h.m.command('new', '!41', { op: 'done', summary: 'ok' });
    // The one the request was handed to is named, even when another is there too.
    h.w.sessions.get('elsewhere')!.cwd = '/copies/1';
    await expect(h.m.delegate(ask())).rejects.toMatchObject({ code: 'busy', session: 'new' });
    // One that was started there and works in another folder now would be refused in turn: it is not offered.
    h.w.sessions.get('new')!.workdir = '/w/other';
    await expect(h.m.delegate(ask())).rejects.toMatchObject({ code: 'busy', session: 'elsewhere' });
    h.w.sessions.get('elsewhere')!.workdir = '/w/other';
    expect(await h.m.delegate(ask()).catch((e: ForgeRefusal) => e)).toMatchObject({ code: 'busy', session: undefined });
    for (const s of h.w.sessions.values()) delete s.workdir;
    h.w.sessions.get('elsewhere')!.cwd = '/w/elsewhere';
    await expect(h.m.delegate(ask({ launch: undefined, session: 'elsewhere' }))).rejects.toMatchObject({ code: 'busy', session: 'new' });
    h.w.pr.headSha = NEXT;
    await h.m.delegate(ask({ launch: undefined, session: 'new' })); await settle();
    // Its folder is where it left it: it is told which commit is the last.
    expect((await h.m.command('new', '!41', { op: 'show' })).show!.brief).toContain(NEXT.slice(0, 8));
    expect([h.w.asked.length, h.mandate()]).toMatchObject([1, { state: 'working', session: 'new', folder: '/copies/1', copies: ['/copies/1'] }]);
  });
  it('no copy goes under a session that still works in it', async () => {
    const h = await handed();
    await h.m.command('new', '!41', { op: 'done', summary: 'ok' });
    h.w.onStart = async () => { h.w.sessions.get('new')!.cwd = '/copies/1'; throw new Error('codex is not installed'); };
    await h.m.delegate(ask()); await settle();
    expect([h.mandate().state, h.w.removed]).toEqual(['failed', ['/copies/2']]);
    h.w.sessions.get('new')!.state = 'exited'; h.w.pr.state = 'closed'; await h.m.tick();
    expect(h.w.removed).toEqual(['/copies/2', '/copies/1']);
  });
});

describe('merge afterwards', () => {
  const ready = async () => { const h = await handed({ mergeAfter: true }); return { ...h, after: () => h.mandate().mergeAfter!, done: async (head = HEAD) => { await h.m.command('new', '!41', { op: 'done', summary: 'ok', head }); await settle(); } }; };
  const later = async (h: Awaited<ReturnType<typeof ready>>) => { clock += LOOK_AGAIN_MS; await h.m.tick(); };
  it('waits for the agent, the pipeline, the approvals and the texts, then merges once, on the commit announced', async () => {
    const h = await ready();
    await later(h); expect([h.after(), h.w.merges]).toMatchObject([{ state: 'waiting', reason: 'agent' }, []]);
    await h.propose(reply);
    h.w.pr.headSha = NEXT; h.w.pr.pipeline = 'run'; h.w.detail.mergeBlockers = ['pipeline'];
    await expect(h.m.command('new', '!41', { op: 'done', summary: 'ok' })).rejects.toThrow('--head');
    await expect(h.m.command('new', '!41', { op: 'done', summary: 'ok', head: HEAD })).rejects.toMatchObject({ code: 'stale' });
    await h.done(NEXT.slice(0, 8));
    expect(h.after()).toMatchObject({ head: NEXT, reason: 'texts' });
    await h.desk.setText(URL_, { id: h.texts()[0]!.id, at: h.texts()[0]!.at, body: 'x', state: 'dropped', headSha: NEXT });
    await later(h); expect(h.after().reason).toBe('pipeline');
    h.w.pr.pipeline = 'ok'; h.w.detail.mergeBlockers = ['approvals'];
    await later(h); expect([h.after().reason, h.w.merges]).toEqual(['approvals', []]);
    h.w.detail.mergeBlockers = [];
    clock += LOOK_AGAIN_MS; await Promise.all([h.m.tick(), h.m.tick(), h.m.tick()]); await later(h);
    expect([h.w.merges, h.after().state, h.w.cancelled]).toEqual([[NEXT], 'merged', []]);
  });
  it.each<[string, (h: Awaited<ReturnType<typeof ready>>) => void]>([
    ['pipeline', h => { h.w.pr.pipeline = 'fail'; h.w.detail.mergeBlockers = ['pipeline']; }],
    ['conflict', h => { h.w.detail.mergeBlockers = ['conflict']; }],
    ['commented', h => { h.w.detail.threads[0]!.comments.push(h.w.said('2', 'pim', '2026-12-31T10:05:00.000Z')); }],
    ['moved', h => { h.w.pr.headSha = NEXT; }],
    ['closed', h => { h.w.pr.state = 'closed'; }],
    ['expired', () => { clock += MERGE_WAIT_MS; }]
  ])('gives up, once and for good: %s', async (reason, happens) => {
    const h = await ready();
    h.w.detail.mergeBlockers = ['approvals']; await h.done();
    const fine = structuredClone([h.w.pr, h.w.detail]) as [PullRequest, PrDetail];
    happens(h); await later(h);
    expect([h.after(), h.w.cancelled]).toMatchObject([{ state: 'cancelled', reason }, [reason]]);
    Object.assign(h.w.pr, fine[0]); Object.assign(h.w.detail, { mergeBlockers: [], threads: fine[1].threads });
    await later(h); const again = h.w.boot(); await again.m.tick();
    expect([h.w.merges, h.w.cancelled]).toEqual([[], [reason]]);
  });
  it('the owner\'s own words and a program\'s do not stop it; « Annuler » does, with no notice', async () => {
    const h = await ready();
    h.w.detail.mergeBlockers = ['approvals']; await h.done();
    h.w.detail.threads.push({ id: 'd2', resolvable: false, resolved: false, comments: [h.w.said('3', 'me', '2026-12-31T10:05:00.000Z'), h.w.said('4', 'project_12_bot', '2026-12-31T10:06:00.000Z')] });
    await later(h); expect(h.after().state).toBe('waiting');
    await h.m.cancelMerge(URL_);
    h.w.detail.mergeBlockers = []; await later(h);
    expect([h.after(), h.w.merges, h.w.cancelled]).toMatchObject([{ state: 'cancelled', reason: 'owner' }, [], []]);
    await expect(h.m.cancelMerge(URL_)).rejects.toMatchObject({ code: 'not_offered' });
  });
  it('survives a restart, and a merge already asked for is never asked again', async () => {
    const h = await ready();
    h.w.detail.mergeBlockers = ['approvals']; await h.done(); h.m.close();
    h.w.detail.mergeBlockers = []; h.w.onMerge = () => new Promise(() => {});
    const b = h.w.boot(); void b.m.tick(); await settle(); b.m.close();
    expect(h.w.merges).toEqual([HEAD]);
    const c = h.w.boot(); await c.m.tick();
    expect([h.w.merges.length, c.desk.mandate(KEY)!.mergeAfter]).toMatchObject([1, { state: 'cancelled', reason: 'forge' }]);
  });
  it('an answer lost: merged when the request says so, given up otherwise; a refusal before it goes waits on', async () => {
    for (const merged of [true, false]) {
      dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-')); clock = T0;
      const h = await ready();
      h.w.onMerge = async () => { if (merged) h.w.pr.state = 'merged'; throw new ForgeError('error', 'timed out'); };
      await h.done(); await later(h);
      expect([h.w.merges.length, h.after()]).toMatchObject([1, merged ? { state: 'merged' } : { state: 'cancelled', reason: 'forge' }]);
    }
    dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-')); clock = T0;
    const h = await ready();
    h.w.onMerge = async () => { throw new ForgeRefusal('not_offered', 'the pipeline is not green'); };
    await h.done(); expect(h.after().state).toBe('waiting');
    h.w.onMerge = async () => {}; await later(h);
    expect(h.after().state).toBe('merged');
  });
  it('a program that comments does not stop it, whatever its name, when the forge says it is one', async () => {
    const h = await ready();
    h.w.detail.mergeBlockers = ['approvals']; await h.done();
    h.w.detail.threads.push({ id: 'd3', resolvable: false, resolved: false, comments: [{ ...h.w.said('5', 'coderabbitai', '2026-12-31T10:05:00.000Z'), bot: true }] });
    await later(h); expect(h.after().state).toBe('waiting');
    h.w.detail.threads.push({ id: 'd4', resolvable: false, resolved: false, comments: [h.w.said('6', 'coderabbitai', '2026-12-31T10:06:00.000Z')] });
    await later(h); expect(h.after()).toMatchObject({ state: 'cancelled', reason: 'commented' });
  });
  it('waits while the forge still works out whether it can be merged', async () => {
    const h = await ready();
    delete h.w.pr.conflict; await h.done(); await later(h);
    expect([h.after(), h.w.merges]).toMatchObject([{ state: 'waiting', reason: 'checking' }, []]);
    h.w.pr.conflict = false; await later(h);
    expect([h.after().state, h.w.merges]).toEqual(['merged', [HEAD]]);
  });
  it('the request is not handed over again while its merge is asked for, and an answer never lands on another mandate', async () => {
    const h = await ready();
    let answer = (): void => {};
    h.w.onMerge = () => new Promise(r => { answer = r; });
    await h.done();
    expect(h.w.merges).toEqual([HEAD]);
    expect((await h.m.delegate(ask()).catch((e: ForgeRefusal) => e))).toMatchObject({ code: 'busy', session: undefined });
    answer(); await settle();
    expect(h.after().state).toBe('merged');
    // Even one written by another way, waiting for a merge of its own, keeps what it is, whatever the late answer.
    for (const late of [undefined, new ForgeRefusal('stale', 'the head moved'), new ForgeError('error', 'timed out')]) {
      dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-')); clock = T0;
      const x = await ready();
      x.w.onMerge = () => new Promise((yes, no) => { answer = () => (late ? no(late) : yes()); });
      await x.done();
      const other = { ...x.mandate(), startedAt: '2026-12-31T11:00:00.000Z', state: 'working' as const };
      await x.desk.setMandate(KEY, other);
      answer(); await settle();
      expect([x.mandate(), x.w.ends]).toEqual([other, []]);
    }
  });
  it('how it ended is told once, kept until it is seen, also over a restart, and never with the words of a comment', async () => {
    const h = await ready();
    h.w.detail.mergeBlockers = ['approvals']; await h.done();
    h.w.detail.threads[0]!.comments.push(h.w.said('2', 'pim', '2026-12-31T10:05:00.000Z', 'Not so fast'));
    await later(h); await later(h);
    const [end] = h.m.ended();
    expect(end).toEqual({ id: expect.stringMatching(/^merge:/), key: KEY, prId: ID, forge: 'gitlab', ref: '!41', title: h.w.pr.title, outcome: 'cancelled', reason: 'commented', who: 'pim', at: new Date(clock - LOOK_AGAIN_MS).toISOString() });
    expect(JSON.stringify(h.desk.state())).not.toMatch(/merge:|"title"/);
    const b = h.w.boot(); await b.m.tick();
    expect([b.m.ended(), h.w.ends]).toEqual([[end], [end]]);
    await b.m.seen(URL_, 'merge:another'); expect(b.m.ended()).toEqual([end]);
    await b.m.seen(URL_, end!.id); await b.m.seen(URL_, end!.id);
    expect([b.m.ended(), h.w.boot().m.ended(), b.desk.mandate(KEY)!.mergeAfter!.state]).toEqual([[], [], 'cancelled']);
  });
  it('merged by Ledge or by someone on the site is told as merged; the owner\'s « Annuler » is not told', async () => {
    const h = await ready(); await h.done();
    expect([h.w.merges.length, h.w.ends.map(e => [e.outcome, e.reason])]).toEqual([1, [['merged', undefined]]]);
    dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-')); clock = T0;
    const b = await ready(); b.w.pr.state = 'merged'; await later(b); await later(b);
    expect([b.w.merges, b.after().state, b.w.ends.map(e => e.outcome)]).toEqual([[], 'merged', ['merged']]);
    dir = mkdtempSync(join(tmpdir(), 'ledge-mandates-')); clock = T0;
    const c = await ready(); await c.m.cancelMerge(URL_); await later(c);
    expect([c.w.ends, c.m.ended()]).toEqual([[], []]);
  });
  it('an end the disk refuses is not pushed: a restart would push it again', async () => {
    const h = await ready();
    h.w.detail.mergeBlockers = ['approvals']; await h.done(); h.w.detail.mergeBlockers = ['conflict'];
    const { mkdirSync } = await import('node:fs'); mkdirSync(join(dir, 'desk.json.tmp')); writeFileSync(join(dir, 'desk.json.tmp', 'x'), '');
    await later(h);
    expect([h.after().state, h.w.ends]).toEqual(['cancelled', []]);
  });
  it('nothing goes when the desk cannot say that it was asked for', async () => {
    const h = await ready();
    h.w.detail.mergeBlockers = ['approvals']; await h.done(); h.w.detail.mergeBlockers = [];
    // A folder where the desk writes its file: no write can succeed.
    const { mkdirSync } = await import('node:fs'); mkdirSync(join(dir, 'desk.json.tmp')); writeFileSync(join(dir, 'desk.json.tmp', 'x'), '');
    await later(h);
    expect([h.w.merges, h.mandate().tried]).toEqual([[], undefined]);
  });
});

describe('a patch and a secret', () => {
  it('finds a line on its side', () => {
    expect([lineIn(PATCH, 'old', 2), lineIn(PATCH, 'new', 3), lineIn(PATCH, 'new', 4), lineIn(PATCH, 'old', 3), lineIn(PATCH, 'new', 5)]).toEqual([{ code: '-two' }, { code: '+three' }, { code: ' four', other: 3 }, { code: ' four', other: 4 }, undefined]);
  });
  it('tells a secret from words about one', () => {
    for (const s of ['The token is checked twice', 'basic tests', 'password=${PASS}', 'Bearer token missing', 'https://example.com/a@b']) expect([s, holdsSecret(s)]).toEqual([s, false]);
    for (const s of ['glpat-abcdefghij12', 'Bearer abcdef0123456789abcdef', 'password=hunter2hunter2', 'https://me:pw@host/x', '-----BEGIN RSA PRIVATE KEY-----']) expect([s, holdsSecret(s)]).toEqual([s, true]);
  });
});
