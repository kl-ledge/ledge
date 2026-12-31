import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrDetailSchema, PullRequestSchema } from '@ledge/protocol';
import { githubReader, mineQuery, pipelineOf, rollup } from '../src/daemon/forge/github.js';
import { createForgeService } from '../src/daemon/forge/service.js';
import { Store } from '../src/daemon/store.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { forgeOf, type ForgeRun } from '../src/daemon/forge/run.js';
import { ForgeRefusal, PATCH_BUDGET, patchIn } from '../src/daemon/forge/types.js';

const FX = join(import.meta.dirname, 'fixtures', 'forge');
const fx = (f: string): string => readFileSync(join(FX, f), 'utf8');
const repo = forgeOf('https://github.com/cli/cli.git')!;

type Call = { file: string; args: string[]; input?: string };
/** A `gh` answering from the Task 0 fixtures (real answers, redacted), recording every call. */
function fakeGh(over: (c: Call) => { code?: number; stdout?: string; stderr?: string } | undefined = () => undefined) {
  const calls: Call[] = [];
  const run: ForgeRun = async (file, args, opts = {}) => {
    const c = { file, args, input: opts.input };
    calls.push(c);
    const o = over(c);
    if (o) return { code: o.code ?? 0, stdout: o.stdout ?? '', stderr: o.stderr ?? '' };
    const a = args.join(' ');
    const out = (s: string) => ({ code: 0, stdout: s, stderr: '' });
    if (a.startsWith('pr view')) return out(fx('gh-pr-view-13506.json'));
    if (a.startsWith('repo view')) return out(JSON.stringify({ defaultBranchRef: { name: 'trunk' }, mergeCommitAllowed: false, squashMergeAllowed: true, rebaseMergeAllowed: true }));
    if (a.startsWith('run list')) return out(fx('gh-run-list.json'));
    if (a.startsWith('run view')) return out(fx('gh-run-view-jobs.json'));
    if (a === 'api graphql --input -' && opts.input?.includes('closingIssuesReferences')) return out(fx('gh-graphql-13506.json'));
    // The list: the real answer of cli/cli for the four branches below (Task 0 bis, read only).
    if (a === 'api graphql --input -' && opts.input?.includes('pullRequests(headRefName')) return out(fx('gh-graphql-list-cli.json'));
    if (a.startsWith('api repos/cli/cli/pulls/13506/files')) return out(fx('gh-pr-files-13506.json'));
    if (/^api repos\/cli\/cli\/actions\/jobs\/\d+\/logs$/.test(a)) return out(fx('gh-job-log.txt'));
    return { code: 1, stdout: '', stderr: `unexpected: gh ${a}` };
  };
  return { run, calls };
}
const branches = ['bagtoad/triage-ghmock-skill', 'probe', 'dependabot/github_actions/codeql-actions-92276e7fb0', 'williammartin-multiaccount-draft-08-evaluation'];
/** Sessions whose branches are pushed to cli/cli itself. */
const targets = branches.map(branch => ({ branch, head: 'cli/cli' }));
type Node = Record<string, unknown>;
const node = (n: number, branch: string, head: string, extra: Node = {}): Node => ({ number: n, title: `PR ${n}`, url: `https://github.com/o/r/pull/${n}`, state: 'OPEN', isDraft: false,
  headRefName: branch, headRefOid: 'a'.repeat(40), baseRefName: 'main', updatedAt: '2026-11-08T10:00:00Z', reviewDecision: null, headRepository: { nameWithOwner: head },
  reviewRequests: { nodes: [] }, latestReviews: { nodes: [{ author: { login: 'lead' }, state: 'APPROVED' }] }, reviewThreads: { nodes: [] }, commits: { nodes: [] }, ...extra });

describe('GitHub list', () => {
  it('gives the fields from the real answer, in one query per repository', async () => {
    const { run, calls } = fakeGh();
    const prs = await githubReader(run).list(repo, targets);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.args).toEqual(['api', 'graphql', '--input', '-']);
    const by = new Map(prs.map(p => [p.number, p]));
    expect(by.get(14976)).toMatchObject({ id: 'github.com/cli/cli#14976', ref: '#14976', state: 'merged', pipeline: 'ok', approvals: { given: 1 }, forge: 'github', target: 'trunk', head: 'cli/cli' });
    expect(by.get(14964)).toMatchObject({ state: 'review', mergeable: false, blockers: ['approvals'] });
    expect(by.get(14927)).toMatchObject({ state: 'draft', pipeline: 'fail', openThreads: 4, blockers: ['draft', 'approvals'] });
    for (const p of prs) expect(PullRequestSchema.safeParse({ ...p, sessions: [] }).success).toBe(true);
  });

  it('leaves out a request from another fork with the same branch (the real `probe`, from a fork of cli/cli)', async () => {
    const { run } = fakeGh();
    const reader = githubReader(run);
    expect((await reader.list(repo, targets)).map(p => p.number)).not.toContain(14974);
    // The same answer (the fixture's aliases follow the four branches), the session on `probe` pushing to that fork this time.
    const fromFork = targets.map(t => (t.branch === 'probe' ? { ...t, head: 'escaleraalcielo/tmp-cli-fork-delete-me' } : t));
    expect((await reader.list(repo, fromFork)).filter(p => p.branch === 'probe').map(p => [p.number, p.state])).toEqual([[14974, 'closed']]);
  });

  it('two forks, one branch name: each session gets its own fork\'s request, even when the other is open or newer', async () => {
    const answer = { data: { repository: { b0: { nodes: [node(2, 'feat/x', 'someone/ledge', { updatedAt: '2026-11-08T12:00:00Z' }), node(1, 'feat/x', 'charles331/ledge', { state: 'MERGED', updatedAt: '2026-11-01T10:00:00Z' })] } } } };
    const { run } = fakeGh(() => ({ stdout: JSON.stringify(answer) }));
    const prs = await githubReader(run).list(repo, [{ branch: 'feat/x', head: 'Charles331/Ledge' }]);
    expect(prs.map(p => [p.number, p.state, p.head])).toEqual([[1, 'merged', 'charles331/ledge']]);
  });

  it('asks the forge for the followed branch names only: a request older than any page of the whole list is still found', async () => {
    // 300 newer requests on other branches would fill the pages of a whole list; the query never sees them.
    const { run, calls } = fakeGh(c => {
      const q = JSON.parse(c.input!) as { query: string; variables: Record<string, string> };
      const nodes = q.variables.b0 === 'feat/old' ? [node(7, 'feat/old', 'cli/cli', { updatedAt: '2020-01-01T00:00:00Z' })] : [];
      return { stdout: JSON.stringify({ data: { repository: { b0: { nodes } } } }) };
    });
    const prs = await githubReader(run).list(repo, [{ branch: 'feat/old', head: 'cli/cli' }]);
    expect(prs.map(p => p.number)).toEqual([7]);
    const q = JSON.parse(calls[0]!.input!) as { query: string };
    expect(q.query).toContain('pullRequests(headRefName: $b0');
  });

  it('reads the pipeline from GitHub\'s summary over every check: a failure or a wait past the first 100 is never green (R5)', () => {
    const green = Array.from({ length: 100 }, () => ({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }));
    const more = { pageInfo: { hasNextPage: true }, nodes: green };
    expect(pipelineOf({ state: 'FAILURE', contexts: more })).toBe('fail');
    expect(pipelineOf({ state: 'ERROR', contexts: more })).toBe('fail');
    expect(pipelineOf({ state: 'PENDING', contexts: more })).toBe('wait');
    expect(pipelineOf({ state: 'PENDING', contexts: { nodes: [{ __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: '' }] } })).toBe('run');
    expect(pipelineOf({ state: 'SUCCESS', contexts: more })).toBe('ok');
    // No summary: contexts not all read are never green.
    expect(pipelineOf({ state: null, contexts: more })).toBe('wait');
    expect(pipelineOf(null)).toBe('none');
  });

  it('follows each branch\'s pages: a request older than the first page of its name is found; past 50 pages the list is said incomplete', async () => {
    const others = Array.from({ length: 20 }, (_, i) => node(100 + i, 'feat/x', `fork${i}/ledge`));
    const { run, calls } = fakeGh(c => {
      const v = (JSON.parse(c.input!) as { variables: Record<string, string | null> }).variables;
      const conn = v.a0 === null ? { pageInfo: { hasNextPage: true, endCursor: 'p2' }, nodes: others } : { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node(7, 'feat/x', 'cli/cli', { state: 'MERGED' })] };
      return { stdout: JSON.stringify({ data: { repository: { b0: conn } } }) };
    });
    expect((await githubReader(run).list(repo, [{ branch: 'feat/x', head: 'cli/cli' }])).map(p => p.number)).toEqual([7]);
    expect(calls.map(c => JSON.parse(c.input!).variables.a0)).toEqual([null, 'p2']);
    const endless = fakeGh(c => ({ stdout: JSON.stringify({ data: { repository: { b0: { pageInfo: { hasNextPage: true, endCursor: `c${c.input!.length}` }, nodes: [] } } } }) }));
    await expect(githubReader(endless.run).list(repo, [{ branch: 'feat/x', head: 'cli/cli' }])).rejects.toMatchObject({ status: 'error', message: expect.stringContaining('incomplete list') });
    expect(endless.calls).toHaveLength(50);
  });

  it('refuses an answer with errors, even with data: no merge runs on a pipeline it could not read', async () => {
    process.env.LEDGE_HOME = mkdtempSync(join(tmpdir(), 'ledge-gh-partial-'));
    const store = new Store();
    const at = '2026-11-08T10:00:00.000Z';
    store.upsert({ id: 's', name: 's', tool: 'claude', cwd: '/nowhere', project: 'w', title: 's', tmuxSession: null, state: 'idle', helpers: [], startedAt: at, lastActivityAt: at, source: 'launcher', repoId: 'github.com/cli/cli', branch: 'feat/x' });
    const greenApproved = node(9, 'feat/x', 'cli/cli', { commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS', contexts: { nodes: [] } } } }] } });
    let partial = false;
    const { run, calls } = fakeGh(c => {
      if (c.file === 'git') return { code: 1 };
      if (c.args[0] === 'repo') return { stdout: '{"defaultBranchRef":{"name":"trunk"},"mergeCommitAllowed":true}' };
      if (c.args[1] === 'merge') return { code: 0 };
      const n = partial ? { ...greenApproved, commits: { nodes: [{ commit: { statusCheckRollup: null } }] } } : greenApproved;
      return { stdout: JSON.stringify({ data: { repository: { b0: { nodes: [n] } } }, ...(partial ? { errors: [{ message: 'statusCheckRollup: something went wrong' }] } : {}) }) };
    });
    const s = createForgeService({ store, run, signedIn: async () => new Set(['github.com', 'gitlab.com']), installed: async () => true, readers: { gh: githubReader(run) } });
    await s.refresh();
    expect(s.state().prs.map(p => [p.number, p.pipeline, p.mergeable])).toEqual([[9, 'ok', true]]);
    partial = true;
    await expect(s.act('github.com/cli/cli#9', { kind: 'merge', headSha: 'a'.repeat(40) })).rejects.toMatchObject({ status: 'error', message: 'statusCheckRollup: something went wrong' });
    expect(calls.some(c => c.args[1] === 'merge')).toBe(false);
  });

  it('reads no check as pipeline none', () => {
    expect(rollup([])).toBe('none');
    expect(rollup(undefined)).toBe('none');
    expect(rollup([{ __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: '' }, { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }])).toBe('run');
    expect(rollup([{ __typename: 'CheckRun', status: 'QUEUED', conclusion: '' }])).toBe('wait');
    expect(rollup([{ __typename: 'StatusContext', state: 'PENDING' }])).toBe('wait');
    expect(rollup([{ __typename: 'StatusContext', state: 'SUCCESS' }, { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SKIPPED' }])).toBe('ok');
  });

  it('never puts a branch in the arguments nor in the query text: they travel as variables on standard input', async () => {
    const { run, calls } = fakeGh(() => ({ stdout: '{"data":{"repository":{"b0":{"nodes":[]},"b1":{"nodes":[]},"b2":{"nodes":[]}}}}' }));
    await githubReader(run).list(repo, [{ branch: '--exec', head: 'cli/cli' }, { branch: '$(touch /tmp/x)', head: 'cli/cli' }, { branch: 'x" } } evil { "', head: 'cli/cli' }]);
    for (const c of calls) for (const a of c.args) expect(a).not.toMatch(/--exec|\$\(|evil/);
    const q = JSON.parse(calls[0]!.input!) as { query: string; variables: Record<string, string> };
    expect(q.query).not.toMatch(/--exec|\$\(|evil/);
    expect(Object.values(q.variables)).toEqual(expect.arrayContaining(['--exec', '$(touch /tmp/x)', 'x" } } evil { "']));
  });
});

describe('GitHub detail', () => {
  it('gives the threads, reviewers, issues, files, commits, jobs and the log', async () => {
    const { run } = fakeGh();
    const d = await githubReader(run).detail(repo, 13506, { log: '128667644610' });
    const parsed = PrDetailSchema.safeParse({ ...d, pr: { ...d.pr, sessions: [] } });
    expect(parsed.success ? [] : parsed.error.issues.map(i => `${i.path.join(".")}: ${i.message}`)).toEqual([]);
    expect(d.pr).toMatchObject({ state: 'review', number: 13506 });
    expect(d.reviewers).toContainEqual({ name: 'babakks', state: 'changes' });
    expect(d.labels).toEqual(['external', 'ready-for-review']);
    const review = d.threads.filter(t => t.resolvable);
    expect(review).toHaveLength(7);
    expect(review.filter(t => t.resolved)).toHaveLength(3);
    expect(review[0]).toMatchObject({ id: 'PRRT_kwDODKw3uc6EXf8h', file: 'script/gen-winres.ps1', line: 36 });
    expect(review[0]!.code).toBeTruthy();
    expect(d.threads.filter(t => !t.resolvable)).toHaveLength(2);
    // What the table counts is what the page lists.
    expect(d.pr.openThreads).toBe(d.threads.filter(t => t.resolvable && !t.resolved).length);
    expect(d.files.map(f => f.path)).toHaveLength(3);
    expect(d.files[0]!.patch).toMatch(/^@@/);
    expect(d.commits).toHaveLength(4);
    for (const c of d.commits) expect(c.author).not.toMatch(/@/);
    expect(d.commits[0]!.url).toBe(`https://github.com/cli/cli/commit/${d.commits[0]!.sha}`);
    expect(d).not.toHaveProperty('afterMerge');
    // One column per workflow: the run of the fixture is « Release » (production failed).
    expect(d.jobs.map(j => [j.columnName, j.name, j.status])).toContainEqual(['Release', 'production', 'fail']);
    expect(d.log?.text.split('\n').length).toBeLessThanOrEqual(60);
    expect(d.log?.text).not.toMatch(/##\[debug\]|\d{4}-\d\d-\d\dT\d\d:\d\d/);
    // R5: no pipeline at all (none, this request has no check) does not block a merge.
    expect(d.pr.pipeline).toBe('none');
    // An approval counts only where GitHub says one is demanded.
    expect(d.mergeBlockers).toEqual(['changes_requested']);
    expect(d.verdicts).toEqual(['comment', 'changes', 'approve']);
    // R5: the repository's default method (here merge commits are off: squash).
    expect(d.mergeCommand).toBe('gh pr merge 13506 -R cli/cli --squash --match-head-commit fdb4e47437a3140146e76d12c0f3b5dd23df34a1');
  });

  it('says which comments a program wrote, whose name alone does not tell', async () => {
    const answer = JSON.parse(fx('gh-graphql-13506.json')) as { data: { repository: { pullRequest: any } } }, p = answer.data.repository.pullRequest;
    const talk = (JSON.parse(fx('gh-pr-view-13506.json')) as { comments: Array<{ id: string; author: { login: string } }> }).comments, robot = talk.find(c => c.author.login === 'github-actions')!;
    p.saidBy = { nodes: talk.map(c => ({ id: c.id, author: { __typename: c === robot ? 'Bot' : 'User' } })) };
    p.reviewThreads.nodes[0].comments.nodes[0].author.__typename = 'Bot';
    const { run, calls } = fakeGh(c => (c.input?.includes('closingIssuesReferences') ? { stdout: JSON.stringify(answer) } : undefined));
    const d = await githubReader(run).detail(repo, 13506, {}), bots = d.threads.flatMap(t => t.comments).filter(c => c.bot);
    expect(bots.map(c => c.id).sort()).toEqual([robot.id, p.reviewThreads.nodes[0].comments.nodes[0].id].sort());
    const q = calls.find(c => c.input?.includes('closingIssuesReferences'))!.input!;
    expect(q).toMatch(/saidBy: comments\(last: 100\) \{ nodes \{ id author \{ __typename \} \} \}/);
  });
  it('a merged one tells the target branch\'s pipeline on the merge\'s commit', async () => {
    const merged = fx('gh-pr-view-13506.json').replace('"state":"OPEN"', '"state":"MERGED"').replace('"state": "OPEN"', '"state": "MERGED"');
    const answer = JSON.parse(fx('gh-graphql-13506.json')) as { data: { repository: { pullRequest: Record<string, unknown> } } };
    answer.data.repository.pullRequest.mergeCommit = { statusCheckRollup: { state: 'FAILURE' } };
    const { run } = fakeGh(c => (c.args[1] === 'view' && c.args[0] === 'pr' ? { stdout: merged } : c.input?.includes('closingIssuesReferences') ? { stdout: JSON.stringify(answer) } : undefined));
    const d = await githubReader(run).detail(repo, 13506, {});
    expect([d.pr.state, d.afterMerge]).toEqual(['merged', 'fail']);
  });

  it('a file\'s patch past the budget is left out and said; it is read on its own, from the whole diff when GitHub\'s list has none', async () => {
    const file = (filename: string, extra: Record<string, unknown>) => ({ filename, sha: `sha-${filename}`, status: 'modified', additions: 1, deletions: 0, ...extra });
    const big = `@@ -1 +1,2 @@\n+${'x'.repeat(PATCH_BUDGET)}`;
    const list = [file('a.ts', { patch: '@@ -1 +1,2 @@\n+a' }), file('big.ts', { patch: big }), file('z.ts', { patch: '@@ -1 +1,2 @@\n+z' }), file('logo.png', { additions: 0, status: 'added' }), file('huge.json', { additions: 9000 }),
      file('new.ts', { previous_filename: 'old.ts', status: 'renamed', additions: 0 }), file('gone.ts', { status: 'removed', additions: 0, deletions: 3, patch: '@@ -1,3 +0,0 @@\n-1\n-2\n-3' })];
    const { run, calls } = fakeGh(c => (c.args[1]?.includes('/files') ? { stdout: JSON.stringify(list) } : c.args[1] === 'diff' ? { stdout: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n+a\ndiff --git a/huge.json b/huge.json\n--- a/huge.json\n+++ b/huge.json\n@@ -1 +1 @@\n+huge\n' } : undefined));
    const reader = githubReader(run), d = await reader.detail(repo, 13506, {});
    expect(d.files.map(f => [f.path, f.change, f.from, f.patch !== undefined, f.more, f.print !== undefined])).toEqual([['a.ts', undefined, undefined, true, undefined, true], ['big.ts', undefined, undefined, false, true, true], ['z.ts', undefined, undefined, true, undefined, true],
      ['logo.png', 'added', undefined, false, undefined, true], ['huge.json', undefined, undefined, false, true, true], ['new.ts', 'renamed', 'old.ts', false, undefined, true], ['gone.ts', 'removed', undefined, true, undefined, true]]);
    expect(await reader.file(repo, 13506, 'big.ts')).toBe(big);
    expect(await reader.file(repo, 13506, 'huge.json')).toBe('@@ -1 +1 @@\n+huge');
    expect(calls.at(-1)!.args).toEqual(['pr', 'diff', '13506', '-R', 'cli/cli', '--color', 'never']);
    await expect(reader.file(repo, 13506, 'logo.png')).rejects.toMatchObject({ code: 'not_offered' });
    await expect(reader.file(repo, 13506, '--help')).rejects.toMatchObject({ code: 'invalid' });
  });
  it('finds a file in a whole diff by its name, a space or an accent in it included', () => {
    // As `git diff` writes them: a tab after a name with a space, quotes and octal bytes for an accent.
    const diff = 'diff --git a/mon fichier.txt b/mon fichier.txt\n--- a/mon fichier.txt\t\n+++ b/mon fichier.txt\t\n@@ -1 +1 @@\n-a\n+b\ndiff --git "a/\\303\\251t\\303\\251.txt" "b/\\303\\251t\\303\\251.txt"\n--- "a/\\303\\251t\\303\\251.txt"\n+++ "b/\\303\\251t\\303\\251.txt"\n@@ -1 +1 @@\n-c\n+d\n';
    expect(patchIn(diff, 'mon fichier.txt')).toBe('@@ -1 +1 @@\n-a\n+b');
    expect(patchIn(diff, 'été.txt')).toBe('@@ -1 +1 @@\n-c\n+d');
    expect(patchIn(diff, 'fichier.txt')).toBeUndefined();
  });
  it('what changed since the account\'s last review, only when the pushes follow it one after the other', async () => {
    const from = 'b'.repeat(40);
    const read = async (compare: unknown, reviewed: string | null = from, me = 'someone') => {
      const g = JSON.parse(fx('gh-graphql-13506.json')) as { data: { viewer?: unknown; repository: { pullRequest: Record<string, unknown> } } };
      g.data.viewer = { login: me };
      Object.assign(g.data.repository.pullRequest, { author: { login: 'ana' }, viewerLatestReview: reviewed ? { commit: { oid: reviewed } } : null });
      const { run, calls } = fakeGh(c => (c.input?.includes('closingIssuesReferences') ? { stdout: JSON.stringify(g) } : c.args[1]?.includes('/compare/') ? (compare ? { stdout: JSON.stringify(compare) } : { code: 1, stderr: 'HTTP 404' }) : undefined));
      return { since: (await githubReader(run).detail(repo, 13506, {})).sinceMe, asked: calls.filter(c => c.args[1]?.includes('/compare/')).length };
    };
    const files = [{ filename: 'a.ts', status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1,2 @@\n+a' }], ahead = { status: 'ahead', total_commits: 1, commits: [{ parents: [{}] }], files };
    expect((await read(ahead)).since).toMatchObject({ from, files: [{ path: 'a.ts', patch: '@@ -1 +1,2 @@\n+a' }] });
    expect((await read({ ...ahead, status: 'diverged' })).since).toBeUndefined();
    expect((await read({ ...ahead, commits: [{ parents: [{}, {}] }] })).since).toBeUndefined();
    expect((await read({ ...ahead, total_commits: 300 })).since).toBeUndefined();
    expect((await read({ ...ahead, files: [{ ...files[0], patch: undefined }] })).since).toBeUndefined();
    expect((await read(null)).since).toBeUndefined();
    expect(await read(ahead, null)).toEqual({ since: undefined, asked: 0 });
    expect(await read(ahead, from, 'ana')).toEqual({ since: undefined, asked: 0 });
  });

  it('refuses a log id that is not a job id', async () => {
    const { run } = fakeGh();
    await expect(githubReader(run).detail(repo, 13506, { log: '--web' })).rejects.toBeInstanceOf(ForgeRefusal);
  });
});

describe('GitHub actions', () => {
  const pr = { id: 'github.com/cli/cli#13506', forge: 'github' as const, host: 'github.com', repo: 'cli/cli', number: 13506, ref: '#13506', url: 'https://github.com/cli/cli/pull/13506', title: 't',
    state: 'open' as const, branch: '--exec', target: 'trunk', headSha: 'fdb4e47437a3140146e76d12c0f3b5dd23df34a1', pipeline: 'ok' as const, approvals: { given: 1 }, mergeable: true, openThreads: 0, updatedAt: '2026-11-08T10:00:00.000Z' };

  it('merges with --match-head-commit and the default method', async () => {
    const { run, calls } = fakeGh(c => (c.args[0] === 'pr' && c.args[1] === 'merge' ? { code: 0 } : undefined));
    const r = await githubReader(run).act(repo, pr, { kind: 'merge', headSha: pr.headSha });
    const merge = calls.find(c => c.args[1] === 'merge')!;
    expect(merge.args).toEqual(['pr', 'merge', '13506', '-R', 'cli/cli', '--squash', '--match-head-commit', pr.headSha]);
    expect(r.command).toContain('--match-head-commit');
  });

  /** A gh whose thread lookup answers `owner` (null: no such thread), and every mutation or comment succeeds. */
  const threadGh = (owner: { number: number; repo: string } | null) => fakeGh(c => {
    if (c.args[0] === 'pr') return { code: 0 };
    if (!c.args.includes('graphql')) return undefined;
    if (JSON.parse(c.input!).query.includes('node(id:')) {
      return { stdout: JSON.stringify({ data: { node: owner && { pullRequest: { number: owner.number, repository: { nameWithOwner: owner.repo } } } } }) };
    }
    return { stdout: '{"data":{}}' };
  });

  it('sends a body on standard input, never in the arguments', async () => {
    const body = 'see $(rm -rf ~)\n--admin';
    const { run, calls } = threadGh({ number: 13506, repo: 'cli/cli' });
    const reader = githubReader(run);
    await reader.act(repo, pr, { kind: 'comment', body });
    await reader.act(repo, pr, { kind: 'reply', threadId: 'PRRT_kwDODKw3uc6EXf8h', body });
    await reader.act(repo, pr, { kind: 'resolve', threadId: 'PRRT_kwDODKw3uc6EXf8h' });
    expect(calls[0]!.args).toEqual(['pr', 'comment', '13506', '-R', 'cli/cli', '--body-file', '-']);
    expect(calls[0]!.input).toBe(body);
    // Each thread action first checks the thread is this pull request's.
    expect(JSON.parse(calls[1]!.input!).variables).toEqual({ t: 'PRRT_kwDODKw3uc6EXf8h' });
    expect(JSON.parse(calls[2]!.input!).variables).toEqual({ t: 'PRRT_kwDODKw3uc6EXf8h', b: body });
    expect(JSON.parse(calls[4]!.input!).query).toMatch(/resolveReviewThread/);
    for (const c of calls) for (const a of c.args) expect(a).not.toContain('rm -rf');
  });

  it('refuses to reply to or resolve a thread of another pull request or repository, before any mutation', async () => {
    for (const owner of [{ number: 13507, repo: 'cli/cli' }, { number: 13506, repo: 'someone/else' }, null]) {
      const { run, calls } = threadGh(owner);
      for (const action of [{ kind: 'reply' as const, threadId: 'PRRT_kwDODKw3uc6EXf8h', body: 'x' }, { kind: 'resolve' as const, threadId: 'PRRT_kwDODKw3uc6EXf8h' }]) {
        await expect(githubReader(run).act(repo, pr, action)).rejects.toMatchObject({ code: 'invalid' });
      }
      expect(calls.some(c => /mutation/.test(c.input ?? ''))).toBe(false);
    }
  });

  it('takes the repository name whatever its case, as GitHub does', async () => {
    const { run, calls } = threadGh({ number: 13506, repo: 'CLI/Cli' });
    await githubReader(run).act(repo, pr, { kind: 'resolve', threadId: 'PRRT_kwDODKw3uc6EXf8h' });
    expect(calls.some(c => /resolveReviewThread/.test(c.input ?? ''))).toBe(true);
  });

  it('refuses a thread id that is not one, before running anything', async () => {
    const { run, calls } = fakeGh();
    await expect(githubReader(run).act(repo, pr, { kind: 'resolve', threadId: '--hostname=evil' })).rejects.toBeInstanceOf(ForgeRefusal);
    expect(calls).toHaveLength(0);
  });

  it('reruns the failed latest run of each workflow of the head commit, only those', async () => {
    const runs = [{ databaseId: 7, workflowName: 'CI', status: 'completed', conclusion: 'failure' }, { databaseId: 8, workflowName: 'Lint', status: 'completed', conclusion: 'success' },
      { databaseId: 6, workflowName: 'Lint', status: 'completed', conclusion: 'failure' }];
    const { run, calls } = fakeGh(c => (c.args[1] === 'rerun' ? { code: 0 } : c.args[1] === 'list' && c.args[0] === 'run' ? { stdout: JSON.stringify(runs) } : c.args[1] === 'view' && c.args[0] === 'run' ? { stdout: '{"jobs":[]}' } : undefined));
    const r = await githubReader(run).act(repo, pr, { kind: 'rerun' });
    expect(calls.find(c => c.args[0] === 'run' && c.args[1] === 'list')!.args).toEqual(expect.arrayContaining(['--commit', pr.headSha]));
    expect(calls.filter(c => c.args[1] === 'rerun').map(c => c.args)).toEqual([['run', 'rerun', '7', '-R', 'cli/cli', '--failed']]);
    expect(r.command).toBe('gh run rerun 7 -R cli/cli --failed');
  });

  it('refuses a rerun when the latest runs are green (the fixture: Release failed, then passed)', async () => {
    const { run, calls } = fakeGh();
    await expect(githubReader(run).act(repo, pr, { kind: 'rerun' })).rejects.toMatchObject({ code: 'not_offered' });
    expect(calls.some(c => c.args[1] === 'rerun')).toBe(false);
  });
});

// Review of #230, finding 1: « without CI » only for a repository with no workflow on its default branch.
describe('GitHub: whether the repository has CI', () => {
  const contents = (answer: { code?: number; stdout?: string; stderr?: string }) => fakeGh(c => (c.args[0] === 'api' && c.args[1]?.startsWith('repos/cli/cli/contents/.github/workflows') ? answer : undefined));
  it('reads .github/workflows on the default branch: a YAML file is CI', async () => {
    const f = contents({ stdout: JSON.stringify([{ type: 'file', name: 'go.yml' }, { type: 'file', name: 'README.md' }]) });
    expect(await githubReader(f.run).hasCi(repo)).toBe(true);
    expect(f.calls.find(c => c.args[0] === 'api')!.args[1]).toBe('repos/cli/cli/contents/.github/workflows?ref=trunk');
  });
  it('no workflows folder (404), or nothing but other files in it: no CI', async () => {
    expect(await githubReader(contents({ code: 1, stderr: 'gh: Not Found (HTTP 404)' }).run).hasCi(repo)).toBe(false);
    expect(await githubReader(contents({ stdout: JSON.stringify([{ type: 'file', name: 'README.md' }, { type: 'dir', name: 'x.yml' }]) }).run).hasCi(repo)).toBe(false);
  });
  it('another error throws: the caller assumes CI', async () => {
    await expect(githubReader(contents({ code: 1, stderr: 'gh: Server Error (HTTP 502)' }).run).hasCi(repo)).rejects.toThrow();
  });
});

describe('GitHub: the account\'s own pull requests (issue #3)', () => {
  const search = (nodes: Node[], more = false) => ({ issueCount: nodes.length, pageInfo: { hasNextPage: more }, nodes });
  const at = (path: string, n: Node): Node => ({ ...n, repository: { nameWithOwner: path } });
  it('asks eight searches in one query: open whatever their age, closed since the day given, per role', () => {
    const q = mineQuery('2026-11-10T08:30:00.000Z');
    expect(Object.values(q.variables)).toEqual([
      'is:pr archived:false is:open author:@me', 'is:pr archived:false is:closed closed:>=2026-11-10 author:@me',
      'is:pr archived:false is:open assignee:@me', 'is:pr archived:false is:closed closed:>=2026-11-10 assignee:@me',
      'is:pr archived:false is:open review-requested:@me', 'is:pr archived:false is:closed closed:>=2026-11-10 review-requested:@me',
      'is:pr archived:false is:open reviewed-by:@me -author:@me', 'is:pr archived:false is:closed closed:>=2026-11-10 reviewed-by:@me -author:@me']);
    expect(q.query.match(/search\(/g)).toHaveLength(8);
    expect(q.query).toContain('repository { nameWithOwner }');
  });

  it('gives each request once with all its roles, in its own repository, on the host asked', async () => {
    const answer = { data: {
      o0: search([at('me/tool', node(3, 'feat/a', 'me/tool')), at('org/app', node(9, 'fix/b', 'me/app'))]),
      c0: search([at('me/tool', node(2, 'old', 'me/tool', { state: 'MERGED' }))]),
      o1: search([at('org/app', node(9, 'fix/b', 'me/app'))]), c1: search([]),
      o2: search([at('org/app', node(9, 'fix/b', 'me/app')), at('other/lib', node(41, 'x', 'other/lib', { isDraft: true }))]), c2: search([]),
      o3: search([at('org/app', node(9, 'fix/b', 'me/app'))]), c3: search([])
    } };
    const { run, calls } = fakeGh(c => (c.args.join(' ') === 'api --hostname ghe.corp graphql --input -' ? { stdout: JSON.stringify(answer) } : undefined));
    const mine = await githubReader(run).mine('ghe.corp', '2026-11-10T00:00:00.000Z');
    expect(calls).toHaveLength(1);
    const by = new Map(mine.map(m => [m.pr.id, m]));
    expect([...by.keys()].sort()).toEqual(['ghe.corp/me/tool#2', 'ghe.corp/me/tool#3', 'ghe.corp/org/app#9', 'ghe.corp/other/lib#41']);
    expect(by.get('ghe.corp/org/app#9')).toMatchObject({ roles: ['author', 'assignee', 'reviewer'], repo: { cli: 'gh', host: 'ghe.corp', path: 'org/app', repo: 'ghe.corp/org/app' }, pr: { head: 'me/app', repo: 'org/app', host: 'ghe.corp' } });
    expect(by.get('ghe.corp/me/tool#2')).toMatchObject({ roles: ['author'], pr: { state: 'merged' } });
    expect(by.get('ghe.corp/other/lib#41')).toMatchObject({ roles: ['reviewer'], pr: { state: 'draft' } });
    for (const m of mine) expect(PullRequestSchema.safeParse({ ...m.pr, sessions: [], roles: m.roles }).success).toBe(true);
  });

  it('refuses an answer with errors whole, and one with a search missing', async () => {
    const errs = fakeGh(() => ({ stdout: JSON.stringify({ data: { o0: search([]) }, errors: [{ message: 'rate limited' }] }) }));
    await expect(githubReader(errs.run).mine('github.com', '2026-11-10T00:00:00.000Z')).rejects.toThrow('rate limited');
    const part = fakeGh(() => ({ stdout: JSON.stringify({ data: { o0: search([]) } }) }));
    await expect(githubReader(part.run).mine('github.com', '2026-11-10T00:00:00.000Z')).rejects.toThrow('incomplete');
  });
});

describe('GitHub list: one request asked by its number (review B1)', () => {
  it('gives that request, not the newer open one reusing its branch', async () => {
    const answer = { data: { repository: { b0: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
      node(12, 'feat/x', 'cli/cli', { updatedAt: '2026-11-15T10:00:00Z' }), node(9, 'feat/x', 'cli/cli', { state: 'MERGED', updatedAt: '2026-11-10T10:00:00Z' })] } } } };
    const { run } = fakeGh(c => (c.input?.includes('pullRequests(headRefName') ? { stdout: JSON.stringify(answer) } : undefined));
    const r = githubReader(run);
    expect((await r.list(repo, [{ branch: 'feat/x', head: 'cli/cli' }])).map(p => p.number)).toEqual([12]);
    expect((await r.list(repo, [{ branch: 'feat/x', head: 'cli/cli', number: 9 }])).map(p => [p.number, p.state])).toEqual([[9, 'merged']]);
  });
});

describe('GitHub: what a request carries for the table (MR and PR rework)', () => {
  const checks = (state: string, nodes: Node[], more = false) => ({ nodes: [{ commit: { statusCheckRollup: { state, contexts: { pageInfo: { hasNextPage: more }, nodes } } } }] });
  const job = (workflow: string, name: string, status: string, conclusion: string, completedAt: string | null = null): Node =>
    ({ __typename: 'CheckRun', name, status, conclusion, completedAt, checkSuite: { workflowRun: { workflow: { name: workflow } } } });
  const read = async (extra: Node, me: string | null = 'ana') => {
    const { run, calls } = fakeGh(() => ({ stdout: JSON.stringify({ data: { ...(me ? { viewer: { login: me } } : {}), repository: { b0: { nodes: [node(5, 'feat/x', 'cli/cli', extra)] } } } }) }));
    const prs = await githubReader(run).list(repo, [{ branch: 'feat/x', head: 'cli/cli' }]);
    expect(PullRequestSchema.safeParse({ ...prs[0]!, sessions: [] }).success).toBe(true);
    return { pr: prs[0]!, calls };
  };

  it('gives the author, the account, the dates, who approved, who asked for changes and who was asked', async () => {
    const { pr } = await read({ author: { login: 'lea' }, createdAt: '2026-11-01T08:00:00Z', reviewDecision: 'CHANGES_REQUESTED', mergeable: 'MERGEABLE',
      reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'User', login: 'sam' } }] },
      latestReviews: { nodes: [{ author: { login: 'marc' }, state: 'APPROVED' }, { author: { login: 'nina' }, state: 'CHANGES_REQUESTED' }, { author: { login: 'bot' }, state: 'DISMISSED' }] } });
    expect(pr).toMatchObject({ author: 'lea', me: 'ana', createdAt: '2026-11-01T08:00:00.000Z', approvedBy: ['marc'], changesBy: ['nina'], reviewers: ['sam', 'nina'], conflict: false, approvals: { given: 1 }, blockers: ['changes_requested'] });
  });

  it('takes the latest of a comment, a review and a line comment, as plain text of 200 characters at most', async () => {
    const comments = { nodes: [{ author: { login: 'lea' }, createdAt: '2026-11-08T09:00:00Z', bodyText: 'first' }] };
    const reviews = (...nodes: Node[]) => ({ nodes });
    const line = { author: { login: 'marc' }, submittedAt: '2026-11-08T11:00:00Z', bodyText: '', comments: { nodes: [{ bodyText: `why\n\nthis  ${'x'.repeat(300)}` }] } };
    const bare = { author: { login: 'sam' }, submittedAt: '2026-11-08T12:00:00Z', bodyText: '', comments: { nodes: [] } };
    const { pr } = await read({ comments, lastReviews: reviews(line, bare), totalCommentsCount: 7 });
    expect(pr.comments).toBe(7);
    expect(pr.lastComment).toMatchObject({ author: 'marc', at: '2026-11-08T11:00:00.000Z' });
    expect(pr.lastComment!.text).toHaveLength(200);
    expect(pr.lastComment!.text.startsWith('why this xxx')).toBe(true);
    expect((await read({ comments, lastReviews: reviews(bare) })).pr.lastComment).toEqual({ author: 'lea', at: '2026-11-08T09:00:00.000Z', text: 'first' });
    expect((await read({})).pr.lastComment).toBeUndefined();
  });

  it('gives a stage per workflow, by name, the job that failed and when it all ended', async () => {
    const { pr } = await read({ commits: checks('FAILURE', [job('Lint', 'lint', 'COMPLETED', 'SUCCESS', '2026-11-08T10:02:00Z'), job('CI', 'unit', 'COMPLETED', 'SUCCESS', '2026-11-08T10:03:00Z'),
      job('CI', 'browser', 'COMPLETED', 'FAILURE', '2026-11-08T10:09:00Z'), { __typename: 'StatusContext', state: 'SUCCESS', context: 'coverage', createdAt: '2026-11-08T10:05:00Z' }]) });
    expect(pr).toMatchObject({ pipeline: 'fail', stages: ['fail', 'ok', 'ok'], failed: { job: 'browser' }, pipelineEndedAt: '2026-11-08T10:09:00.000Z' });
    expect(pr.failed).not.toHaveProperty('infra');
    const infra = await read({ commits: checks('FAILURE', [job('CI', 'unit', 'COMPLETED', 'STARTUP_FAILURE')]) });
    // A workflow file GitHub refuses ends that way too: nothing says it is a runner's doing.
    expect(infra.pr.failed).toEqual({ job: 'unit' });
    const running = await read({ commits: checks('PENDING', [job('CI', 'unit', 'IN_PROGRESS', ''), job('CI', 'lint', 'COMPLETED', 'SUCCESS', '2026-11-08T10:03:00Z')]) });
    expect(running.pr).toMatchObject({ pipeline: 'run', stages: ['run'] });
    expect(running.pr.pipelineEndedAt).toBeUndefined();
    // Checks not all read: no stage is told, one could be missing.
    expect((await read({ commits: checks('SUCCESS', [job('CI', 'unit', 'COMPLETED', 'SUCCESS')], true) })).pr.stages).toBeUndefined();
  });

  it('a conflict blocks; one GitHub has not worked out yet is left out', async () => {
    expect((await read({ mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' })).pr).toMatchObject({ conflict: true, mergeable: false, blockers: ['conflict'] });
    expect((await read({ mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' })).pr).not.toHaveProperty('conflict');
  });

  it('a merge GitHub refuses for a reason of its own is a blocker; one explained by the review or the pipeline is not said twice', async () => {
    const green = checks('SUCCESS', [job('CI', 'unit', 'COMPLETED', 'SUCCESS')]);
    expect((await read({ mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', commits: green })).pr).toMatchObject({ blocked: 'blocked', blockers: ['forge'], mergeable: false });
    expect((await read({ mergeable: 'MERGEABLE', mergeStateStatus: 'BEHIND', commits: green })).pr).toMatchObject({ blocked: 'behind' });
    expect((await read({ mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', commits: green, reviewDecision: 'REVIEW_REQUIRED', latestReviews: { nodes: [] } })).pr).toMatchObject({ blockers: ['approvals'] });
    expect((await read({ mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', commits: checks('FAILURE', [job('CI', 'unit', 'COMPLETED', 'FAILURE')]) })).pr).not.toHaveProperty('blocked');
  });

  it('needs no approval where the repository asks for none', async () => {
    expect((await read({ latestReviews: { nodes: [] } })).pr).toMatchObject({ approvals: { given: 0 }, mergeable: true, blockers: [] });
  });

  it('60 requests on 6 branches are one command; a GitHub without mergeStateStatus is asked again without it, once', async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ branch: `f${i}`, head: 'cli/cli' }));
    const answer = (c: Call) => ({ data: { repository: Object.fromEntries(six.map((t, i) => [`b${i}`, { nodes: Array.from({ length: 10 }, (_, k) => node(i * 10 + k + 1, t.branch, 'cli/cli')) }])) }, q: c.args.length });
    const f = fakeGh(c => ({ stdout: JSON.stringify(answer(c)) }));
    expect(await githubReader(f.run).list(repo, six)).toHaveLength(6);
    expect(f.calls).toHaveLength(1);
    const old = fakeGh(c => (c.input!.includes('mergeStateStatus')
      ? { code: 1, stdout: JSON.stringify({ errors: [{ message: "Field 'mergeStateStatus' doesn't exist on type 'PullRequest'" }] }), stderr: "gh: Field 'mergeStateStatus' doesn't exist on type 'PullRequest'" } : { stdout: JSON.stringify(answer(c)) }));
    const reader = githubReader(old.run);
    expect(await reader.list(repo, six)).toHaveLength(6);
    expect(old.calls).toHaveLength(2);
    await reader.list(repo, six);
    expect(old.calls).toHaveLength(3);
  });
});
