// The commands of the issue watch (`issues.cmd`), on the harness of the pass: a fake `gh`, a fake `rig`, a real state file.
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { COORDINATOR_SEAT, type IssuesCmd, type IssuesResult } from '@ledge/protocol';
import { createIssueService } from '../src/daemon/issues/service.js';
import { newWatch, type KeptState, type KeptWatch } from '../src/daemon/issues/state.js';
import { askIdOf, HOUR, idOf, MIN, nodesFor, O, P, SEAT, T0, world, type Live } from './helpers/issues.js';

const AT = '2026-12-20T08:00:00.000Z', OTHER = 'second@dev';
type World = ReturnType<typeof world>;
const ask = (t: World, op: IssuesCmd['op'], more: Partial<IssuesCmd> = {}): Promise<IssuesResult> =>
  t.w.service.run({ type: 'issues.cmd', rid: 'r1', op, repo: O, ...more });
const onDisk = (t: World): KeptState => JSON.parse(readFileSync(t.w.file, 'utf8')) as KeptState;
/** No watch at all, as on a daemon where the feature was never used. */
const none = (): World => {
  const t = world();
  t.save({ v: 1, watches: {} });
  t.boot();
  return t;
};

describe('add', () => {
  it('watches a repository with the defaults, and saves it', async () => {
    const t = none();
    const r = await ask(t, 'add', { watch: { seat: SEAT } });
    expect(r).toMatchObject({ type: 'issues.result', rid: 'r1', views: [{ watch: newWatch({ origin: O, seat: SEAT }), held: [], issues: {} }] });
    expect([r.code, r.reason]).toEqual([undefined, undefined]);
    expect(onDisk(t).watches[O]!.watch).toEqual(newWatch({ origin: O, seat: SEAT }));
  });

  it.each(['on', 'paused'] as const)('starts after the issues it has just read, says how many it leaves, and gives the next one (%s)', async state => {
    const t = none();
    t.issue(6, 20, { closed: true }); t.issue(7); t.issue(8, 1); t.issue(9, 20, { pull: true });
    const r = await ask(t, 'add', { watch: { seat: SEAT, state } });
    expect(r.views).toMatchObject([{ baseline: 8, issues: {} }]);
    expect(r.reason).toBe(`2 issues déjà ouvertes ne seront pas données d’elles-mêmes. Pour en donner une : ledge issues give ${O} <numéro>`);
    expect(onDisk(t).watches[O]).toMatchObject({ baseline: 8, floor: 8 });
    // Opened before the first pass, which used to take it for one already there.
    t.issue(10);
    await ask(t, 'resume');
    await t.after(20);
    expect(t.given()).toEqual([10]);
  });

  it('gives the first issue of a repository that had none', async () => {
    const t = none();
    await ask(t, 'add', { watch: { seat: SEAT } });
    expect(onDisk(t).watches[O]).toMatchObject({ baseline: 0, floor: 0 });
    t.issue(1);
    await t.pass();
    expect(t.given()).toEqual([1]);
  });

  it('starts above the pull requests when the page it reads holds nothing else', async () => {
    const t = none();
    t.issue(3);
    for (let n = 100; n < 150; n++) t.issue(n, 20, { pull: true });
    expect((await ask(t, 'add', { watch: { seat: SEAT } })).views).toMatchObject([{ baseline: 149 }]);
    await t.pass(2);
    expect(t.given()).toEqual([]);
  });

  it('reads one page of a new repository, and says that there may be more', async () => {
    const t = none();
    for (let n = 1; n <= 60; n++) t.issue(n);
    expect((await ask(t, 'add', { watch: { seat: SEAT } })).reason).toMatch(/^Au moins 50 issues déjà ouvertes /);
    expect(t.lists()).toBe(1);
  });

  it('takes a remote URL, the settings, and a paused start that reads nothing', async () => {
    const t = none();
    await ask(t, 'add', { repo: 'https://github.com/o/r.git', watch: { seat: SEAT, authors: 'all', state: 'paused' } });
    expect(t.kept().watch).toMatchObject({ origin: O, authors: 'all', state: 'paused' });
    t.w.gh.length = 0;
    await t.pass();
    expect(t.w.gh).toEqual([]);
  });

  it('keeps the case the owner typed, which the row ids are made from', async () => {
    const t = none();
    t.w.issues['github.com/Kl-Ledge/Ledge'] = [];
    await ask(t, 'add', { repo: 'github.com/Kl-Ledge/Ledge', watch: { seat: SEAT } });
    expect(Object.keys(onDisk(t).watches)).toEqual(['github.com/Kl-Ledge/Ledge']);
  });

  it.each([O, 'github.com/O/R', 'git@github.com:o/r.git'])('refuses a repository already watched, written %s', async repo => {
    const t = world();
    expect(await ask(t, 'add', { repo, watch: { seat: SEAT } })).toMatchObject({ rid: 'r1', code: 'exists', reason: expect.stringContaining(O) });
    expect(Object.keys(t.w.state.watches)).toEqual([O]);
  });

  it.each([
    ['no repository', { repo: undefined, watch: { seat: SEAT } }],
    ['another forge', { repo: 'gitlab.com/o/r', watch: { seat: SEAT } }],
    ['no seat', { watch: {} }],
    ['a seat that would change the wake command', { watch: { seat: 'lead@dev; rm -rf ~' } }],
    ['a seat that reads as an option', { watch: { seat: 'lead@--all' } }],
    ['two repositories', { watch: { seat: SEAT, origin: P } }]
  ])('refuses %s before any call', async (_, more) => {
    const t = none();
    expect(await ask(t, 'add', more)).toMatchObject({ rid: 'r1', code: 'invalid', reason: expect.any(String) });
    expect([t.w.gh, t.w.state.watches]).toEqual([[], {}]);
  });

  it('refuses a seat absent from a readable rig', async () => {
    const t = none();
    t.w.seat = 'absent';
    expect(await ask(t, 'add', { watch: { seat: SEAT } })).toMatchObject({ code: 'unknown', reason: expect.stringContaining('siège introuvable') });
    expect(t.w.state.watches).toEqual({});
  });

  it('adds with an unreadable rig, and says the seat was not checked', async () => {
    const t = none();
    t.w.seat = 'unreadable';
    const r = await ask(t, 'add', { watch: { seat: SEAT } });
    expect(r).toMatchObject({ views: [{ watch: { seat: SEAT } }], reason: expect.stringContaining('n’a pas été vérifié') });
    expect(r.code).toBeUndefined();
  });

  it('refuses a repository gh cannot read, or a host it is not signed in to', async () => {
    const t = none();
    t.w.ghFails[O] = { code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' };
    expect(await ask(t, 'add', { watch: { seat: SEAT } })).toMatchObject({ code: 'unreadable', reason: expect.stringContaining('404') });
    t.w.signedIn.clear();
    t.w.gh.length = 0;
    expect(await ask(t, 'add', { watch: { seat: SEAT } })).toMatchObject({ code: 'unreadable', reason: expect.stringContaining('gh auth login') });
    expect([t.w.gh, t.w.state.watches]).toEqual([[], {}]);
  });
});

describe('rm', () => {
  it('forgets nothing given: adding again takes the record back with the new settings, and leaves out what came meanwhile', async () => {
    const t = world();
    t.issue(11);
    await t.pass();
    const { baseline } = t.kept();
    expect(await ask(t, 'rm')).toEqual({ type: 'issues.result', rid: 'r1', views: [] });
    expect(t.w.service.views()).toEqual([]);
    expect(onDisk(t).watches[O]).toMatchObject({ removed: true, baseline, issues: { 11: { status: 'given' } } });
    await t.restart();
    t.issue(12);
    await t.pass();
    expect(t.given()).toEqual([11]);
    t.w.others.push(OTHER);
    const r = await ask(t, 'add', { repo: 'github.com/O/r', watch: { seat: OTHER, authors: 'all' } });
    expect(r.views).toMatchObject([{ watch: { origin: O, seat: OTHER, authors: 'all', state: 'on' }, baseline: 12, issues: { 11: { qitem: idOf(11) } } }]);
    expect(r.reason).toBe(`1 issue déjà ouverte ne sera pas donnée d’elle-même. Pour la donner : ledge issues give ${O} 12`);
    expect(t.kept()).toMatchObject({ floor: 12 });
    expect(t.kept().removed).toBeUndefined();
    await t.pass();
    expect(t.given()).toEqual([11]);
    expect((await ask(t, 'give', { number: 12, confirm: true })).code).toBeUndefined();
    expect(t.w.gives.map(g => [g.n, g.seat])).toEqual([[11, SEAT], [12, OTHER]]);
  });

  it('goes on with what it had recorded: a giving cut short, an ask, a picked feature, an issue closed then opened again', async () => {
    const t = world();
    const closed = t.issue(11, 20, { closed: true });
    for (const n of [12, 13]) t.issue(n, 20, { labels: ['feature'] });
    t.issue(14);
    t.w.onGive = () => ({ ok: false, reason: 'délai' });
    await t.pass();
    const before = structuredClone(t.kept().issues);
    expect(Object.values(before).map(e => e.status)).toEqual(['closed', 'proposed', 'proposed', 'giving']);
    await ask(t, 'rm');
    for (let n = 15; n <= 90; n++) t.issue(n);
    const r = await ask(t, 'add', { watch: { seat: SEAT } });
    expect(r.reason).toMatch(/^76 issues déjà ouvertes /);
    expect(t.kept()).toMatchObject({ baseline: 90, issues: before });
    t.w.onGive = undefined;
    t.w.gives.length = 0;
    t.w.rows.set(askIdOf(12), { state: 'done', answer: 'do' });
    closed.closed = false;
    // Only what the list still shows can be seen opened again.
    t.w.issues[O] = t.w.issues[O]!.filter(i => i.number < 15 || i.number > 60);
    await t.after(6);
    expect(t.given().sort()).toEqual([11, 12, 14]);
    expect(t.kept().floor).toBe(90);
  });

  it('says how many at least when the list is too long to be read whole, and stops there', async () => {
    const t = world({}, { removed: true });
    for (let n = 11; n < 300; n++) t.issue(n);
    expect((await ask(t, 'add', { watch: { seat: SEAT } })).reason).toMatch(/^Au moins 250 issues /);
    await t.pass(3);
    expect([t.given(), t.w.news]).toEqual([[], []]);
  });

  it('drops the problems and the wake request with the watch', async () => {
    const t = world();
    t.issue(11);
    t.w.seat = 'stopped';
    await t.after(34);
    expect([t.w.wakes.length, t.w.news.length]).toEqual([1, 1]);
    await ask(t, 'rm');
    await ask(t, 'add', { watch: { seat: SEAT } });
    t.issue(12);
    await t.after(2);
    expect(t.w.wakes).toHaveLength(2);
    t.w.seat = 'running';
    await t.after(2);
    expect(t.given()).toEqual([12]);
    expect(t.w.news).toHaveLength(1);
  });
});

describe('edit, pause, resume', () => {
  it('changes the settings given and keeps the others', async () => {
    const t = world({ authors: 'all', graceMinutes: 5 });
    const r = await ask(t, 'edit', { repo: 'github.com/O/R', watch: { perPass: 1, wake: 'no' } });
    expect(r.views).toMatchObject([{ watch: { origin: O, seat: SEAT, authors: 'all', graceMinutes: 5, perPass: 1, wake: 'no' } }]);
    expect(onDisk(t).watches[O]!.watch).toEqual(t.kept().watch);
  });

  it('refuses another repository, and nothing to change', async () => {
    const t = world();
    const before = structuredClone(t.kept());
    expect(await ask(t, 'edit', { watch: { origin: P, perPass: 1 } })).toMatchObject({ code: 'invalid', reason: expect.stringContaining('dépôt') });
    expect(await ask(t, 'edit', { watch: {} })).toMatchObject({ code: 'invalid' });
    expect(t.kept()).toEqual(before);
  });

  it('checks another seat as add does', async () => {
    const t = world();
    expect(await ask(t, 'edit', { watch: { seat: 'nobody@dev' } })).toMatchObject({ code: 'unknown' });
    expect(await ask(t, 'edit', { watch: { seat: 'x@dev&&ls' } })).toMatchObject({ code: 'invalid' });
    expect(t.kept().watch.seat).toBe(SEAT);
    t.w.seat = 'unreadable';
    expect(await ask(t, 'edit', { watch: { seat: OTHER } })).toMatchObject({ reason: expect.stringContaining('n’a pas été vérifié'), views: [{ watch: { seat: OTHER } }] });
  });

  it('forgets the wake and the problems of the seat it leaves, without news of their end', async () => {
    const t = world();
    t.issue(11);
    t.w.seat = 'stopped';
    await t.after(34);
    expect(Object.keys(t.kept().told)).toEqual(['seat']);
    expect(t.kept().wake).toBeDefined();
    t.kept().told['stale:9'] = { at: AT, text: 'x' };
    t.w.others.push(OTHER);
    await ask(t, 'edit', { watch: { seat: OTHER } });
    expect(Object.keys(t.kept().told)).toEqual(['stale:9']);
    expect(t.kept().wake).toBeUndefined();
    await t.after(4);
    expect(t.w.gives).toMatchObject([{ n: 11, seat: OTHER }]);
    expect(t.w.news).toHaveLength(1);
  });

  it('asks the coordinator again after a pause, the rig being still stopped', async () => {
    const t = world();
    t.issue(11);
    t.w.seat = 'stopped';
    await t.pass();
    await ask(t, 'resume');
    await t.after(2);
    expect(t.w.wakes).toHaveLength(1);
    await ask(t, 'pause');
    await ask(t, 'resume');
    await t.after(4);
    expect(t.w.wakes).toHaveLength(2);
    expect(t.w.wakes[1]!.id).not.toBe(t.w.wakes[0]!.id);
  });

  it.each(['pause', 'rm'] as const)('stops a running pass before its next give: %s', async op => {
    const t = world();
    t.issue(11); t.issue(12);
    let answer: Promise<IssuesResult> | undefined;
    t.w.onGive = () => { answer ??= ask(t, op); };
    await t.pass();
    const r = await answer!;
    expect(r.code).toBeUndefined();
    expect(r.views).toHaveLength(op === 'rm' ? 0 : 1);
    expect(t.given()).toEqual([11]);
    expect(onDisk(t).watches[O]).toMatchObject({ issues: { 11: { status: 'given' } }, ...(op === 'rm' ? { removed: true } : { watch: { state: 'paused' } }) });
  });

  it('keeps the wake when the seat is the same', async () => {
    const t = world();
    t.issue(11);
    t.w.seat = 'stopped';
    await t.pass();
    await ask(t, 'edit', { watch: { seat: SEAT, perPass: 2 } });
    await t.after(4);
    expect(t.w.wakes).toHaveLength(1);
  });

  it('pauses, and handles on resume what arrived meanwhile', async () => {
    const t = world();
    expect((await ask(t, 'pause')).views).toMatchObject([{ watch: { state: 'paused' } }]);
    t.issue(11);
    await t.pass(3);
    expect(t.given()).toEqual([]);
    expect(onDisk(t).watches[O]!.watch.state).toBe('paused');
    expect((await ask(t, 'resume')).views).toMatchObject([{ watch: { state: 'on' } }]);
    await t.pass();
    expect(t.given()).toEqual([11]);
  });

  it('reads GitHub at once after a resume, whatever failed before the pause', async () => {
    const t = world();
    t.w.ghFails[O] = { code: 1, stdout: '', stderr: 'boom' };
    await t.after(20);
    await ask(t, 'pause');
    t.w.ghFails[O] = undefined;
    t.issue(11);
    await ask(t, 'resume');
    await t.pass();
    expect(t.given()).toEqual([11]);
  });

  it.each(['edit', 'pause', 'resume', 'rm', 'give', 'preview', 'import', 'list'] as const)('says that a repository is not watched: %s', async op => {
    const t = world({}, { removed: true });
    for (const repo of [O, P]) {
      expect(await ask(t, op, { repo, number: 11, watch: { perPass: 1 }, confirm: true })).toMatchObject({ rid: 'r1', code: 'unknown', reason: expect.stringContaining(repo) });
    }
  });
});

describe('list', () => {
  it('shows every watch, or one, with its instruction files even when it was never passed', async () => {
    const t = world({ state: 'paused' });
    t.save({ v: 1, watches: { ...t.w.state.watches, [P]: { watch: newWatch({ origin: P, seat: SEAT }), issues: {}, told: {} } } });
    t.boot();
    const all = await ask(t, 'list', { repo: undefined });
    expect(all.views!.map(v => v.watch.origin)).toEqual([O, P]);
    expect(all.views!.map(v => v.instructions.length)).toEqual([3, 3]);
    expect((await ask(t, 'list', { repo: 'github.com/O/OTHER' })).views!.map(v => v.watch.origin)).toEqual([P]);
  });

  it('answers during a pass', async () => {
    const t = world();
    let listed: IssuesResult | undefined, release!: () => void, reached!: () => void;
    const gate = new Promise<void>(r => { release = r; }), inside = new Promise<void>(r => { reached = r; });
    t.boot({ signedIn: async () => { reached(); await gate; return t.w.signedIn; } });
    const pass = t.w.service.pass();
    await inside;
    listed = await ask(t, 'list');
    expect(listed.views).toHaveLength(1);
    release();
    await pass;
  });
});

describe('give', () => {
  it('shows the issue and the existing work without confirm, and gives nothing', async () => {
    const t = world();
    t.issue(5, 1);
    t.w.prs = [{ number: 40, title: 'Fixes #5', state: 'OPEN', headRefName: 'x', url: 'https://github.com/o/r/pull/40', body: '', author: { login: 'autre' } }];
    const before = readFileSync(t.w.file, 'utf8');
    const r = await ask(t, 'give', { number: 5 });
    expect(r.related).toContain('PR #40');
    expect(r.brief).toMatchObject({ title: 'Issue GitHub #5 : Bug 5', text: expect.stringContaining('choisie par le propriétaire') });
    expect([r.code, t.w.gives, t.w.rows.size, t.kept().issues]).toEqual([undefined, [], 0, {}]);
    expect(readFileSync(t.w.file, 'utf8')).toBe(before);
    t.w.prs = [];
    expect((await ask(t, 'give', { number: 5 })).related).not.toContain('PR #');
  });

  it('gives an older issue once, before its grace, on a paused watch', async () => {
    const t = world({ state: 'paused' });
    t.issue(5, 1);
    const r = await ask(t, 'give', { number: 5, confirm: true });
    expect(r.code).toBeUndefined();
    expect(r.views).toMatchObject([{ issues: { 5: { status: 'given', qitem: idOf(5) } } }]);
    expect(t.w.gives).toMatchObject([{ n: 5, seat: SEAT }]);
    expect(t.w.gives[0]!.text).toContain('choisie par le propriétaire');
    expect(await ask(t, 'give', { number: 5, confirm: true })).toMatchObject({ code: 'exists', reason: expect.stringContaining(idOf(5)) });
    expect(await ask(t, 'give', { number: 5 })).toMatchObject({ code: 'exists' });
    await ask(t, 'resume');
    await t.pass(3);
    expect(t.given()).toEqual([5]);
  });

  it('gives a skipped issue, whose news is then no longer sent', async () => {
    const t = world();
    t.issue(11, 20, { association: 'NONE' });
    t.w.newsOk = false;
    await t.pass();
    expect(t.kept().issues['11']).toMatchObject({ status: 'skipped', untold: true });
    await ask(t, 'give', { number: 11, confirm: true });
    t.w.news.length = 0;
    t.w.newsOk = true;
    await t.pass(2);
    expect([t.given(), t.w.news]).toEqual([[11], []]);
  });

  it('gives a proposed feature with feature.md, whatever its ask answers later', async () => {
    const t = world();
    t.issue(11, 20, { labels: ['enhancement'] });
    await t.pass();
    await ask(t, 'give', { number: 11, confirm: true });
    expect(t.w.gives[0]!.text).toContain('découpe le travail en étapes');
    t.w.rows.set(askIdOf(11), { state: 'done', answer: 'do' });
    await t.after(4);
    expect(t.given()).toEqual([11]);
  });

  it('says that a question still open can be ignored, and says nothing once it is answered', async () => {
    const t = world();
    for (const n of [11, 12]) t.issue(n, 20, { labels: ['enhancement'] });
    await t.pass();
    t.w.rows.set(askIdOf(12), { state: 'done', answer: 'later' });
    await t.after(2);
    const open = await ask(t, 'give', { number: 11, confirm: true });
    expect(open).toMatchObject({ views: [{}], reason: expect.stringContaining('tu peux l’ignorer') });
    expect(open.code).toBeUndefined();
    expect((await ask(t, 'give', { number: 12, confirm: true })).reason).toBeUndefined();
  });

  it('does not put to the owner a feature they gave before its ask was taken', async () => {
    const t = world();
    t.issue(11, 20, { labels: ['enhancement'] });
    t.w.askOk = false;
    await t.pass();
    expect(t.kept().issues['11']).toMatchObject({ asking: true });
    await ask(t, 'give', { number: 11, confirm: true });
    t.w.asks.length = 0;
    await t.pass(2);
    expect([t.given(), t.w.asks]).toEqual([[11], []]);
  });

  it('knows a feature by its label when the watch never handled it', async () => {
    const t = world();
    t.issue(5, 20, { labels: ['Feature request'] });
    await ask(t, 'give', { number: 5, confirm: true });
    expect(t.w.gives[0]!.text).toContain('découpe le travail en étapes');
    expect(t.kept().issues['5']).toMatchObject({ status: 'given', feature: true });
  });

  it('asks for a review when the author has an open pull request', async () => {
    const t = world();
    t.issue(5);
    t.w.prs = [{ number: 40, title: 'Fixes #5', state: 'OPEN', headRefName: 'x', url: 'https://github.com/o/r/pull/40', body: '', author: { login: 'kruril' } }];
    await ask(t, 'give', { number: 5, confirm: true });
    expect(t.w.gives[0]!.text).toContain('Relis la PR #40');
    expect(t.kept().issues['5']).toMatchObject({ review: [40] });
  });

  it('refuses an issue closed on GitHub, a pull request, an unknown number, and no number', async () => {
    const t = world();
    t.issue(5, 20, { closed: true, title: 'Titre d’un inconnu' });
    t.issue(6, 20, { pull: true });
    const closed = await ask(t, 'give', { number: 5, confirm: true });
    expect(closed).toMatchObject({ code: 'invalid', reason: expect.stringContaining('fermée') });
    expect(closed.reason).not.toContain('inconnu');
    expect(await ask(t, 'give', { number: 6, confirm: true })).toMatchObject({ code: 'unreadable', reason: expect.stringContaining('pull request') });
    expect(await ask(t, 'give', { number: 7, confirm: true })).toMatchObject({ code: 'unreadable', reason: expect.stringContaining('404') });
    expect(await ask(t, 'give', { confirm: true })).toMatchObject({ code: 'invalid' });
    expect([t.w.gives, t.kept().issues]).toEqual([[], {}]);
  });

  it.each<[Live, string]>([
    ['stopped', 'rig up dev --existing --yes'], ['starting', 'démarrer'], ['absent', 'introuvable'], ['unreadable', 'OpenRig'],
    ['detached', 'rig up dev --existing --yes'], ['unknown', 'OpenRig']
  ])('refuses, with the reason, a seat that is %s, and wakes nobody', async (live, reason) => {
    const t = world();
    t.issue(5);
    t.w.seat = live;
    expect(await ask(t, 'give', { number: 5, confirm: true })).toMatchObject({ code: 'failed', reason: expect.stringContaining(reason) });
    expect([t.w.gives, t.w.wakes, t.w.news, t.kept().issues]).toEqual([[], [], [], {}]);
  });

  it.each<[Live, string]>([['auth', 'plus connecté'], ['billing', 'facturation']])('gives to a seat stopped on its %s, and says so', async (live, words) => {
    const t = world();
    t.issue(5);
    t.w.seat = live;
    // What stopped the seat may be what signed Claude out.
    t.w.runtime = 'claude-code';
    t.w.auth = { loggedIn: false };
    const r = await ask(t, 'give', { number: 5, confirm: true });
    expect(r.code).toBeUndefined();
    expect(r).toMatchObject({ views: [{ issues: { 5: { status: 'given' } } }], reason: expect.stringContaining(words) });
    expect(r.reason).toContain('La ligne attend dans sa file');
    expect(t.given()).toEqual([5]);
  });

  it('says of a give that failed on such a seat that no pass tries it again', async () => {
    const t = world();
    t.issue(5);
    t.w.seat = 'auth';
    t.w.onGive = () => ({ ok: false, reason: 'délai' });
    const r = await ask(t, 'give', { number: 5, confirm: true });
    expect(r).toMatchObject({ code: 'failed', reason: expect.stringContaining('Relance la même commande') });
    await t.pass(2);
    expect(t.given()).toEqual([5]);
  });

  it('names the command that works for a seat stopped alone in its rig', async () => {
    const t = world();
    t.issue(5);
    t.w.seat = 'stopped';
    t.w.others = [OTHER];
    const { reason } = await ask(t, 'give', { number: 5, confirm: true });
    expect(reason).toContain(`rig launch dev ${SEAT}`);
    expect(reason).not.toContain('rig up');
  });

  it('refuses while Claude is signed out, from its answer or from what was last known', async () => {
    const t = world();
    t.issue(5);
    t.w.runtime = 'claude-code';
    t.w.auth = { loggedIn: false };
    expect(await ask(t, 'give', { number: 5, confirm: true })).toMatchObject({ code: 'failed', reason: expect.stringContaining('Claude') });
    await t.pass();
    t.w.auth = undefined;
    expect(await ask(t, 'give', { number: 5, confirm: true })).toMatchObject({ code: 'failed' });
    t.w.auth = { loggedIn: true, loginExpiresAt: new Date(T0 + HOUR).toISOString() };
    expect((await ask(t, 'give', { number: 5, confirm: true })).code).toBeUndefined();
    expect(t.given()).toEqual([5]);
  });

  it('has the brief on disk before the call, and sends the same bytes after a failure', async () => {
    const t = world();
    const i = t.issue(5);
    let saved: unknown;
    t.w.onGive = () => { saved = onDisk(t).watches[O]!.issues['5']; return { ok: false, reason: 'OpenRig n’est pas joignable' }; };
    expect(await ask(t, 'give', { number: 5, confirm: true })).toMatchObject({ code: 'failed', reason: expect.stringContaining('joignable') });
    expect(saved).toMatchObject({ status: 'giving', qitem: idOf(5), brief: { title: 'Issue GitHub #5 : Bug 5' } });
    i.title = 'Changé';
    i.body = 'Changé aussi';
    t.w.onGive = undefined;
    expect((await ask(t, 'preview', { number: 5 })).brief).toEqual({ title: t.w.gives[0]!.title, text: t.w.gives[0]!.text });
    await ask(t, 'give', { number: 5, confirm: true });
    expect(t.w.gives).toHaveLength(2);
    expect(t.w.gives[1]).toEqual(t.w.gives[0]);
  });

  it('sends nothing while its state is not on disk, and says so', async () => {
    const t = world();
    t.issue(5);
    t.w.flushFails = true;
    expect(await ask(t, 'give', { number: 5, confirm: true })).toMatchObject({ code: 'failed', reason: expect.stringContaining('ENOSPC') });
    expect(t.w.gives).toEqual([]);
  });

  it('waits for the running pass, so an issue is given once', async () => {
    const t = world();
    t.issue(11);
    const pass = t.w.service.pass();
    const r = await ask(t, 'give', { number: 11, confirm: true });
    await pass;
    expect(r).toMatchObject({ code: 'exists' });
    expect(t.given()).toEqual([11]);
  });
});

describe('preview', () => {
  it.each([['on', 11], ['paused', 5]] as const)('shows the brief of any issue, creates no row and saves nothing (%s, #%i)', async (state, n) => {
    const t = world({ state });
    t.issue(n, 1, { closed: true });
    const before = readFileSync(t.w.file, 'utf8');
    const r = await ask(t, 'preview', { number: n });
    expect(r.brief).toMatchObject({ title: `Issue GitHub #${n} : Bug ${n}`, text: expect.stringContaining('transmise automatiquement') });
    expect(r.related).toContain('Travail existant');
    expect([t.w.gives, t.w.asks, t.w.news, t.w.wakes, t.w.rowReads, t.kept().issues]).toEqual([[], [], [], [], [], {}]);
    expect(readFileSync(t.w.file, 'utf8')).toBe(before);
  });

  it('is what the pass then sends', async () => {
    const t = world();
    t.issue(11);
    const { brief } = await ask(t, 'preview', { number: 11 });
    await t.pass();
    expect(t.w.gives).toMatchObject([brief!]);
  });
});

describe('who may ask, and what cannot be answered', () => {
  it.each<[IssuesCmd['op'], Partial<IssuesCmd>]>([
    ['add', { repo: P, watch: { seat: SEAT } }], ['edit', { watch: { authors: 'all' } }], ['pause', {}], ['resume', {}], ['rm', {}],
    ['give', { number: 5, confirm: true }], ['import', { imported: {} }], ['import', { imported: {}, dryRun: true }]
  ])('refuses %s from a session or a seat', async (op, more) => {
    const t = world();
    t.issue(5);
    const before = structuredClone(t.w.state);
    expect(await ask(t, op, { ...more, by: 'nova' })).toMatchObject({ rid: 'r1', code: 'forbidden', reason: expect.any(String) });
    expect([t.w.state, t.w.gives, t.w.gh]).toEqual([before, [], []]);
  });

  it('answers list, preview and a give without confirm to a session', async () => {
    const t = world();
    t.issue(5);
    for (const op of ['list', 'preview', 'give'] as const) expect((await ask(t, op, { number: 5, by: 'nova' })).code).toBeUndefined();
    expect(t.w.gives).toEqual([]);
  });

  it.each(['list', 'add', 'give', 'preview', 'rm'] as const)('says that the state file is unreadable, and writes nothing: %s', async op => {
    const t = world();
    writeFileSync(t.w.file, '{"v":1,');
    t.boot();
    expect(await ask(t, op, { number: 5, confirm: true, watch: { seat: SEAT } })).toMatchObject({ rid: 'r1', code: 'failed', reason: expect.stringContaining('JSON invalide') });
    expect([readFileSync(t.w.file, 'utf8'), t.w.gh]).toEqual(['{"v":1,', []]);
  });

  it('says that a change is not on disk yet, and saves it once it can', async () => {
    const t = world();
    t.w.flushFails = true;
    expect(await ask(t, 'pause')).toMatchObject({ code: 'failed', reason: expect.stringContaining('ENOSPC'), views: [{ watch: { state: 'paused' } }] });
    t.w.flushFails = false;
    await t.pass();
    expect(onDisk(t).watches[O]!.watch.state).toBe('paused');
  });

  it('answers rather than throws, without a token in the reason', async () => {
    const t = world();
    t.boot({ checkoutOf: () => { throw new Error('cassé token=abc123'); } });
    t.issue(5);
    const r = await ask(t, 'preview', { number: 5 });
    expect(r).toMatchObject({ rid: 'r1', code: 'failed', reason: expect.stringContaining('cassé') });
    expect(r.reason).not.toContain('abc123');
    await t.w.service.stop();
    expect(await ask(t, 'pause')).toMatchObject({ rid: 'r1', code: 'failed' });
  });

  it('keeps a pause asked before the stop, which held the running pass at once', async () => {
    const t = world();
    let paused: Promise<IssuesResult> | undefined;
    t.w.onNodes = () => { paused ??= ask(t, 'pause'); };
    void t.w.service.pass();
    while (!paused) await new Promise(setImmediate);
    await t.w.service.stop();
    expect(await paused).toMatchObject({ views: [{ watch: { state: 'paused' } }] });
    expect(onDisk(t).watches[O]!.watch.state).toBe('paused');
  });

  it('goes on after a command that failed', async () => {
    const t = world();
    t.issue(5); t.issue(11);
    t.w.onGive = () => { throw new Error('cassé'); };
    expect(await ask(t, 'give', { number: 5, confirm: true })).toMatchObject({ code: 'failed' });
    t.w.onGive = undefined;
    await t.pass();
    expect(t.given()).toEqual([5, 5, 11]);
  });
});
