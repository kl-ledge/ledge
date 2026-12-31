import { beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prKey, type PrText, type PrTextAt, type PrVerdict } from '@ledge/protocol';
import { createForgeDesk, DESK_KEEP_MS, type ForgeDesk } from '../src/daemon/forge/desk.js';
import { githubReview } from '../src/daemon/forge/github-review.js';
import { gitlabReview } from '../src/daemon/forge/gitlab-review.js';
import { createPublisher, UNSURE_WAIT_MS } from '../src/daemon/forge/publish.js';
import { forgeOf, type ForgeRepo, type ForgeRun, type ForgeRunResult } from '../src/daemon/forge/run.js';

const HEAD = 'a'.repeat(40), NEXT = 'b'.repeat(40);
const T0 = Date.parse('2026-12-31T10:00:00.000Z');
const GH = 'https://github.com/acme/shop/pull/7', GL = 'https://gitlab.example/acme/shop/-/merge_requests/7';
let dir: string, clock: number;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ledge-publish-')); clock = T0; });
const openDesk = () => createForgeDesk(join(dir, 'forge-desk.json'), () => clock);

type Call = { args: string[]; input?: string; json?: any };
type Answer = Partial<ForgeRunResult> | undefined;
const OK = (o: unknown): ForgeRunResult => ({ code: 0, stdout: typeof o === 'string' ? o : JSON.stringify(o), stderr: '' });
const HTTP = (n: number, message: string): ForgeRunResult => ({ code: 0, stdout: JSON.stringify({ message }), stderr: `glab: ${message} (HTTP ${n})` });
const LOST: ForgeRunResult = { code: 1, stdout: '', stderr: 'timed out after 20 s' };

interface Note { id: number; body: string; mine: boolean; at: string; position?: Record<string, unknown> }
/** A GitLab that keeps what is written to it. `on`: answers a write in its place, or after it with `after`. */
function gitlab() {
  const s = { head: HEAD, state: 'opened', author: 'lead', reviewers: ['me'] as string[], reviewerState: 'unreviewed', canApprove: true, approved: false, drafts: 0, single: false, seq: 100,
    threads: [{ id: 'd1', notes: [{ id: 1, body: 'Why?', mine: false, at: '2026-12-30T10:00:00.000Z' }] }] as Array<{ id: string; notes: Note[] }>,
    writes: [] as Call[], all: [] as Call[], on: (_c: Call, _i: number): { answer?: Answer; after?: Answer } | undefined => undefined };
  const ids: Record<string, number> = { me: 1, lead: 2, pim: 3, nova: 4 };
  const run: ForgeRun = async (_file, args, opts = {}) => {
    const method = args.includes('--method') ? args[args.indexOf('--method') + 1]! : 'GET';
    const c: Call = { args, input: opts.input, json: opts.input ? JSON.parse(opts.input) : undefined };
    s.all.push(c);
    const path = args.find(a => /^(projects|users?)\b/.test(a))!.replace(/[?&]per_page=\d+&page=(\d+)/, (_m, p) => (p === '1' ? '' : '&page=2'));
    const mr = path.replace('projects/acme%2Fshop/merge_requests/7', '');
    const people = (names: string[]) => names.map(n => ({ id: ids[n], username: n, name: n.toUpperCase() }));
    if (method === 'GET') {
      if (path.endsWith('&page=2')) return OK([]);
      if (path === 'user') return OK({ id: 1, username: 'me' });
      if (path.startsWith('users?username=')) { const n = path.slice(15); return OK(ids[n] ? people([n]) : []); }
      if (mr === '') return OK({ iid: 7, web_url: GL, state: s.state, sha: s.head, author: { username: s.author }, reviewers: people(s.reviewers), diff_refs: { base_sha: '1'.repeat(40), start_sha: '2'.repeat(40), head_sha: s.head } });
      if (mr === '/approvals') return OK({ user_can_approve: s.canApprove && !s.approved, user_has_approved: s.approved });
      if (mr === '/reviewers') return OK(s.reviewers.map(n => ({ user: { username: n }, state: n === 'me' ? s.reviewerState : 'unreviewed' })));
      if (mr === '/draft_notes') return OK(Array.from({ length: s.drafts }, (_, i) => ({ id: i })));
      if (mr === '/discussions') return OK(s.threads.map(t => ({ id: t.id, notes: t.notes.map(n => ({ id: n.id, body: n.body, author: { username: n.mine ? 'me' : 'lead' }, created_at: n.at, position: n.position ?? null })) })));
      if (path.startsWith('projects/acme%2Fshop/users')) return OK(people(['pim', 'nova', 'lead']));
      if (path.startsWith('projects/acme%2Fshop/merge_requests?')) return OK([{ author: { username: 'pim' }, reviewers: people(['nova']) }]);
      return HTTP(404, `404 unexpected ${path}`);
    }
    s.writes.push(c);
    const o = s.on(c, s.writes.length);
    if (o?.answer) return { code: 0, stdout: '', stderr: '', ...o.answer };
    const at = new Date(clock).toISOString();
    let out: ForgeRunResult = HTTP(404, '404 unexpected write');
    const reply = /^\/discussions\/(\w+)\/notes$/.exec(mr);
    if (mr === '/discussions' || mr === '/notes') {
      const n: Note = { id: ++s.seq, body: c.json.body, mine: true, at, position: c.json.position };
      s.threads.push({ id: `d${n.id}`, notes: [n] });
      out = OK(mr === '/notes' ? { id: n.id } : { id: `d${n.id}`, notes: [{ id: n.id }] });
    } else if (reply) {
      const n: Note = { id: ++s.seq, body: c.json.body, mine: true, at };
      s.threads.find(t => t.id === reply[1])!.notes.push(n);
      out = OK({ id: n.id });
    } else if (mr === '/approve') {
      if (c.json.sha !== s.head) return HTTP(409, 'SHA does not match HEAD of source branch');
      if (s.approved) return HTTP(401, '401 Unauthorized');
      s.approved = true; out = OK({ user_has_approved: true });
    } else if (mr === '/draft_notes/bulk_publish') { if (s.canApprove) s.reviewerState = c.json.reviewer_state; out = OK(''); }
    else if (mr === '' && method === 'PUT') {
      const names = (c.json.reviewer_ids as number[]).map(i => Object.keys(ids).find(k => ids[k] === i)!);
      s.reviewers = s.single ? names.slice(0, 1) : names;
      out = OK({ reviewers: people(s.reviewers) });
    }
    return o?.after ? { code: 0, stdout: '', stderr: '', ...o.after } : out;
  };
  return Object.assign(s, { run });
}

/** A GitHub that keeps the reviews, the replies and the comments written to it. */
function github() {
  const s = { head: HEAD, state: 'OPEN', mine: false, seq: 0, writes: [] as Call[], all: [] as Call[], pendingOnSite: false, comments: [] as any[], asked: ['nova'] as string[],
    reviews: [] as Array<{ id: string; state: string; body: string; at: string; oid: string }>,
    threads: [{ id: 'PRRT_1', path: 'src/a.ts', line: 3, comments: [{ id: 'c0', body: 'Why?', mine: false, at: '2026-12-30T10:00:00Z' }] }] as Array<{ id: string; path: string; line: number; comments: Array<{ id: string; body: string; mine: boolean; at: string }> }>,
    on: (_c: Call, _i: number): { answer?: Answer; after?: Answer } | undefined => undefined };
  const run: ForgeRun = async (_file, args, opts = {}) => {
    const c: Call = { args, input: opts.input, json: opts.input?.startsWith('{') ? JSON.parse(opts.input) : undefined };
    s.all.push(c);
    const query: string = c.json?.query ?? '', v = c.json?.variables ?? {}, at = new Date(clock).toISOString();
    if (query) {
      // As GitHub does: a variable declared and not used, or used and not declared, refuses the whole call.
      const [head, ...body] = query.split('{'), names = (t: string) => [...new Set([...t.matchAll(/\$(\w+)/g)].map(m => m[1]!))].sort();
      expect(names(body.join('{'))).toEqual(names(head!));
      expect(names(head!)).toEqual(expect.arrayContaining(Object.keys(v)));
    }
    const write = query.startsWith('mutation') || args.includes('POST');
    if (!write) {
      if (query.includes('assignableUsers')) return OK({ data: { repository: { pullRequest: { author: { login: 'lead' } }, pullRequests: { nodes: [{ author: { login: 'pim' }, latestReviews: { nodes: [{ author: { login: 'nova', name: 'Nova' } }] } }] }, assignableUsers: { nodes: [{ login: 'pim', name: 'Pim' }, { login: 'nova', name: 'Nova' }, { login: 'lead', name: null }] } } } });
      return OK({ data: { repository: { pullRequest: { id: 'PR_7', url: GH, state: s.state, headRefOid: s.head, viewerDidAuthor: s.mine,
        reviews: { nodes: [...(s.pendingOnSite ? [{ id: 'p', state: 'PENDING', body: '', createdAt: at, viewerDidAuthor: true }] : []), ...s.reviews.map(r => ({ id: r.id, state: r.state, body: r.body, createdAt: r.at, viewerDidAuthor: true, commit: { oid: r.oid } }))] },
        comments: { nodes: s.comments },
        reviewThreads: { pageInfo: { hasNextPage: false }, nodes: s.threads.map(t => ({ id: t.id, path: t.path, line: t.line, comments: { nodes: t.comments.map(x => ({ id: x.id, body: x.body, createdAt: x.at, viewerDidAuthor: x.mine })) } })) } } } } });
    }
    s.writes.push(c);
    const o = s.on(c, s.writes.length);
    if (o?.answer) return { code: 0, stdout: '', stderr: '', ...o.answer };
    let out: ForgeRunResult;
    if (query.includes('addPullRequestReviewThreadReply')) { const id = `c${++s.seq}`; s.threads.find(t => t.id === v.t)!.comments.push({ id, body: v.b, mine: true, at }); out = OK({ data: { addPullRequestReviewThreadReply: { comment: { id } } } }); }
    else if (query.includes('addPullRequestReview(')) {
      const id = `R${++s.seq}`;
      s.reviews.push({ id, state: { COMMENT: 'COMMENTED', APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED' }[v.e as string]!, body: v.b ?? '', at, oid: v.c });
      const nodes = (v.l as any[]).map(l => { const cid = `c${++s.seq}`; s.threads.push({ id: `T${s.seq}`, path: l.path, line: l.line, comments: [{ id: cid, body: l.body, mine: true, at }] }); return { id: cid, path: l.path, body: l.body }; });
      out = OK({ data: { addPullRequestReview: { pullRequestReview: { id, comments: { nodes } } } } });
    } else if (args.some(a => a.endsWith('/requested_reviewers'))) { s.asked.push(...c.json.reviewers); out = OK({ requested_reviewers: s.asked.map(login => ({ login })) }); }
    else if (args.some(a => a.endsWith('/comments'))) { s.comments.push({ id: 'IC1', body: c.json.body, createdAt: at, viewerDidAuthor: true }); out = OK({ id: 5 }); }
    else out = { code: 1, stdout: '', stderr: 'unexpected' };
    return o?.after ? { code: 0, stdout: '', stderr: '', ...o.after } : out;
  };
  return Object.assign(s, { run });
}

const setup = (forge: 'gh' | 'glab', run: ForgeRun, desk: ForgeDesk = openDesk()) => {
  const repo: ForgeRepo = forgeOf(forge === 'gh' ? 'https://github.com/acme/shop.git' : 'https://gitlab.example/acme/shop.git')!;
  const reviewer = forge === 'gh' ? githubReview(run) : gitlabReview(run);
  const touched: string[] = [];
  const pub = createPublisher({ desk, now: () => clock, forge: { async reviewOf() { return { repo, number: 7, reviewer }; }, touched: id => { touched.push(id); } } });
  const url = forge === 'gh' ? GH : GL;
  const write = (at: PrTextAt, body: string, extra: { state?: 'proposed' | 'kept' | 'dropped'; headSha?: string } = {}) => desk.setText(url, { at, body, state: extra.state ?? 'kept', headSha: extra.headSha ?? HEAD });
  const send = (texts: string[], verdict: PrVerdict = 'comment', headSha = HEAD) => pub.publish('p', { kind: 'publish', verdict, texts, headSha });
  const texts = (): PrText[] => desk.state().texts?.[prKey(url)] ?? [];
  return { desk, pub, write, send, texts, touched, reviewer, repo, states: () => texts().map(t => t.state) };
};
const general: PrTextAt = { kind: 'general' };
const line = (n: number, extra = {}): PrTextAt => ({ kind: 'line', path: 'src/a.ts', line: n, side: 'new', ...extra });
const reply: PrTextAt = { kind: 'reply', threadId: 'd1' };

describe('the texts on the desk', () => {
  it('survive a restart, and one on its way when the daemon stopped is unsure', async () => {
    const d = openDesk();
    const a = await d.setText(GL, { at: general, body: 'One', state: 'kept', headSha: HEAD });
    const b = await d.setText(GL, { at: line(3), body: '', state: 'proposed', headSha: HEAD });
    await d.mark(GL, [a], { state: 'sending' });
    const again = openDesk();
    expect(again.state().texts![prKey(GL)]).toMatchObject([{ id: a, state: 'unsure', by: 'owner', body: 'One' }, { id: b, state: 'proposed', body: '' }]);
  });
  it('one is changed by its id, not while it goes nor once sent; an unsure one may only be dropped', async () => {
    const d = openDesk(), t = { at: general, body: 'One', state: 'kept' as const, headSha: HEAD };
    const id = await d.setText(GL, t);
    expect(await d.setText(GL, { ...t, id, body: 'Two' })).toBe(id);
    const release = d.hold(GL, [id]);
    await expect(d.setText(GL, { ...t, id })).rejects.toMatchObject({ code: 'busy' });
    release();
    expect(d.texts(GL)[0]!.body).toBe('Two');
    await d.mark(GL, [id], { state: 'unsure' });
    await expect(d.setText(GL, { ...t, id })).rejects.toMatchObject({ code: 'busy' });
    await d.setText(GL, { ...t, id, state: 'dropped' });
    await d.mark(GL, [id], { state: 'sent', forgeId: '9' });
    await expect(d.setText(GL, { ...t, id })).rejects.toMatchObject({ code: 'not_offered' });
    await expect(d.setText(GL, { ...t, id: 'nope' })).rejects.toMatchObject({ code: 'unavailable' });
    expect(d.state().texts![prKey(GL)]).toMatchObject([{ body: 'One', state: 'sent', forgeId: '9' }]);
  });
  it('sent and dropped ones go seven days after the request ends; what the owner wrote and did not send stays', async () => {
    const d = openDesk(), t = { at: general, state: 'kept' as const, headSha: HEAD };
    const [a, b, c] = [await d.setText(GH, { ...t, body: 'sent' }), await d.setText(GH, { ...t, body: 'mine' }), await d.setText(GH, { ...t, body: 'no', state: 'dropped' })];
    await d.mark(GH, [a], { state: 'sent' });
    const closed = [{ url: GH, state: 'merged', updatedAt: new Date(T0).toISOString() }] as never;
    clock += DESK_KEEP_MS - 1; d.sync(closed, new Set(['github.com']));
    expect(d.state().texts![prKey(GH)]!.map(x => x.id)).toEqual([a, b, c]);
    clock += 2; d.sync(closed, new Set(['github.com']));
    expect(d.state().texts![prKey(GH)]!.map(x => x.id)).toEqual([b]);
  });
  it('one that could not be written is refused, and not shown as kept', async () => {
    const d = createForgeDesk(join(dir, 'home', 'forge-desk.json'), () => clock);
    // A plain file where its folder should be: no system can write below it, whoever runs the test.
    writeFileSync(join(dir, 'home'), '');
    await expect(d.setText(GL, { at: general, body: 'One', state: 'kept', headSha: HEAD })).rejects.toThrow();
    expect(d.state().texts).toBeUndefined();
  });
});

describe('publishing on GitLab', () => {
  it('sends one call per text, at its place, then the approval on the head seen; no body in an argument', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const ids = [await t.write(reply, 'Because.'), await t.write(line(12), 'Added'), await t.write(line(4, { side: 'old', from: 'src/old.ts' }), 'Removed'),
      await t.write(line(9, { otherLine: 7 }), 'Same'), await t.write(general, 'Secret words')];
    await t.write(line(1), 'being written', { state: 'proposed' });
    await t.send(ids, 'approve');
    expect(g.writes.map(w => w.args.find(a => a.startsWith('projects/'))!.split('/7')[1])).toEqual(['/discussions/d1/notes', '/discussions', '/discussions', '/discussions', '/notes', '/approve']);
    const refs = { position_type: 'text', base_sha: '1'.repeat(40), start_sha: '2'.repeat(40), head_sha: HEAD, new_path: 'src/a.ts' };
    expect(g.writes.slice(1, 4).map(w => w.json.position)).toEqual([{ ...refs, old_path: 'src/a.ts', new_line: 12 }, { ...refs, old_path: 'src/old.ts', old_line: 4 }, { ...refs, old_path: 'src/a.ts', new_line: 9, old_line: 7 }]);
    expect(g.writes[5]!.json).toEqual({ sha: HEAD });
    expect(JSON.stringify(g.all.map(c => c.args))).not.toContain('Secret');
    expect(t.states()).toEqual(['sent', 'sent', 'sent', 'sent', 'sent', 'proposed']);
    expect(t.texts()[0]!.forgeId).toBe('101');
    expect(t.touched).toEqual(['p']);
  });
  it('a head that moved is stale and nothing goes; so is a line written on another commit', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const id = await t.write(line(3), 'x');
    g.head = NEXT;
    await expect(t.send([id], 'approve')).rejects.toMatchObject({ code: 'stale' });
    await expect(t.send([id], 'approve', NEXT)).rejects.toMatchObject({ code: 'stale' });
    expect(g.writes).toEqual([]);
    expect(t.states()).toEqual(['kept']);
  });
  it('a failure at the third of five leaves two sent, one failed with its reason and two kept; asked again, the same list sends three', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const ids: string[] = [];
    for (const n of [1, 2, 3, 4, 5]) ids.push(await t.write(line(n), `text ${n}`));
    g.on = (_c, i) => (i === 3 ? { answer: HTTP(400, '400 Bad request - line is not in the diff') } : undefined);
    await expect(t.send(ids, 'approve')).rejects.toThrow(/line is not in the diff/);
    expect(t.states()).toEqual(['sent', 'sent', 'failed', 'kept', 'kept']);
    expect(t.texts()[2]!.error).toMatch(/line is not in the diff/);
    expect(g.approved).toBe(false);
    g.on = () => undefined; g.writes.length = 0;
    await t.send(ids, 'approve');
    expect(g.writes.map(w => w.json.body ?? 'approve')).toEqual(['text 3', 'text 4', 'text 5', 'approve']);
    expect(t.states()).toEqual(['sent', 'sent', 'sent', 'sent', 'sent']);
    expect(t.texts()[2]).not.toHaveProperty('error');
  });
  it('no answer: the request is read again, and a text already there is sent, once', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const ids = [await t.write(line(1), 'one\r\ntwo  '), await t.write(general, 'end')];
    g.on = (_c, i) => (i === 1 ? { after: LOST } : undefined);
    await t.send(ids);
    expect(t.states()).toEqual(['sent', 'sent']);
    expect(g.writes).toHaveLength(2);
  });
  it('a push while the review goes: what has not gone stays kept, with or without a lost answer', async () => {
    for (const lost of [false, true]) {
      dir = mkdtempSync(join(tmpdir(), 'ledge-publish-'));
      const g = gitlab(), t = setup('glab', g.run);
      const ids = [await t.write(reply, 'One'), await t.write(general, 'Two'), await t.write(general, 'Three')];
      g.on = (_c, i) => { if (i === 1) { g.head = NEXT; return lost ? { after: LOST } : undefined; } return undefined; };
      await expect(t.send(ids, 'approve')).rejects.toMatchObject({ code: 'stale' });
      expect([g.writes.length, t.states()]).toEqual([1, ['sent', 'kept', 'kept']]);
      // The verdict alone was left: the texts went, and it says so.
      g.head = HEAD; g.on = (_c, i) => { if (i === 3) g.head = NEXT; return undefined; };
      await expect(t.send(ids, 'approve')).rejects.toMatchObject({ code: 'verdict_failed' });
      expect([g.approved, g.writes.length, t.states()]).toEqual([false, 3, ['sent', 'sent', 'sent']]);
    }
  });
  it('two general texts with the same words: the one that did not arrive is not taken for the other', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const ids = [await t.write(general, 'Thanks'), await t.write(general, 'Thanks')];
    g.on = (_c, i) => (i === 2 ? { answer: LOST } : undefined);
    await expect(t.send(ids)).rejects.toThrow('timed out');
    expect(t.states()).toEqual(['sent', 'unsure']);
  });
  it('no answer and nothing there: unsure, not sent again at once, then read again before it is', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const ids = [await t.write(line(1), 'one'), await t.write(general, 'end')];
    g.on = (_c, i) => (i === 1 ? { answer: LOST } : undefined);
    await expect(t.send(ids)).rejects.toThrow();
    expect(t.states()).toEqual(['unsure', 'kept']);
    await expect(t.send(ids)).rejects.toMatchObject({ code: 'busy' });
    expect(g.writes).toHaveLength(1);
    clock += UNSURE_WAIT_MS;
    await t.send(ids);
    expect(g.writes.map(w => w.json.body)).toEqual(['one', 'one', 'end']);
  });
  it('a daemon stopped while a text went: it is looked for on the forge, and not sent twice; an older one with the same words does not count', async () => {
    const g = gitlab(), first = setup('glab', g.run);
    g.threads.push({ id: 'd2', notes: [{ id: 2, body: 'one', mine: true, at: '2026-12-01T10:00:00.000Z' }] });
    const [a, b] = [await first.write(general, 'one'), await first.write(general, 'two')];
    await first.desk.mark(GL, [a, b], { state: 'sending' });
    g.threads.push({ id: 'd3', notes: [{ id: 3, body: 'two', mine: true, at: new Date(clock).toISOString() }] });
    clock += UNSURE_WAIT_MS;
    const t = setup('glab', g.run, openDesk());
    expect(t.states()).toEqual(['unsure', 'unsure']);
    await t.send([a, b]);
    expect(g.writes.map(w => w.json.body)).toEqual(['one']);
    expect(t.texts().map(x => x.forgeId)).toEqual(['101', '3']);
  });
  it('an unsure line after new commits: found though GitLab moved its line, or else failed, to be written again on the new head', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const [a, b] = [await t.write(line(1), 'ditto'), await t.write(line(8), 'ditto')];
    await t.desk.mark(GL, [a, b], { state: 'sending', sentAt: clock });
    await t.desk.mark(GL, [a, b], { state: 'unsure' });
    g.threads.push({ id: 'd2', notes: [{ id: 2, body: 'ditto', mine: true, at: new Date(clock).toISOString(), position: { new_path: 'src/a.ts', new_line: 12 } }] });
    g.head = NEXT; clock += UNSURE_WAIT_MS;
    await expect(t.send([a, b], 'comment', NEXT)).rejects.toMatchObject({ code: 'stale' });
    expect(t.states()).toEqual(['sent', 'failed']);
    await t.desk.setText(GL, { id: b, at: line(12), body: 'ditto', state: 'kept', headSha: NEXT });
    await t.send([a, b], 'comment', NEXT);
    expect(g.writes.map(w => w.json.position.new_line)).toEqual([12]);
    expect(t.states()).toEqual(['sent', 'sent']);
  });
  it('two publications at once: the second is busy', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const id = await t.write(general, 'one');
    const first = t.send([id]);
    await expect(t.send([id])).rejects.toMatchObject({ code: 'busy' });
    await first;
    expect(g.writes).toHaveLength(1);
  });
  it('every text gone and the approval refused: said so, and asked again only the approval goes; one already given is not given twice', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const id = await t.write(general, 'one');
    g.on = c => (c.args.some(a => a.endsWith('/approve')) ? { answer: HTTP(403, '403 Forbidden') } : undefined);
    await expect(t.send([id], 'approve')).rejects.toMatchObject({ code: 'verdict_failed' });
    g.on = c => (c.args.some(a => a.endsWith('/approve')) ? { after: LOST } : undefined);
    await t.send([id], 'approve');
    await t.send([id], 'approve');
    expect(g.writes.map(w => w.json.body ?? 'approve')).toEqual(['one', 'approve', 'approve']);
  });
  it('the head moving between the check and the approval: GitLab refuses it', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    g.on = () => { g.head = NEXT; return undefined; };
    await expect(t.send([], 'approve')).rejects.toMatchObject({ code: 'stale' });
    expect(g.approved).toBe(false);
  });
  it('asks for changes through the reviewer\'s state, and checks that GitLab recorded it', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const id = await t.write(general, 'No');
    await t.send([id], 'changes');
    expect(g.writes.at(-1)!.json).toEqual({ reviewer_state: 'requested_changes' });
    const h = gitlab(), u = setup('glab', h.run);
    h.on = c => (c.json?.reviewer_state ? { answer: OK('') } : undefined);
    await expect(u.send([await u.write(general, 'No')], 'changes')).rejects.toMatchObject({ code: 'verdict_failed' });
  });
  it('offers only what the account can do; a pending draft on GitLab would leave with a request for changes', async () => {
    const offers = async (change: (g: ReturnType<typeof gitlab>) => void) => { const g = gitlab(); change(g); const t = setup('glab', g.run); return (await t.reviewer.view(t.repo, 7)).verdicts; };
    expect(await offers(() => undefined)).toEqual(['comment', 'changes', 'approve']);
    expect(await offers(g => { g.canApprove = false; })).toEqual(['comment']);
    expect(await offers(g => { g.reviewers = []; })).toEqual(['comment', 'approve']);
    expect(await offers(g => { g.drafts = 1; })).toEqual(['comment', 'approve']);
    const g = gitlab(), t = setup('glab', g.run);
    g.canApprove = false;
    await expect(t.send([await t.write(general, 'x')], 'approve')).rejects.toMatchObject({ code: 'not_offered' });
    expect(g.writes).toEqual([]);
  });
  it('a line that GitLab would run as a command is written as text', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    g.on = (_c, i) => (i === 1 ? { after: LOST } : undefined);
    await t.send([await t.write(general, 'Then:\n/merge\n```npm test``` passes\n/approve\n<!--\n```\n-->\n  /close now')]);
    expect(g.writes.map(w => w.json.body)).toEqual(['Then:\n\\/merge\n```npm test``` passes\n\\/approve\n<!--\n```\n-->\n  \\/close now']);
    expect(t.states()).toEqual(['sent']);
  });
  it('sends nothing for a text not kept, an unknown one, a comment without text, or a request that is over', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const [p, k] = [await t.write(general, 'x', { state: 'proposed' }), await t.write(general, 'y')];
    await expect(t.send([k, p])).rejects.toMatchObject({ code: 'invalid' });
    await expect(t.send([k, 'nope'])).rejects.toMatchObject({ code: 'invalid' });
    await expect(t.send([])).rejects.toMatchObject({ code: 'invalid' });
    g.state = 'merged';
    await expect(t.send([k])).rejects.toMatchObject({ code: 'not_offered' });
    expect(g.writes).toEqual([]);
    expect(t.states()).toEqual(['proposed', 'kept']);
  });
  it('tells every step to the desk, and keeps no secret of the forge\'s answer', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    const seen: string[] = [];
    t.desk.onChange(() => seen.push(t.states().join()));
    const ids = [await t.write(line(1), 'one'), await t.write(line(2), 'two')];
    seen.length = 0;
    g.on = (_c, i) => (i === 2 ? { answer: HTTP(400, 'token=glpat-abcdefghijklmnop refused') } : undefined);
    await expect(t.send(ids)).rejects.toThrow();
    expect(seen).toEqual(['sending,kept', 'sent,kept', 'sent,sending', 'sent,failed']);
    expect(readFileSync(join(dir, 'forge-desk.json'), 'utf8')).not.toContain('glpat-');
  });
});

describe('publishing on GitHub', () => {
  it('sends the replies, then one review with the lines, the general text and the verdict, on the head seen', async () => {
    const g = github(), t = setup('gh', g.run);
    const ids = [await t.write(line(12), 'Added'), await t.write(line(4, { side: 'old' }), 'Removed'), await t.write(general, 'All in all'), await t.write({ kind: 'reply', threadId: 'PRRT_1' }, 'Because.')];
    await t.send(ids, 'changes');
    expect(g.writes).toHaveLength(2);
    expect(g.writes[0]!.json.variables).toEqual({ t: 'PRRT_1', b: 'Because.' });
    expect(g.writes[1]!.json.variables).toEqual({ p: 'PR_7', c: HEAD, e: 'REQUEST_CHANGES', b: 'All in all', l: [{ path: 'src/a.ts', line: 12, side: 'RIGHT', body: 'Added' }, { path: 'src/a.ts', line: 4, side: 'LEFT', body: 'Removed' }] });
    expect(g.all.every(c => c.args.join(' ') === 'api graphql --input -')).toBe(true);
    expect(t.states()).toEqual(['sent', 'sent', 'sent', 'sent']);
    expect(t.texts().map(x => x.forgeId)).toEqual(['c3', 'c4', 'R2', 'c1']);
  });
  it('a push while the replies go: neither the review nor the approval follows', async () => {
    for (const lost of [false, true]) {
      dir = mkdtempSync(join(tmpdir(), 'ledge-publish-'));
      const g = github(), t = setup('gh', g.run);
      const ids = [await t.write({ kind: 'reply', threadId: 'PRRT_1' }, 'One'), await t.write(general, 'Two')];
      g.on = (_c, i) => { if (i === 1) { g.head = NEXT; return lost ? { after: LOST } : undefined; } return undefined; };
      await expect(t.send(ids, 'approve')).rejects.toMatchObject({ code: 'stale' });
      expect([g.writes.length, g.reviews, t.states()]).toEqual([1, [], ['sent', 'kept']]);
    }
  });
  it('no answer to the review: found again whole, verdict included, nothing goes twice', async () => {
    const g = github(), t = setup('gh', g.run);
    const ids = [await t.write(line(1), 'one'), await t.write(general, 'First\n\npart'), await t.write(general, 'Second')];
    g.on = () => ({ after: LOST });
    await t.send(ids, 'changes');
    expect(t.states()).toEqual(['sent', 'sent', 'sent']);
    await t.send(ids, 'changes');
    expect(g.writes).toHaveLength(1);
  });
  it('an approval alone whose answer was lost is not given twice', async () => {
    const g = github(), t = setup('gh', g.run);
    g.on = () => ({ after: LOST });
    await t.send([], 'approve');
    await t.send([], 'approve');
    expect(g.writes).toHaveLength(1);
    expect(g.writes[0]!.json.variables).toMatchObject({ e: 'APPROVE', c: HEAD });
  });
  it('a review GitHub refuses fails whole, with its reason; its vague error is not taken for a refusal', async () => {
    const g = github(), t = setup('gh', g.run);
    const ids = [await t.write(line(1), 'one'), await t.write(line(99), 'two')];
    g.on = () => ({ answer: { code: 1, stdout: JSON.stringify({ data: { addPullRequestReview: null }, errors: [{ message: 'Line could not be resolved' }] }), stderr: 'gh: Line could not be resolved' } });
    await expect(t.send(ids)).rejects.toThrow('Line could not be resolved');
    expect(t.states()).toEqual(['failed', 'failed']);
    g.on = () => ({ answer: { code: 1, stdout: JSON.stringify({ errors: [{ message: 'Something went wrong while executing your query.' }] }), stderr: 'gh: Something went wrong' } });
    await expect(t.send(ids)).rejects.toThrow();
    expect(t.states()).toEqual(['unsure', 'unsure']);
  });
  it('one\'s own request only takes comments; changes need words; a review pending on GitHub stops all', async () => {
    const g = github(), t = setup('gh', g.run);
    const [l, r] = [await t.write(line(1), 'one'), await t.write({ kind: 'reply', threadId: 'PRRT_1' }, 'r')];
    await expect(t.send([l, r], 'changes')).rejects.toMatchObject({ code: 'invalid' });
    g.mine = true;
    await expect(t.send([l], 'approve')).rejects.toMatchObject({ code: 'not_offered' });
    g.pendingOnSite = true;
    await expect(t.send([l])).rejects.toMatchObject({ code: 'not_offered' });
    expect(g.writes).toEqual([]);
  });
});

describe('reviewers', () => {
  it('GitLab: those asked stay first, the new ones are added, the message is a comment left once', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    g.reviewers = ['nova'];
    await t.reviewer.ask(t.repo, 7, ['pim', 'nova'], 'Can you?', clock);
    expect(g.writes.map(w => w.json)).toEqual([{ reviewer_ids: [4, 3] }, { body: 'Can you?' }]);
    await t.reviewer.ask(t.repo, 7, ['pim'], 'Can you?', clock);
    expect(g.writes).toHaveLength(2);
    await expect(t.reviewer.ask(t.repo, 7, ['ghost'], undefined, clock)).rejects.toMatchObject({ code: 'invalid' });
  });
  it('GitLab that takes only one reviewer keeps the present one, and it is said', async () => {
    const g = gitlab(), t = setup('glab', g.run);
    g.reviewers = ['nova']; g.single = true;
    await expect(t.reviewer.ask(t.repo, 7, ['pim'], 'Can you?', clock)).rejects.toThrow(/pim/);
    expect(g.reviewers).toEqual(['nova']);
    expect(g.writes).toHaveLength(1);
  });
  it('GitHub: adds to those asked, then leaves the message once', async () => {
    const g = github(), t = setup('gh', g.run);
    await t.reviewer.ask(t.repo, 7, ['pim'], 'Can you?', clock);
    await t.reviewer.ask(t.repo, 7, ['pim'], 'Can you?', clock);
    expect(g.writes.map(w => w.json)).toEqual([{ reviewers: ['pim'] }, { body: 'Can you?' }, { reviewers: ['pim'] }]);
    expect(JSON.stringify(g.all.map(c => c.args))).not.toContain('Can you');
  });
  it('lists those who already reviewed there first, never the author', async () => {
    for (const [cli, run] of [['gh', github().run], ['glab', gitlab().run]] as const) {
      const t = setup(cli, run);
      expect((await t.reviewer.people(t.repo, 7)).map(p => [p.login, p.knows])).toEqual([['nova', true], ['pim', false]]);
      expect((await t.reviewer.people(t.repo, 7, 'PI')).map(p => p.login)).toEqual(['pim']);
    }
  });
});

describe('a follow-up request', () => {
  const at = (extra = {}): PrTextAt => ({ kind: 'request', branch: 'fix/next', target: 'main', title: 'Next', ...extra });
  /** A forge that knows one branch, and keeps the requests opened from it. */
  const place = (forge: 'gh' | 'glab') => {
    const base = forge === 'gh' ? github() : gitlab(), opened: Array<Record<string, any>> = [], w = { lost: false, branches: ['fix/next'], posts: 0 };
    const run: ForgeRun = async (file, args, opts = {}) => {
      const path = args.find(a => /^(repos|projects)\//.test(a)) ?? '', post = args.includes('POST');
      const url = (i: number) => (forge === 'gh' ? { html_url: `https://github.com/acme/shop/pull/${i + 8}` } : { web_url: `https://gitlab.example/acme/shop/-/merge_requests/${i + 8}` });
      if (post && /\/(pulls|merge_requests)$/.test(path)) { w.posts++; opened.push(JSON.parse(opts.input!)); return w.lost ? LOST : OK(url(opened.length - 1)); }
      if (/state=open/.test(path)) return OK(opened.map((_o, i) => url(i)));
      const b = /\/branches\/(.+)$/.exec(path);
      if (b) return w.branches.includes(decodeURIComponent(b[1]!)) ? OK({ name: b[1] }) : { code: forge === 'gh' ? 1 : 0, stdout: '{}', stderr: '404 Not Found (HTTP 404)' };
      return base.run(file, args, opts);
    };
    return { base, opened, w, t: setup(forge, run) };
  };
  for (const forge of ['gh', 'glab'] as const) {
    it(`${forge}: opened once kept and sent, with the owner's title and words; its address is kept`, async () => {
      const { opened, w, t } = place(forge);
      const id = await t.write(at({ title: 'My title' }), 'Mine\n/merge', { state: 'proposed' });
      await expect(t.send([id])).rejects.toMatchObject({ code: 'invalid' });
      expect(w.posts).toBe(0);
      await t.desk.setText(forge === 'gh' ? GH : GL, { id, at: at({ title: 'My title' }), body: 'Mine\n/merge', state: 'kept', headSha: HEAD });
      await t.send([id]); await t.send([id]);
      expect(opened).toEqual([forge === 'gh' ? { title: 'My title', head: 'fix/next', base: 'main', body: 'Mine\n/merge' } : { title: 'My title', source_branch: 'fix/next', target_branch: 'main', description: 'Mine\n\\/merge' }]);
      expect(t.texts()).toMatchObject([{ state: 'sent', forgeId: expect.stringMatching(/\/8$/) }]);
    });
    it(`${forge}: a missing branch fails and says so; one already open for it is shown, not doubled, also after a lost answer`, async () => {
      const { w, t } = place(forge);
      const id = await t.write(at(), 'x');
      w.branches = [];
      await expect(t.send([id])).rejects.toThrow('fix/next is not on the forge');
      expect([w.posts, t.states()]).toEqual([0, ['failed']]);
      w.branches = ['fix/next']; w.lost = true;
      await expect(t.send([id])).rejects.toThrow('timed out');
      expect(t.states()).toEqual(['unsure']);
      await t.send([id]);
      expect([w.posts, t.states()]).toEqual([1, ['sent']]);
    });
  }
  it('never from a name git or a command would read otherwise', async () => {
    const { w, t } = place('glab');
    for (const branch of ['--upload-pack=x', 'a..b', 'main', 'a b', 'x.lock']) await expect(t.send([await t.write(at({ branch }), 'x')])).rejects.toMatchObject({ code: 'invalid' });
    expect(w.posts).toBe(0);
  });
});
