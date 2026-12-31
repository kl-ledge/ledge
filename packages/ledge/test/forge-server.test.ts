import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ClientMessage, Mandate, ForgeDeskMessage, ForgeTextReply, ForgeActReply, ForgeDetailReply, ForgeStateMessage, Session } from '@ledge/protocol';
import { Store } from '../src/daemon/store.js';
import { startServer } from '../src/daemon/server.js';
import { createForgeService } from '../src/daemon/forge/service.js';
import type { ForgeReader, ReadPr } from '../src/daemon/forge/types.js';
import type { ForgeReviewer } from '../src/daemon/forge/review.js';
import { connect, type Client } from '../src/client.js';
import type { Tmux } from '../src/tmux.js';
import { sessionKey } from '../src/auth.js';
import { runPr } from '../src/cli/pr.js';
import { forgeOf } from '../src/daemon/forge/run.js';
import { AGENT_BIN } from '../src/spawn.js';
import { pathOf } from '../src/roles/files.js';
import { standIn } from './platform.js';

function fakeTmux(): Tmux {
  const panes = new Set<string>();
  return {
    async newSession(o) { panes.add(o.name); }, async sendText() {}, async sendKeys() {}, async capture() { return ''; },
    async hasSession(n) { return panes.has(n); }, async listSessions() { return [...panes]; },
    async setOption() {}, async killSession(n) { panes.delete(n); }, attachArgs: n => ['attach', n]
  };
}
const AT = '2026-11-08T10:00:00.000Z';
const mk = (id: string, branch: string): Session => ({ id, name: id, tool: 'claude', cwd: '/w', project: 'w', title: id, tmuxSession: null, state: 'idle', helpers: [], startedAt: AT, lastActivityAt: AT, source: 'hook_only', repoId: 'github.com/Lyssaen/ledge', branch });
const pr = (n: number, branch: string, extra: Partial<ReadPr> = {}): ReadPr => ({
  id: `github.com/Lyssaen/ledge#${n}`, forge: 'github', host: 'github.com', repo: 'Lyssaen/ledge', number: n, ref: `#${n}`, url: `https://github.com/Lyssaen/ledge/pull/${n}`, title: `PR ${n}`,
  state: 'open', branch, target: 'main', headSha: 'a'.repeat(40), pipeline: 'fail', approvals: { given: 1 }, mergeable: true, openThreads: 0, updatedAt: AT, blockers: [], head: 'Lyssaen/ledge', ...extra
});
/** A gh reader on doubles: the requests are those of `prs`. */
function reader(prs: ReadPr[]): ForgeReader {
  return {
    async list(_r, targets) { return prs.filter(p => targets.some(t => t.branch === p.branch && t.head === p.head)); },
    async detail(_r, n) { const p = prs.find(x => x.number === n)!; return { pr: p, description: 'd', author: 'pim', reviewers: [], labels: [], issues: [], jobs: [], threads: [], files: [], commits: [], mergeCommand: 'gh pr merge', mergeBlockers: ['pipeline'] }; },
    async file() { return '@@ -1 +1 @@\n+a'; },
    async act() { return { command: 'gh pr comment 226 -R Lyssaen/ledge --body-file -' }; },
    async defaultBranch() { return 'main'; },
    async hasCi() { return true; },
    async mine() { return []; }
  };
}

/** A forge that takes every review. */
const reviewer = (): ForgeReviewer => ({
  async view(repo, n) { return { url: `https://${repo.host}/${repo.path}/pull/${n}`, headSha: 'a'.repeat(40), open: true, verdicts: ['comment', 'changes', 'approve'], own: [] }; },
  async head() { return 'a'.repeat(40); },
  steps: (_r, _n, _v, texts) => [{ texts: texts.map(t => t.id), verdict: true, async run() { return Object.fromEntries(texts.map(t => [t.id, 'R1'])); } }],
  async open() { return 'https://github.com/acme/shop/pull/8'; },
  async people(_r, _n, query) { return [{ login: 'pim', name: query ?? '', knows: true }]; },
  async ask(_r, _n, add, message) { return { command: `ask ${add.join()} ${message}` }; }
});
/** No git configuration: every branch is taken as pushed to origin. */
const noGit = async () => ({ code: 1, stdout: '', stderr: '' });
let srv: Awaited<ReturnType<typeof startServer>> | undefined; let store: Store; let c: Client | undefined;
beforeEach(() => { process.env.LEDGE_HOME = mkdtempSync(join(tmpdir(), 'ledge-forge-srv-')); store = new Store(); });
afterEach(async () => { await c?.close(); await srv?.close(); srv = undefined; c = undefined; });

describe('server: pull and merge requests', () => {
  it('says it serves them, sends forge.state after the snapshot, then on each change', async () => {
    store.upsert(mk('s1', 'feat/ide-shell'));
    const prs = [pr(226, 'feat/ide-shell'), pr(227, 'feat/other')];
    const forge = createForgeService({ store, run: noGit, signedIn: async () => new Set(['github.com', 'gitlab.com']), installed: async () => true, readers: { gh: reader(prs) } });
    await forge.refresh();
    srv = await startServer({ store, tmux: fakeTmux(), port: 0, daemon: { version: '1.0.0', install: 'npm', systemd: false }, forge });
    c = await connect({ port: srv.port });
    expect((await c.next('snapshot')).daemon?.forge).toBe(true);
    const first = await c.next('forge.state') as ForgeStateMessage;
    expect(first.prs.map(p => [p.ref, p.sessions])).toEqual([['#226', ['s1']]]);
    store.upsert(mk('s2', 'feat/other'));
    await forge.refresh();
    const next = await c.next('forge.state') as ForgeStateMessage;
    expect(next.prs.map(p => p.ref).sort()).toEqual(['#226', '#227']);
  });

  it('answers forge.detail and forge.act with the same requestId; a refusal carries its code; an unknown request is unavailable', async () => {
    store.upsert(mk('s1', 'feat/ide-shell'));
    const forge = createForgeService({ store, run: noGit, signedIn: async () => new Set(['github.com', 'gitlab.com']), installed: async () => true, readers: { gh: reader([pr(226, 'feat/ide-shell')]) } });
    await forge.refresh();
    srv = await startServer({ store, tmux: fakeTmux(), port: 0, forge });
    c = await connect({ port: srv.port });
    await c.next('snapshot');
    c.send({ type: 'forge.detail', requestId: 'd1', prId: 'github.com/Lyssaen/ledge#226' });
    const d = await c.next('forge.detail.reply') as ForgeDetailReply;
    expect(d).toMatchObject({ requestId: 'd1', ok: true, detail: { author: 'pim', pr: { sessions: ['s1'] } } });
    c.send({ type: 'forge.act', requestId: 'a1', prId: 'github.com/Lyssaen/ledge#226', action: { kind: 'merge', headSha: 'a'.repeat(40) } });
    const refused = await c.next('forge.act.reply') as ForgeActReply;
    expect(refused).toMatchObject({ requestId: 'a1', ok: false, code: 'not_offered', message: 'the pipeline is not green' });
    c.send({ type: 'forge.act', requestId: 'a2', prId: 'github.com/Lyssaen/ledge#226', action: { kind: 'comment', body: 'Vu.' } });
    expect(await c.next('forge.act.reply')).toMatchObject({ requestId: 'a2', ok: true, command: 'gh pr comment 226 -R Lyssaen/ledge --body-file -' });
    c.send({ type: 'forge.file', requestId: 'f1', prId: 'github.com/Lyssaen/ledge#226', path: 'a.ts', headSha: 'a'.repeat(40) });
    expect(await c.next('forge.file.reply')).toEqual({ type: 'forge.file.reply', requestId: 'f1', ok: true, patch: '@@ -1 +1 @@\n+a' });
    c.send({ type: 'forge.detail', requestId: 'd2', prId: 'github.com/x/y#1' });
    expect(await c.next('forge.detail.reply')).toMatchObject({ requestId: 'd2', ok: false, code: 'unavailable' });
    c.send({ type: 'forge.act', requestId: 'a3', prId: 'github.com/x/y#1', action: { kind: 'rerun' } });
    expect(await c.next('forge.act.reply')).toMatchObject({ requestId: 'a3', ok: false, code: 'unavailable' });
  });

  it('an older daemon\'s place: without the service, no flag and no forge.state; a request is unavailable', async () => {
    srv = await startServer({ store, tmux: fakeTmux(), port: 0, daemon: { version: '1.0.0', install: 'npm', systemd: false } });
    c = await connect({ port: srv.port });
    expect((await c.next('snapshot')).daemon?.forge).toBeUndefined();
    c.send({ type: 'forge.detail', requestId: 'd1', prId: 'github.com/x/y#1' });
    expect(await c.next('forge.detail.reply')).toMatchObject({ requestId: 'd1', ok: false, code: 'unavailable' });
  });

  it('writes a review, publishes it for a request only another machine reads, tells every window, and lists the reviewers', async () => {
    const forge = createForgeService({ store, run: noGit, signedIn: async () => new Set(['github.com']), installed: async () => true, readers: { gh: reader([]) }, reviewers: { gh: reviewer() } });
    await forge.refresh();
    srv = await startServer({ store, tmux: fakeTmux(), port: 0, daemon: { version: '1.0.0', install: 'npm', systemd: false }, forge });
    c = await connect({ port: srv.port });
    const other = await connect({ port: srv.port });
    expect((await c.next('snapshot')).daemon?.forgeReview).toBe(true);
    await other.next('forge.desk'); await c.next('forge.desk');
    const id = 'github.com/acme/shop#7', url = 'https://github.com/acme/shop/pull/7', headSha = 'a'.repeat(40);
    c.send({ type: 'forge.text.set', requestId: 't1', key: url, text: { at: { kind: 'general' }, body: 'Good', state: 'kept', headSha } });
    const kept = await c.next('forge.text.reply') as ForgeTextReply;
    expect(kept).toMatchObject({ requestId: 't1', ok: true });
    c.send({ type: 'forge.act', requestId: 'p1', prId: id, action: { kind: 'publish', verdict: 'approve', texts: [kept.id!], headSha } });
    expect(await c.next('forge.act.reply')).toMatchObject({ requestId: 'p1', ok: true });
    const states: string[] = [];
    while (states.at(-1) !== 'sent') states.push((await other.next('forge.desk') as ForgeDeskMessage).texts![url]![0]!.state);
    expect(states).toEqual(['kept', 'sending', 'sent']);
    c.send({ type: 'forge.act', requestId: 'p2', prId: 'gitlab.example/acme/shop#7', action: { kind: 'publish', verdict: 'approve', texts: [], headSha } });
    expect(await c.next('forge.act.reply')).toMatchObject({ requestId: 'p2', ok: false, code: 'unavailable', message: expect.stringContaining('not signed in to gitlab.example') });
    c.send({ type: 'forge.reviewers', requestId: 'r1', prId: id, query: 'pi' });
    expect(await c.next('forge.reviewers.reply')).toEqual({ type: 'forge.reviewers.reply', requestId: 'r1', ok: true, people: [{ login: 'pim', name: 'pi', knows: true }] });
    c.send({ type: 'forge.act', requestId: 'a1', prId: id, action: { kind: 'askReviewers', add: ['pim', 'pim'], message: 'Look?' } });
    expect(await c.next('forge.act.reply')).toMatchObject({ requestId: 'a1', ok: true, command: 'ask pim Look?' });
    await other.close();
  });

  it('hands a request to a new agent, whose texts come by `ledge pr`, from that session and its key alone', async () => {
    const acts: string[] = [], mine = pr(226, 'feat/cart', { pipeline: 'ok' }), gh = reader([mine]), folder = mkdtempSync(join(tmpdir(), 'ledge-copy-'));
    const forge = createForgeService({ store, run: noGit, signedIn: async cli => new Set(cli === 'gh' ? ['github.com'] : []), installed: async () => true,
      readers: { gh: { ...gh, async mine() { return [{ pr: mine, repo: forgeOf('https://github.com/Lyssaen/ledge')!, roles: ['author'] }]; }, async act(_r, _p, a) { acts.push(a.kind); return { command: '' }; } } } });
    await forge.refresh();
    const forgeCopies = { async open() { return { path: folder, cloned: false }; }, async close() { return { removed: true as const }; } };
    srv = await startServer({ store, tmux: fakeTmux(), port: 0, daemon: { version: '1.0.0', install: 'npm', systemd: false }, forge, forgeCopies });
    c = await connect({ port: srv.port });
    expect((await c.next('snapshot')).daemon?.forgeMandates).toBe(true);
    await c.next('forge.desk');
    const prId = mine.id;
    c.send({ type: 'forge.detail', requestId: 'd1', prId });
    expect((await c.next('forge.detail.reply') as ForgeDetailReply).detail).toMatchObject({ fork: false, here: false });
    c.send({ type: 'forge.delegate', requestId: 'g1', prId, kind: 'fix', threads: [], followUp: false, mergeAfter: false, prompt: 'Mind the tests', launch: { tool: 'claude' } });
    expect(await c.next('forge.delegate.reply')).toMatchObject({ requestId: 'g1', ok: true });
    let m: Mandate | undefined;
    while (!m?.session) { m = (await c.next('forge.desk') as ForgeDeskMessage).mandates![0]!; expect(m.error).toBeUndefined(); }
    expect([m.state, store.get(m.session)?.cwd]).toEqual(['working', folder]);
    // Another session, or this one without its key, is not heard.
    store.upsert(mk('s1', 'main'));
    c.send({ type: 'pr.cmd', rid: 'x1', by: m.session, mr: '226', cmd: { op: 'show' } });
    expect((await c.next('pr.result')).reason).toContain('clé');
    const as = (id: string) => ({ port: srv!.port, cwd: folder, env: { LEDGE_SESSION: id, LEDGE_SESSION_KEY: sessionKey(id)! } });
    expect(await runPr(['show', '226'], as('s1'))).toMatchObject({ code: 1, line: expect.stringContaining('aucune demande') });
    expect(await runPr(['show', '#226'], as(m.session))).toMatchObject({ code: 0, line: expect.stringContaining('Mind the tests') });
    writeFileSync(join(folder, 't.json'), JSON.stringify({ texts: [{ at: { kind: 'general' }, body: 'Done' }, { at: { kind: 'reply', threadId: 'no' }, body: 'x' }] }));
    expect(await runPr(['propose', '226', '--file', 't.json'], as(m.session))).toEqual({ code: 1, line: '1 texte proposé à l\'utilisateur, rien n\'est envoyé\n- texte 2 refusé : aucun fil no dans cette demande' });
    writeFileSync(join(folder, 'bad.json'), '{ "texts": [], "publish": true }');
    expect((await runPr(['propose', '226', '--file', 'bad.json'], as(m.session))).code).toBe(1);
    expect((await runPr(['propose', '226', '--file', join(process.env.LEDGE_HOME!, 'token')], as(m.session))).line).toContain('à Ledge');
    expect((await runPr(['done', '226', 'All fixed'], as(m.session))).code).toBe(0);
    let desk = await c.next('forge.desk') as ForgeDeskMessage;
    while (desk.mandates![0]!.state !== 'done') desk = await c.next('forge.desk') as ForgeDeskMessage;
    expect(desk).toMatchObject({ mandates: [{ summary: 'All fixed' }], texts: { [mine.url.toLowerCase()]: [{ state: 'proposed', body: 'Done', by: m.session }] } });
    expect(acts).toEqual([]);
    // It still works in the copy: another is refused, and it is the one to offer.
    c.send({ type: 'forge.delegate', requestId: 'g2', prId, kind: 'fix', threads: [], followUp: false, mergeAfter: false, prompt: '', launch: { tool: 'claude' } });
    expect(await c.next('forge.delegate.reply')).toMatchObject({ requestId: 'g2', ok: false, code: 'busy', session: m.session });
  });

  it('says how a merge asked for ahead ended to a front that connects, until it is seen', async () => {
    const mine = pr(226, 'feat/cart'), key = mine.url.toLowerCase(), end = { id: 'merge:1', key, prId: mine.id, forge: 'github', ref: '#226', outcome: 'cancelled', reason: 'pipeline', at: '2026-12-31T10:00:00.000Z' };
    writeFileSync(join(process.env.LEDGE_HOME!, 'forge-desk.json'), JSON.stringify({ version: 1, requests: { [key]: { mandate: { key, prId: mine.id, kind: 'fix', state: 'done', startedAt: end.at, threads: [], followUp: false, prompt: '', copies: [], ended: end } } } }));
    const forge = createForgeService({ store, run: noGit, signedIn: async () => new Set(['github.com']), installed: async () => true, readers: { gh: reader([mine]) } });
    srv = await startServer({ store, tmux: fakeTmux(), port: 0, daemon: { version: '1.0.0', install: 'npm', systemd: false }, forge, forgeCopies: { async open() { throw new Error('none'); }, async close() { return { removed: true as const }; } } });
    c = await connect({ port: srv.port });
    expect((await c.next('operator.state')).merges).toEqual([end]);
    c.send({ type: 'forge.mandate.set', requestId: 'm0', key });
    expect(await c.next('forge.mandate.reply')).toMatchObject({ requestId: 'm0', ok: false, code: 'invalid' });
    c.send({ type: 'forge.mandate.set', requestId: 'm1', key, seen: 'merge:1' });
    expect(await c.next('operator.state')).toEqual({ type: 'operator.state', notices: [] });
    expect(await c.next('forge.mandate.reply')).toMatchObject({ requestId: 'm1', ok: true });
  });

  it('starts the agent of a role as any launch does: the agent’s own model when chosen, and another tool when the planned one is missing', async () => {
    const file = pathOf({ kind: 'role', role: 'relecteur' }), bin = mkdtempSync(join(tmpdir(), 'ledge-bin-')); standIn(bin, AGENT_BIN.codex);
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, '---\nlabel: Relecteur\nquand: relire\noutils: [cursor, codex]\nraison: habitude\nmodeles: { codex: gpt-5.5 }\n---\nRelis la branche.\n');
    const all = [pr(226, 'feat/cart'), pr(227, 'feat/list')], gh = reader(all);
    const forge = createForgeService({ store, run: noGit, signedIn: async cli => new Set(cli === 'gh' ? ['github.com'] : []), installed: async () => true,
      readers: { gh: { ...gh, async mine() { return all.map(x => ({ pr: x, repo: forgeOf('https://github.com/Lyssaen/ledge')!, roles: ['author' as const] })); } } } });
    await forge.refresh();
    const forgeCopies = { async open() { return { path: mkdtempSync(join(tmpdir(), 'ledge-copy-')), cloned: false }; }, async close() { return { removed: true as const }; } };
    srv = await startServer({ store, tmux: fakeTmux(), port: 0, daemon: { version: '1.0.0', install: 'npm', systemd: false }, forge, forgeCopies, agentEnv: async () => ({ ...process.env, PATH: bin }) });
    c = await connect({ port: srv.port });
    const hand = async ({ id: prId, url }: ReadPr, launch: object): Promise<Session> => {
      c!.send({ type: 'forge.delegate', requestId: prId, prId, kind: 'fix', threads: [], followUp: false, mergeAfter: false, prompt: '', launch } as ClientMessage);
      expect(await c!.next('forge.delegate.reply')).toMatchObject({ requestId: prId, ok: true });
      let m: Mandate | undefined;
      while (!m?.session) { m = (await c!.next('forge.desk') as ForgeDeskMessage).mandates?.find(x => x.key === url.toLowerCase()); expect(m?.error).toBeUndefined(); }
      return store.get(m.session)!;
    };
    expect(await hand(all[0]!, { tool: 'cursor', toolFromRole: true, model: 'auto', role: 'relecteur' })).toMatchObject({ tool: 'codex', model: 'gpt-5.5' });
    expect((await hand(all[1]!, { tool: 'codex', ownModel: true, role: 'relecteur' })).model).toBeUndefined();
  });
});
