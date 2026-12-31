import type { PrVerdict } from '@ledge/protocol';
import { ForgeUnsure, leftAlready, peopleOf, written, type ForgeReviewer, type OwnText, type ReviewStep, type ReviewView } from './review.js';
import type { ForgeRepo, ForgeRun } from './run.js';
import { ForgeError, ForgeRefusal, iso, notFound, ok, okJson } from './types.js';

/**
 * A review on GitHub. Its lines, its general words and its verdict go in one `addPullRequestReview`, all or nothing, on the commit seen
 * (`commitOID`); a reply to a thread is a call of its own (GitHub's GraphQL schema, read 2026-12-31). Bodies go on standard input.
 */

interface Mine { id: string; body: string; createdAt: string; viewerDidAuthor: boolean }
interface GhView {
  id: string; url: string; state: string; headRefOid: string; viewerDidAuthor: boolean;
  reviews?: { nodes: Array<Mine & { state: string; commit?: { oid: string } | null }> };
  comments?: { nodes: Mine[] };
  reviewThreads: { pageInfo?: { hasNextPage: boolean; endCursor?: string | null }; nodes: Array<{ id: string; path: string; line?: number | null; originalLine?: number | null; comments: { nodes: Mine[] } }> };
}
export interface GithubView extends ReviewView { node: string; threads: ReadonlySet<string> }

const THREADS = 'reviewThreads(first: 100, after: $a) { pageInfo { hasNextPage endCursor } nodes { id path line originalLine comments(last: 100) { nodes { id body createdAt viewerDidAuthor } } } }';
const FIRST = `id url state headRefOid viewerDidAuthor
  reviews(last: 100) { nodes { id state body createdAt viewerDidAuthor commit { oid } } } comments(last: 100) { nodes { id body createdAt viewerDidAuthor } } ${THREADS}`;
const viewQuery = (fields: string): string => `query($o: String!, $r: String!, $n: Int!, $a: String) { repository(owner: $o, name: $r) { pullRequest(number: $n) { ${fields} } } }`;
/** GitHub refuses a query that declares a variable and does not use it: the head has its own. */
const HEAD = 'query($o: String!, $r: String!, $n: Int!) { repository(owner: $o, name: $r) { pullRequest(number: $n) { headRefOid } } }';
/** Threads are read to the last: one just written comes at the end. */
const THREAD_PAGES = 20;
const EVENT: Record<PrVerdict, string> = { comment: 'COMMENT', changes: 'REQUEST_CHANGES', approve: 'APPROVE' };
const REVIEW = 'mutation($p: ID!, $c: GitObjectID!, $e: PullRequestReviewEvent!, $b: String, $l: [DraftPullRequestReviewThread!]) { addPullRequestReview(input: { pullRequestId: $p, commitOID: $c, event: $e, body: $b, threads: $l }) { pullRequestReview { id comments(first: 100) { nodes { id path body } } } } }';
const REPLY = 'mutation($t: ID!, $b: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $t, body: $b }) { comment { id } } }';
const PEOPLE = `query($o: String!, $r: String!, $n: Int!, $q: String) { repository(owner: $o, name: $r) { pullRequest(number: $n) { author { login } }
  pullRequests(last: 50) { nodes { author { login } latestReviews(first: 20) { nodes { author { login ... on User { name } } } } } }
  assignableUsers(first: 50, query: $q) { nodes { login name } } } }`;

export function githubReview(run: ForgeRun): ForgeReviewer<GithubView> {
  const api = (repo: ForgeRepo, args: string[], body?: unknown) =>
    run('gh', ['api', ...(repo.host === 'github.com' ? [] : ['--hostname', repo.host]), ...args], body === undefined ? {} : { input: JSON.stringify(body) });
  const gql = (repo: ForgeRepo, query: string, variables: Record<string, unknown>) => api(repo, ['graphql', '--input', '-'], { query, variables });
  const place = (repo: ForgeRepo, n: number) => ({ o: repo.path.split('/')[0]!, r: repo.path.split('/').slice(1).join('/'), n: Math.trunc(n) });
  async function read<T>(repo: ForgeRepo, query: string, variables: Record<string, unknown>): Promise<T> {
    const j = okJson<{ data?: T | null; errors?: Array<{ message?: string }> }>(await gql(repo, query, variables), 'gh');
    if (j.errors?.length || !j.data) throw new ForgeError('error', (j.errors ?? []).map(e => e.message ?? '').join('; ').slice(0, 400) || 'GitHub gave no answer');
    return j.data;
  }

  async function view(repo: ForgeRepo, n: number): Promise<GithubView> {
    const page = async (fields: string, a: string | null): Promise<GhView> => {
      const pr = (await read<{ repository?: { pullRequest?: GhView | null } | null }>(repo, viewQuery(fields), { ...place(repo, n), a })).repository?.pullRequest;
      if (!pr) throw new ForgeRefusal('unavailable', 'the request is no longer there');
      return pr;
    };
    const pr = await page(FIRST, null);
    const threads = [...pr.reviewThreads.nodes];
    let at = pr.reviewThreads.pageInfo;
    for (let i = 1; at?.hasNextPage && at.endCursor; i++) {
      if (i >= THREAD_PAGES) throw new ForgeError('error', 'the request has too many threads to be read whole');
      const next = (await page(THREADS, at.endCursor)).reviewThreads;
      threads.push(...next.nodes); at = next.pageInfo;
    }
    const mine = (pr.reviews?.nodes ?? []).filter(r => r.viewerDidAuthor);
    const own: OwnText[] = [
      ...threads.flatMap(t => t.comments.nodes.flatMap((c, i): OwnText[] => (!c.viewerDidAuthor ? [] : [i === 0 && t.comments.nodes.length < 100
        ? { id: c.id, kind: 'line', path: t.path, line: t.originalLine ?? t.line ?? undefined, body: c.body, at: iso(c.createdAt) }
        : { id: c.id, kind: 'reply', threadId: t.id, body: c.body, at: iso(c.createdAt) }]))),
      ...mine.filter(r => r.state !== 'PENDING' && r.body.trim()).map((c): OwnText => ({ id: c.id, kind: 'general', body: c.body, at: iso(c.createdAt), shared: true })),
      ...(pr.comments?.nodes ?? []).filter(c => c.viewerDidAuthor).map((c): OwnText => ({ id: c.id, kind: 'general', body: c.body, at: iso(c.createdAt) }))
    ];
    const verdict = mine.filter(r => r.state === 'APPROVED' || r.state === 'CHANGES_REQUESTED' || r.state === 'DISMISSED').at(-1);
    const stands = verdict?.commit?.oid === pr.headRefOid ? verdict.state : undefined;
    return {
      url: pr.url, headSha: pr.headRefOid, open: pr.state === 'OPEN', node: pr.id, threads: new Set(threads.map(t => t.id)), own,
      verdicts: githubVerdicts(pr.state === 'OPEN', pr.viewerDidAuthor) ?? [],
      ...(stands === 'APPROVED' ? { given: 'approve' as const } : stands === 'CHANGES_REQUESTED' ? { given: 'changes' as const } : {}),
      // A reply would join it without being published, and GitHub takes one pending review for each account.
      ...(mine.some(r => r.state === 'PENDING') ? { blocked: 'you have a pending review on GitHub: submit it or discard it there first' } : {})
    };
  }

  return {
    view,
    async head(repo, n) {
      const sha = (await read<{ repository?: { pullRequest?: { headRefOid?: string } | null } | null }>(repo, HEAD, place(repo, n))).repository?.pullRequest?.headRefOid;
      if (!sha) throw new ForgeRefusal('unavailable', 'the request is no longer there');
      return sha;
    },
    steps(repo, _n, v, texts, verdict) {
      const replies = texts.filter(t => t.at.kind === 'reply'), lines = texts.filter(t => t.at.kind === 'line'), general = texts.filter(t => t.at.kind === 'general');
      const steps: ReviewStep[] = replies.map(t => ({
        texts: [t.id],
        async run() {
          const threadId = t.at.kind === 'reply' ? t.at.threadId : '';
          // A thread's id is global: only one of this request's threads is answered.
          if (!v.threads.has(threadId)) throw new ForgeError('error', 'the thread is no longer in this request');
          const id = written<{ data?: { addPullRequestReviewThreadReply?: { comment?: { id?: string } | null } | null } }>(await gql(repo, REPLY, { t: threadId, b: t.body }), 'gh')?.data?.addPullRequestReviewThreadReply?.comment?.id;
          if (!id) throw new ForgeUnsure('GitHub did not say that it took the reply');
          return { [t.id]: id };
        }
      }));
      const words = lines.length + general.length;
      if (!words && (verdict === 'comment' || v.given === verdict)) return steps;
      if (verdict === 'changes' && !general.length) throw new ForgeRefusal('invalid', 'GitHub asks for a general message to request changes');
      steps.push({
        texts: [...lines, ...general].map(t => t.id), verdict: true,
        async run() {
          const l = lines.map(t => (t.at.kind === 'line' ? { path: t.at.path, line: t.at.line, side: t.at.side === 'old' ? 'LEFT' : 'RIGHT', body: t.body } : null));
          const variables = { p: v.node, c: v.headSha, e: EVENT[verdict], ...(general.length ? { b: general.map(t => t.body).join('\n\n') } : {}), l };
          const review = written<{ data?: { addPullRequestReview?: { pullRequestReview?: { id: string; comments?: { nodes: Array<{ id: string; path: string; body: string }> } } | null } | null } }>(await gql(repo, REVIEW, variables), 'gh')?.data?.addPullRequestReview?.pullRequestReview;
          if (!review) throw new ForgeUnsure('GitHub did not say that it took the review');
          const left = [...(review.comments?.nodes ?? [])];
          return Object.fromEntries([...lines, ...general].map(t => {
            const i = t.at.kind === 'line' ? left.findIndex(c => t.at.kind === 'line' && c.path === t.at.path && c.body.trim() === t.body.trim()) : -1;
            return [t.id, i < 0 ? review.id : left.splice(i, 1)[0]!.id];
          }));
        }
      });
      return steps;
    },
    async open(repo, { branch, target, title, body }) {
      const path = `repos/${repo.path}`, owner = repo.path.split('/')[0]!;
      const there = async (): Promise<string | undefined> => okJson<Array<{ html_url?: string }>>(await api(repo, [`${path}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`]), 'gh')[0]?.html_url;
      const had = await there();
      if (had) return had;
      const ref = await api(repo, [`${path}/branches/${encodeURIComponent(branch)}`]);
      if (notFound(ref)) throw new ForgeError('error', `the branch ${branch} is not on the forge`);
      ok(ref, 'gh');
      const url = written<{ html_url?: string }>(await api(repo, ['--method', 'POST', `${path}/pulls`, '--input', '-'], { title, head: branch, base: target, body }), 'gh')?.html_url;
      if (!url) throw new ForgeUnsure('GitHub did not say that it opened the request');
      return url;
    },
    async people(repo, n, query) {
      const j = (await read<{ repository?: { pullRequest?: { author?: { login?: string } | null } | null; pullRequests?: { nodes: Array<{ author?: { login?: string } | null; latestReviews?: { nodes: Array<{ author?: { login?: string; name?: string | null } | null }> } | null }> }; assignableUsers?: { nodes: Array<{ login: string; name?: string | null }> } } | null }>(
        repo, PEOPLE, { ...place(repo, n), q: query?.trim() || null })).repository;
      const users = j?.assignableUsers?.nodes ?? [];
      const knows = (j?.pullRequests?.nodes ?? []).reverse().flatMap(p => (p.latestReviews?.nodes ?? []).flatMap(r => (r.author?.login && r.author.login !== p.author?.login ? [{ login: r.author.login, name: r.author.name }] : [])));
      return peopleOf(knows, users, j?.pullRequest?.author?.login, query);
    },
    async ask(repo, n, add, message, now) {
      const path = `repos/${repo.path}`, at = Math.trunc(n);
      written(await api(repo, ['--method', 'POST', `${path}/pulls/${at}/requested_reviewers`, '--input', '-'], { reviewers: add }), 'gh');
      if (message && !leftAlready((await view(repo, n)).own, message, now)) written(await api(repo, ['--method', 'POST', `${path}/issues/${at}/comments`, '--input', '-'], { body: message }), 'gh');
      return { command: `gh api --method POST ${path}/pulls/${at}/requested_reviewers --input -` };
    }
  };
}

/** GitHub takes a comment on one's own request, never an approval nor a request for changes. */
export const githubVerdicts = (open: boolean, own: boolean): PrVerdict[] | undefined => (!open ? undefined : own ? ['comment'] : ['comment', 'changes', 'approve']);
