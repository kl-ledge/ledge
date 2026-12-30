import { describe, it, expect } from 'vitest';
import type { ForgeRun, ForgeRunResult } from '../src/daemon/forge/run.js';
import { readIssue, readIssues } from '../src/daemon/issues/reader.js';

const ORIGIN = 'github.com/o/r';
const entry = (number: number, more: object = {}) => ({
  number, title: `Bug ${number}`, body: 'Steps', html_url: `https://github.com/o/r/issues/${number}`,
  user: { login: 'Kruril' }, author_association: 'OWNER', created_at: '2026-12-03T10:00:00Z', state: 'open', labels: [], ...more
});
const answered = (value: unknown): ForgeRunResult => ({ code: 0, stdout: JSON.stringify(value), stderr: '' });
/** A fake `gh` that records each call and answers by the page asked. */
const gh = (answer: (page: number) => ForgeRunResult) => {
  const calls: string[][] = [];
  const run: ForgeRun = async (file, args) => {
    expect(file).toBe('gh');
    calls.push(args);
    return answer(Number(/&page=(\d+)/.exec(args.at(-1)!)?.[1] ?? 1));
  };
  return { run, calls };
};
const list = (page: number) => `repos/o/r/issues?state=all&sort=created&direction=desc&per_page=50&page=${page}`;
/** A full page of 50 issues, numbered downwards from `top`. */
const full = (top: number) => Array.from({ length: 50 }, (_, i) => entry(top - i));

describe('readIssues', () => {
  it('asks for the newest issues, drops pull requests and maps the rest', async () => {
    const t = gh(() => answered([
      entry(9, { pull_request: {} }),
      entry(8, { body: null, user: null, state: 'closed', author_association: 'NONE', labels: [{ name: 'bug' }, 'ui'] })
    ]));
    expect(await readIssues(t.run, ORIGIN, () => false)).toEqual({ ok: true, value: { truncated: false, issues: [{
      number: 8, title: 'Bug 8', body: '', url: 'https://github.com/o/r/issues/8', author: '', association: 'NONE',
      createdAt: '2026-12-03T10:00:00Z', labels: ['bug', 'ui'], closed: true
    }] } });
    expect(t.calls).toEqual([['api', list(1)]]);
  });

  it('reads another page only while no issue is reached', async () => {
    const t = gh(page => answered(full(1000 - (page - 1) * 50)));
    const r = await readIssues(t.run, ORIGIN, n => n <= 920);
    expect(t.calls).toEqual([['api', list(1)], ['api', list(2)]]);
    expect(r).toMatchObject({ ok: true, value: { truncated: false } });
    expect(r.ok && r.value.issues).toHaveLength(100);
  });

  it('says the list is truncated after five full pages that reach nothing', async () => {
    const t = gh(page => answered(full(1000 - (page - 1) * 50)));
    const r = await readIssues(t.run, ORIGIN, () => false);
    expect(t.calls).toHaveLength(5);
    expect(r).toMatchObject({ ok: true, value: { truncated: true } });
  });

  it('stops at a page of pull requests only once one of them is reached', async () => {
    const t = gh(() => answered(full(1000).map(e => ({ ...e, pull_request: {} }))));
    expect(await readIssues(t.run, ORIGIN, n => n <= 960)).toEqual({ ok: true, value: { issues: [], truncated: false } });
    expect(t.calls).toHaveLength(1);
  });

  it('is not truncated when the list ends on a short page', async () => {
    const t = gh(page => answered(page === 1 ? full(100) : [entry(50)]));
    expect(await readIssues(t.run, ORIGIN, () => false)).toMatchObject({ ok: true, value: { truncated: false } });
    expect(t.calls).toHaveLength(2);
  });

  it('gives an issue once when a new one shifts it onto the next page', async () => {
    const t = gh(page => answered(page === 1 ? full(100) : [entry(51), entry(50)]));
    const r = await readIssues(t.run, ORIGIN, () => false);
    expect(r.ok && r.value.issues.map(i => i.number).slice(-3)).toEqual([52, 51, 50]);
    expect(r.ok && r.value.issues).toHaveLength(51);
  });

  it('names the host of a GitHub Enterprise repository', async () => {
    const t = gh(() => answered([]));
    await readIssues(t.run, 'github.corp.example/o/r', () => false);
    expect(t.calls).toEqual([['api', '--hostname', 'github.corp.example', list(1)]]);
  });

  it.each([
    ['is missing', { code: null, stdout: '', stderr: 'spawn gh ENOENT' }, 'missing'],
    ['is signed out', { code: 1, stdout: '', stderr: 'gh: Bad credentials (HTTP 401)' }, 'unauthenticated'],
    ['gets a 404', { code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' }, 'error'],
    ['answers no JSON', { code: 0, stdout: '<html>', stderr: '' }, 'error'],
    ['lists a pull request without a number', answered([{ pull_request: {} }]), 'error'],
    ['answers no list', answered({ message: 'Moved' }), 'error'],
    ['answers one odd issue among good ones', answered([entry(2), entry(1, { title: null })]), 'error'],
    ['gives a date that is none', answered([entry(1, { created_at: 'yesterday' })]), 'error']
  ] as const)('fails as a whole when gh %s', async (_, result, kind) => {
    const r = await readIssues(gh(() => result).run, ORIGIN, () => false);
    expect(r).toMatchObject({ ok: false, kind, error: expect.any(String) });
  });

  it('refuses an origin that is no GitHub repository without running anything', async () => {
    const t = gh(() => answered([]));
    expect(await readIssues(t.run, 'gitlab.com/o/r', () => false)).toMatchObject({ ok: false, kind: 'error' });
    expect(t.calls).toEqual([]);
  });
});

describe('readIssue', () => {
  it('reads one issue by its number', async () => {
    const t = gh(() => answered(entry(7)));
    expect(await readIssue(t.run, ORIGIN, 7)).toMatchObject({ ok: true, value: { number: 7, closed: false, author: 'Kruril' } });
    expect(t.calls).toEqual([['api', 'repos/o/r/issues/7']]);
  });

  it('refuses another issue than the one asked for, as after a transfer', async () => {
    expect(await readIssue(gh(() => answered(entry(42))).run, ORIGIN, 7)).toEqual({ ok: false, kind: 'error', error: 'GitHub a répondu #42 pour #7' });
  });

  it('does not take a pull request for an issue', async () => {
    const r = await readIssue(gh(() => answered(entry(7, { pull_request: {} }))).run, ORIGIN, 7);
    expect(r).toMatchObject({ ok: false, kind: 'error' });
  });
});
