import { describe, it, expect } from 'vitest';
import type { ForgeRun, ForgeRunResult } from '../src/daemon/forge/run.js';
import type { Issue } from '../src/daemon/issues/reader.js';
import { authorPrs, findRelated, namesIssue, prNamesIssue, prsFilter, type Related } from '../src/daemon/issues/related.js';

const out = (stdout: string): ForgeRunResult => ({ code: 0, stdout, stderr: '' });
const failed = (stderr: string): ForgeRunResult => ({ code: 1, stdout: '', stderr });
const pr = (number: number, more: object = {}) => ({
  number, title: 'fix: x', body: 'Fixes #85.', state: 'OPEN', headRefName: `b${number}`, url: `https://github.com/o/r/pull/${number}`,
  author: { login: 'charles331' }, ...more
});
type Source = 'prs' | 'remote' | 'local' | 'worktrees';
/** A fake `gh` and `git`, one answer per source, recording the calls by source. */
const fake = (answers: Partial<Record<Source, ForgeRunResult>> = {}) => {
  const calls: Partial<Record<Source, string[]>> = {};
  const run: ForgeRun = async (file, args) => {
    const source: Source = file === 'git' ? (args.includes('worktree') ? 'worktrees' : 'local') : args[0] === 'pr' ? 'prs' : 'remote';
    calls[source] = [file, ...args];
    return answers[source] ?? out(source === 'prs' ? '[]' : '');
  };
  return { run, calls };
};
const at = { origin: 'github.com/o/r', checkout: '/src/r' };
const porcelain = [
  'worktree /src/r\nHEAD aaa\nbranch refs/heads/main',
  'worktree /src/kl85-send\nHEAD bbb\ndetached',
  'worktree /src/other\nHEAD ccc\nbranch refs/heads/fix/issue85'
].join('\n\n') + '\n';

describe('names', () => {
  it('recognises branches and pull requests that name an issue', () => {
    expect(namesIssue('design/issue66-missions-card', 66)).toBe(true);
    expect(namesIssue('fix/kl65-remove-exchanges', 65)).toBe(true);
    expect(namesIssue('fix/kl-issues-14-22', 18)).toBe(true);
    expect(namesIssue('test/issue85-codex-send', 8)).toBe(false);
    expect(namesIssue('chore/0.66.0', 66)).toBe(false);
    expect(prNamesIssue({ title: 'fix: x', body: 'Fixes #85.', headRefName: 'a' }, 85)).toBe(true);
    expect(prNamesIssue({ title: 'fix: #850', body: '', headRefName: 'a' }, 85)).toBe(false);
    expect(prNamesIssue({ headRefName: 'fix/gh-85' }, 85)).toBe(true);
  });
});

describe('findRelated', () => {
  it('gathers what names the issue from the four sources', async () => {
    const t = fake({
      prs: out(JSON.stringify([pr(8), pr(9, { body: 'see #850' }), pr(10, { state: 'MERGED', author: null, body: null, headRefName: 'issue85' })])),
      remote: out('main\nfix/issue85\nfix/issue86\n'),
      local: out('main\nkl85\n'),
      worktrees: out(porcelain)
    });
    expect(await findRelated(t.run, at, 85)).toEqual({
      prs: [
        { number: 8, title: 'fix: x', state: 'OPEN', branch: 'b8', url: 'https://github.com/o/r/pull/8', author: 'charles331' },
        { number: 10, title: 'fix: x', state: 'MERGED', branch: 'issue85', url: 'https://github.com/o/r/pull/10' }
      ],
      remote: ['fix/issue85'], local: ['kl85'], worktrees: ['/src/kl85-send', '/src/other [fix/issue85]'], errors: []
    });
    expect(t.calls).toEqual({
      prs: ['gh', 'pr', 'list', '-R', 'o/r', '--state', 'all', '--limit', '30', '--search', '85 in:title,body', '--json', 'number,title,state,headRefName,url,body,author', '--jq', prsFilter(85)],
      remote: ['gh', 'api', '--paginate', 'repos/o/r/branches?per_page=100', '--jq', '.[].name'],
      local: ['git', '-C', '/src/r', 'for-each-ref', '--format=%(refname:short)', 'refs/heads'],
      worktrees: ['git', '-C', '/src/r', 'worktree', 'list', '--porcelain']
    });
  });

  it('names the host of a GitHub Enterprise repository', async () => {
    const t = fake();
    await findRelated(t.run, { origin: 'github.corp.example/o/r' }, 1);
    expect(t.calls.prs).toContain('github.corp.example/o/r');
    expect(t.calls.remote?.slice(0, 4)).toEqual(['gh', 'api', '--hostname', 'github.corp.example']);
  });

  it('says a source failed and still reads the others', async () => {
    const t = fake({ prs: failed('gh: rate limit (HTTP 403)'), remote: out('issue85\n') });
    const r = await findRelated(t.run, at, 85);
    expect(r.errors).toEqual(['PR : gh: rate limit (HTTP 403)']);
    expect(r.remote).toEqual(['issue85']);
  });

  it('says each source that cannot be read, worktrees too', async () => {
    const t = fake({ prs: failed('a'), remote: failed('b'), local: failed('c'), worktrees: failed('d') });
    expect((await findRelated(t.run, at, 85)).errors).toEqual(['PR : a', 'branches GitHub : b', 'branches locales : c', 'worktrees : d']);
  });

  it.each(['<html>', '{}', JSON.stringify([pr(8), { number: 9 }])])('takes an odd pull request answer for a failure: %s', async answer => {
    const r = await findRelated(fake({ prs: out(answer) }).run, at, 85);
    expect(r.prs).toEqual([]);
    expect(r.errors).toEqual(['PR : réponse inattendue de gh']);
  });

  it('keeps errors short and without tokens', async () => {
    const r = await findRelated(fake({ prs: failed(`ghp_${'a'.repeat(20)} ${'x'.repeat(500)}`) }).run, at, 85);
    expect(r.errors[0]).toContain('[redacted]');
    expect(r.errors[0]!.length).toBeLessThanOrEqual(206);
  });

  it('says the checkout is unknown instead of finding nothing in it', async () => {
    const t = fake();
    expect((await findRelated(t.run, { origin: at.origin }, 85)).errors).toEqual(['checkout inconnu']);
    expect(Object.keys(t.calls).sort()).toEqual(['prs', 'remote']);
  });
});

describe('authorPrs', () => {
  it('keeps only the open pull requests of the issue author', () => {
    const found = (number: number, state: string, author?: string) => ({ number, state, author, title: '', branch: '', url: '' });
    const r: Related = { prs: [found(1, 'OPEN', 'charles331'), found(2, 'MERGED', 'charles331'), found(3, 'OPEN', 'Kruril'), found(4, 'OPEN')], remote: [], local: [], worktrees: [], errors: [] };
    expect(authorPrs(r, { author: 'charles331' } as Issue).map(p => p.number)).toEqual([1]);
    expect(authorPrs(r, { author: '' } as Issue)).toEqual([]);
  });
});
