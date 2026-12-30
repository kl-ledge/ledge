// Taking over the state of `issue-bot.mjs`, the bot the issue watch replaces.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { IssuesCmd, IssuesResult } from '@ledge/protocol';
import { importBot } from '../src/daemon/issues/importBot.js';
import type { KeptState } from '../src/daemon/issues/state.js';
import { idOf, O, P, world } from './helpers/issues.js';

const AT = '2026-12-20T08:00:00.000Z';
/** The file as the bot's `give`, `updateState` and `handOver` write it. */
const bot = (more: object = {}) => ({
  repo: 'o/r', baseline: 57,
  sent: {
    // Below the baseline, as in the bot's real file: older issues the owner had it give.
    42: { at: AT, to: 'lead@dev', answer: 'Confiée : qitem-ledge-task-0a1b2c', closed: true, feature: true },
    43: { at: AT, to: 'lead@dev', answer: 'Confiée : qitem-ledge-task-0d4e5f', closed: true },
    60: { at: AT, to: 'lead@dev', answer: 'Confiée à lead@dev : ligne qitem-ledge-task-4dae726c72fa082fcb565710 (OpenRig)', closed: true },
    61: { at: AT, to: 'lead@dev', answer: 'Confiée : qitem-20261220080000-ab12cd.', review: [62] },
    63: { at: AT, to: 'lead@dev', answer: 'déjà transmise (clé --id déjà servie)', feature: true }
  },
  skipped: { 64: { at: AT, author: 'mal\u202Eicieux', association: 'NONE' } },
  features: { 44: { at: AT }, 65: { at: AT } },
  alerts: { tmp: { at: AT, cleared: 'x' } }, ...more
});

describe('importBot', () => {
  it('reads what the bot gave, skipped and announced', () => {
    expect(importBot(bot())).toEqual({
      ok: true, repo: 'o/r', baseline: 57,
      issues: {
        42: { status: 'given', at: AT, qitem: 'qitem-ledge-task-0a1b2c', feature: true, settled: true },
        43: { status: 'given', at: AT, qitem: 'qitem-ledge-task-0d4e5f', settled: true },
        44: { status: 'proposed', at: AT, feature: true },
        60: { status: 'given', at: AT, qitem: 'qitem-ledge-task-4dae726c72fa082fcb565710', settled: true },
        61: { status: 'given', at: AT, qitem: 'qitem-20261220080000-ab12cd', review: [62] },
        63: { status: 'given', at: AT, feature: true },
        64: { status: 'skipped', at: AT, author: 'mal[U+202E]icieux', association: 'NONE' },
        65: { status: 'proposed', at: AT, feature: true }
      }
    });
  });

  it('reads the file’s text too, and a state without the parts an older bot did not write', () => {
    expect(importBot(JSON.stringify(bot()))).toEqual(importBot(bot()));
    expect(importBot({ repo: 'o/r', baseline: 3, sent: {} })).toEqual({ ok: true, repo: 'o/r', baseline: 3, issues: {} });
  });

  it('takes an issue both announced and given as given', () => {
    const r = importBot(bot({ features: { 61: { at: AT } }, skipped: { 61: { at: AT } } }));
    expect(r.ok && r.issues['61']).toMatchObject({ status: 'given' });
  });

  it.each<[string, unknown, string]>([
    ['nothing', undefined, 'la racine'], ['a text that is no JSON', '{', 'JSON'], ['a list', [], 'la racine'], ['no repository', bot({ repo: undefined }), 'repo'],
    ['no baseline', bot({ baseline: null }), 'baseline'], ['a key that is no number', bot({ sent: { abc: { at: AT } } }), 'sent'],
    ['a date that is none', bot({ sent: { 60: { at: 'hier' } } }), 'sent.60.at']
  ])('refuses %s, and says where without quoting it', (_, raw, where) => {
    const r = importBot(raw);
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining(where) });
    expect(!r.ok && r.reason).not.toContain('hier');
  });
});

type World = ReturnType<typeof world>;
const take = (t: World, imported: unknown = bot(), more: Partial<IssuesCmd> = {}): Promise<IssuesResult> =>
  t.w.service.run({ type: 'issues.cmd', rid: 'r1', op: 'import', repo: O, imported, ...more });
const paused = (kept: Parameters<typeof world>[1] = { baseline: undefined }): World => world({ state: 'paused', authors: 'all' }, kept);
/** The row of the bot's issue still open, which OpenRig keeps. */
const openRow = (t: World): unknown => t.w.rows.set('qitem-20261220080000-ab12cd', { state: 'in-progress', pickup: 'claimed' });
const text = (t: World): string => readFileSync(t.w.file, 'utf8');

describe('import', () => {
  it('gives nothing the bot had handled, asks for none of its features, and gives what is new', async () => {
    const t = paused();
    for (const n of [50, 57, 60, 61, 63]) t.issue(n);
    t.issue(64, 20, { association: 'NONE' });
    t.issue(65, 20, { labels: ['enhancement'] });
    t.issue(66);
    openRow(t);
    const r = await take(t);
    expect(r.code).toBeUndefined();
    expect(r.views).toMatchObject([{ baseline: 57, issues: { 60: { status: 'given', settled: true }, 65: { status: 'proposed' } } }]);
    expect(t.kept()).toMatchObject({ baseline: 57, floor: 57 });
    expect((JSON.parse(text(t)) as KeptState).watches[O]).toEqual(t.kept());
    await t.w.service.run({ type: 'issues.cmd', rid: 'r2', op: 'resume', repo: O });
    await t.pass(3);
    expect([t.given(), t.w.asks, t.w.news]).toEqual([[66], [], []]);
    expect(t.w.gives).toHaveLength(1);
    // The rows of the issues still open are followed; one without a row, or closed, is not.
    expect(t.w.rowReads).toContain('qitem-20261220080000-ab12cd');
    expect(t.w.rowReads).not.toContain('qitem-ledge-task-4dae726c72fa082fcb565710');
  });

  it('gives what the bot never saw when the watch is added paused, takes its state, then resumes', async () => {
    const t = paused();
    t.save({ v: 1, watches: {} });
    t.boot();
    for (const n of [50, 57, 60, 61, 63]) t.issue(n);
    t.issue(65, 20, { labels: ['enhancement'] });
    // Opened after the bot's last pass and before the watch was added.
    t.issue(66);
    openRow(t);
    const run = (op: IssuesCmd['op'], more: Partial<IssuesCmd> = {}) => t.w.service.run({ type: 'issues.cmd', rid: 'r2', op, repo: O, ...more });
    expect((await run('add', { watch: { seat: 'lead@dev', authors: 'all', state: 'paused' } })).views).toMatchObject([{ baseline: 66 }]);
    expect((await take(t, bot(), { dryRun: true })).views).toMatchObject([{ baseline: 57 }]);
    expect(t.kept()).toMatchObject({ baseline: 66, floor: 66 });
    await take(t);
    expect(t.kept()).toMatchObject({ baseline: 57, floor: 57 });
    await run('resume');
    await t.pass(3);
    expect([t.given(), t.w.asks, t.w.news]).toEqual([[66], [], []]);
  });

  it('starts a feature of the bot by hand, though it has no label', async () => {
    const t = paused();
    t.issue(65);
    await take(t);
    await t.w.service.run({ type: 'issues.cmd', rid: 'r2', op: 'give', repo: O, number: 65, confirm: true });
    expect(t.w.gives[0]!.text).toContain('découpe le travail en étapes');
  });

  it('changes nothing the second time, even after passes', async () => {
    const t = paused();
    await take(t);
    const once = text(t);
    await take(t);
    expect(text(t)).toBe(once);
    t.issue(66);
    t.kept().watch.state = 'on';
    await t.pass(2);
    expect(t.kept().floor).toBe(66);
    t.kept().watch.state = 'paused';
    const later = structuredClone(t.kept());
    await take(t);
    expect(t.kept()).toEqual(later);
  });

  it('never overwrites an issue Ledge knows', async () => {
    const mine = { status: 'given', at: '2026-12-29T08:00:00.000Z', qitem: idOf(65) } as const;
    const t = paused({ baseline: 57, issues: { 65: mine } });
    await take(t);
    expect(t.kept().issues['65']).toEqual(mine);
    expect(t.kept().issues['61']).toMatchObject({ status: 'given' });
  });

  it.each([
    ['takes the bot’s lower baseline, so what the bot had not handled yet is not lost', 70, 70, 57, 57],
    ['keeps its own lower baseline, so an issue it was holding is not lost', 40, 45, 40, 45]
  ])('%s', async (_, baseline, floor, wanted, wantedFloor) => {
    const t = paused({ baseline, floor });
    await take(t);
    expect(t.kept()).toMatchObject({ baseline: wanted, floor: wantedFloor });
    for (const n of [42, 43, 44, 60, 61, 63, 66]) t.issue(n);
    t.kept().watch.state = 'on';
    await t.pass();
    expect(t.given()).toEqual([66]);
  });

  it('shows the result and saves nothing with dryRun', async () => {
    const t = paused();
    const before = text(t), kept = structuredClone(t.kept());
    const r = await take(t, bot(), { dryRun: true });
    expect(r.views).toMatchObject([{ baseline: 57, issues: { 61: { status: 'given' }, 65: { status: 'proposed' } } }]);
    expect(t.kept()).toEqual(kept);
    await t.w.service.pass();
    expect(text(t)).toBe(before);
  });

  it('refuses the same repository under another case, naming the one the row ids are made from, which add then takes', async () => {
    const t = paused();
    const run = (op: IssuesCmd['op'], more: Partial<IssuesCmd> = {}) => t.w.service.run({ type: 'issues.cmd', rid: 'r2', op, repo: 'github.com/O/R', ...more });
    t.w.issues['github.com/O/R'] = [];
    expect(await take(t, bot({ repo: 'O/R' }))).toMatchObject({ code: 'invalid', reason: expect.stringContaining('ledge issues add github.com/O/R') });
    expect(t.kept().issues).toEqual({});
    await run('rm');
    await run('add', { watch: { seat: 'lead@dev', state: 'paused' } });
    expect(Object.keys((JSON.parse(text(t)) as KeptState).watches)).toEqual(['github.com/O/R']);
    expect((await run('import', { imported: bot({ repo: 'O/R' }) })).code).toBeUndefined();
    expect(t.w.service.views()).toMatchObject([{ watch: { origin: 'github.com/O/R' }, issues: { 61: { status: 'given' } } }]);
  });

  it('names the settings to type again when it asks to recreate the watch, and only those that are not the defaults', async () => {
    const reason = async (watch: Parameters<typeof world>[0]) => (await take(world({ state: 'paused', ...watch }, { baseline: undefined }), bot({ repo: 'O/R' }))).reason!.split('add ')[1];
    expect(await reason({})).toBe('github.com/O/R --to lead@dev --paused');
    expect(await reason({ authors: 'all' })).toBe('github.com/O/R --to lead@dev --authors all --paused');
    expect(await reason({ checkout: "/home/a b/l'or", graceMinutes: 5, perPass: 1, staleHours: 4, wake: 'no', featureLabels: ['enhancement', 'fonctionnalit'] }))
      .toBe("github.com/O/R --to lead@dev --checkout '/home/a b/l'\\''or' --features enhancement,fonctionnalit --grace 5 --per-pass 1 --stale 4 --wake no --paused");
  });

  it('refuses another repository', async () => {
    const u = paused();
    for (const repo of ['o/other', 'o/r/x', '../r']) expect(await take(u, bot({ repo }))).toMatchObject({ code: 'invalid', reason: expect.stringContaining('dépôt') });
    expect(u.kept().issues).toEqual({});
  });

  it('refuses a watch that is on, a repository not watched and an unreadable state', async () => {
    const t = world({}, { baseline: undefined });
    expect(await take(t)).toMatchObject({ code: 'invalid', reason: expect.stringContaining('pause') });
    expect(await take(t, bot(), { repo: P })).toMatchObject({ code: 'unknown' });
    const u = paused();
    expect(await take(u, { repo: 'o/r' })).toMatchObject({ code: 'invalid', reason: expect.stringContaining('baseline') });
    expect([t.kept().issues, u.kept().issues]).toEqual([{}, {}]);
  });
});
