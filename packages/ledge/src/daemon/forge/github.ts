import { githubVerdicts } from './github-review.js';
import { prIdOf, type PrRole, type PipeStatus, type PrDetail, type PrJob, type PrReviewer, type PrState, type PrComment, type PrThread } from '@ledge/protocol';
import { logTail, SAFE_PATH, type ForgeRepo, type ForgeRun } from './run.js';
import { log } from '../../log.js';
import { blockersOf, given as present, lastCommentOf, mergeBlockersOf, mergeMine, missingFields, pickFor, stageOf, ForgeError, ForgeRefusal, iso, JOB_ID, lastLine, notFound, ok, okJson, patchIn, patchOr, pipelineBlocks, seconds, SHA, shellJoin, sinceOf, THREAD_ID, withinBudget, type ForgeReader, type MinePr, type PrCore, type RawFile, type ReadDetail, type ReadPr } from './types.js';

/**
 * GitHub pull requests through `gh` (R3): `pr list/view --json`, `run list/view`, and `gh api graphql` for the review threads
 * (their « resolved » state) and the tickets a request closes (`pr view` of gh 2.45 has no `closingIssuesReferences`). A job's
 * log comes from `gh api …/actions/jobs/:id/logs`: `run view --log-failed` of gh 2.45 prints nothing (Task 0).
 */

const VIEW_FIELDS = 'number,title,url,state,isDraft,headRefName,headRefOid,baseRefName,updatedAt,reviewDecision,reviewRequests,latestReviews,statusCheckRollup,headRepository,headRepositoryOwner,body,author,labels,commits,comments,reviews';

/**
 * The list (R1, review of d266f114): the requests of the followed branch names only, by `pullRequests(headRefName:)`, one
 * aliased field per branch in one query per repository. The branch names travel as GraphQL variables on standard input; only
 * their index is written in the query. Each request carries its head repository, so two forks with the same branch are told apart.
 */
/**
 * The checks of a head (R5, review of 190032f7): `state` is GitHub's own summary over every check, whatever their number; the
 * first contexts only tell running from waiting.
 */
const ROLLUP = 'statusCheckRollup { state contexts(first: 100) { pageInfo { hasNextPage } nodes { __typename ... on CheckRun { name status conclusion completedAt checkSuite { workflowRun { workflow { name } } } } ... on StatusContext { context state createdAt } } } }';
interface GqlRollup { state?: string | null; contexts?: { pageInfo?: { hasNextPage: boolean }; nodes: GhCheck[] } | null }
/**
 * Who reviewed and what was said last, the same for the list and the detail. The opinions are asked under the name of the latest
 * reviews: a comment left after an approval does not take it back. A reply on a line is a review of its own, so the last reviews
 * hold the line comments too: asking for each thread's last comment would cost sixty times GitHub's points.
 */
const TALK = `latestReviews: latestOpinionatedReviews(first: 20) { nodes { author { login } state } }
  comments(last: 1) { nodes { author { login } createdAt bodyText } }
  lastReviews: reviews(last: 3) { nodes { author { login } submittedAt bodyText comments(last: 1) { nodes { bodyText } } } }`;
/** Whether it can be merged, and how many comments it has; a GitHub Enterprise may not have both yet, and is then asked again without them. */
const NEWER = ['mergeStateStatus', 'totalCommentsCount'];
const listNode = (state: boolean): string => `number title url state isDraft headRefName headRefOid baseRefName updatedAt reviewDecision headRepository { nameWithOwner }
  author { login } createdAt mergeable ${state ? NEWER.join(' ') : ''}
  reviewRequests(first: 20) { nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Team { name slug } } } }
  ${TALK}
  reviewThreads(first: 100) { nodes { isResolved } }
  commits(last: 1) { nodes { commit { ${ROLLUP} } } }`;
/** The same for the merged and closed ones of the account, whose reviews, comments and jobs no list shows. */
const CLOSED_NODE = `number title url state isDraft headRefName headRefOid baseRefName updatedAt reviewDecision headRepository { nameWithOwner } author { login } createdAt
  latestReviews: latestOpinionatedReviews(first: 20) { nodes { author { login } state } } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;
/** Requests per branch name and per page; the pages are followed to the end (R1, review of 190032f7). */
const PER_BRANCH = 20;
/** Past this many pages for one round of branch names, the list is reported incomplete rather than cut silently. */
const MAX_PAGES = 50;
interface GqlPr {
  number: number; title: string; url: string; state: string; isDraft: boolean; headRefName: string; headRefOid: string; baseRefName: string; updatedAt: string;
  reviewDecision?: string | null; headRepository?: { nameWithOwner: string } | null;
  reviewRequests?: { nodes: Array<{ requestedReviewer?: GhReviewer | null }> }; latestReviews?: { nodes: Array<{ author?: { login?: string } | null; state?: string }> };
  reviewThreads?: { nodes: Array<{ isResolved: boolean }> };
  author?: { login?: string } | null; createdAt?: string; mergeable?: string; mergeStateStatus?: string; totalCommentsCount?: number | null;
  comments?: { nodes: Array<{ author?: { login?: string } | null; createdAt?: string; bodyText?: string }> };
  lastReviews?: { nodes: Array<{ author?: { login?: string } | null; submittedAt?: string | null; bodyText?: string; comments?: { nodes: Array<{ bodyText?: string }> } }> };
  commits?: { nodes: Array<{ commit?: { statusCheckRollup?: GqlRollup | null } }> };
}

/**
 * The account's own requests (issue #3): one GitHub search per role, open ones whatever their age and closed or merged ones since a
 * date, all six in one GraphQL query per host. `@me` is the CLI's signed-in account. Archived repositories are left out.
 */
const MINE_SEARCHES: ReadonlyArray<{ role: PrRole; q: string }> = [
  { role: 'author', q: 'author:@me' }, { role: 'assignee', q: 'assignee:@me' }, { role: 'reviewer', q: 'review-requested:@me' },
  // GitHub no longer counts a review as requested once it is given.
  { role: 'reviewer', q: 'reviewed-by:@me -author:@me' }
];
/** The most requests each search gives (GitHub's page maximum); past it, the oldest are left out and the log says so. */
export const MINE_PER_SEARCH = 100;
type GqlSearch = { issueCount?: number; pageInfo?: { hasNextPage: boolean }; nodes: Array<Partial<GqlPr> & { repository?: { nameWithOwner: string } | null }> };
export function mineQuery(since: string, state = true): { query: string; variables: Record<string, string> } {
  const day = since.slice(0, 10);
  const variables: Record<string, string> = {};
  const fields: string[] = [];
  MINE_SEARCHES.forEach((s, i) => {
    variables[`o${i}`] = `is:pr archived:false is:open ${s.q}`;
    variables[`c${i}`] = `is:pr archived:false is:closed closed:>=${day} ${s.q}`;
    for (const k of [`o${i}`, `c${i}`]) fields.push(`${k}: search(type: ISSUE, query: $${k}, first: ${MINE_PER_SEARCH}) { issueCount pageInfo { hasNextPage } nodes { ... on PullRequest { repository { nameWithOwner } ${k.startsWith('o') ? listNode(state) : CLOSED_NODE} } } }`);
  });
  return { query: `query(${Object.keys(variables).map(k => `$${k}: String!`).join(', ')}) { viewer { login } ${fields.join(' ')} }`, variables };
}

interface GhCheck { __typename?: string; status?: string; conclusion?: string; state?: string; name?: string; context?: string; completedAt?: string | null; createdAt?: string;
  checkSuite?: { workflowRun?: { workflow?: { name?: string } | null } | null } | null }
interface GhReviewer { __typename?: string; login?: string; name?: string; slug?: string }
interface GhPr {
  number: number; title: string; url: string; state: string; isDraft: boolean; headRefName: string; headRefOid: string; baseRefName: string;
  updatedAt: string; reviewDecision?: string; reviewRequests?: GhReviewer[]; latestReviews?: Array<{ author?: { login?: string }; state?: string }>;
  statusCheckRollup?: GhCheck[];
}
interface GhPrView extends GhPr {
  headRepository?: { name?: string } | null; headRepositoryOwner?: { login?: string } | null;
  body?: string; author?: { login?: string }; labels?: Array<{ name: string }>;
  commits?: Array<{ oid: string; messageHeadline: string; committedDate: string; authors?: Array<{ login?: string; name?: string }> }>;
  comments?: Array<{ id: string; author?: { login?: string }; body: string; createdAt: string }>;
  reviews?: Array<{ id: string; author?: { login?: string }; body: string; submittedAt?: string; state?: string }>;
}
/** Who wrote a comment, a person or a program: `gh pr view` gives an app's name without its mark. */
interface GhSaid { id: string; author?: { __typename?: string } | null }
interface GhThread { id: string; isResolved: boolean; path?: string; line?: number | null; originalLine?: number | null; comments: { nodes: Array<{ id: string; author?: { login?: string; __typename?: string } | null; body: string; createdAt: string; diffHunk?: string }> } }
interface GhRun { databaseId: number; workflowName: string; status: string; conclusion: string; headSha?: string }
interface GhJob { databaseId: number; name: string; status: string; conclusion: string; startedAt?: string; completedAt?: string }
interface GhFile { filename: string; previous_filename?: string; status?: string; sha?: string; additions: number; deletions: number; patch?: string }
/** GitHub gives no patch for a binary file, nor for one too long; only the second has lines counted. */
const rawFile = (f: GhFile): RawFile => ({ path: f.filename, from: f.previous_filename, change: f.status === 'added' || f.status === 'removed' || f.status === 'renamed' ? f.status : undefined,
  added: f.additions, removed: f.deletions, patch: f.patch, sha: f.sha, cut: f.patch === undefined && f.additions + f.deletions > 0 });
interface RepoInfo { defaultBranch: string | null; method: 'merge' | 'squash' | 'rebase' }

const FAILED = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR']);
const WAITING = new Set(['QUEUED', 'PENDING', 'WAITING', 'REQUESTED', 'EXPECTED']);
/** The rollup of a request's checks (Task 3): a failure, else one running, else one waiting, else green; none at all: `none`. */
export function rollup(checks: readonly GhCheck[] | undefined): PipeStatus {
  if (!checks?.length) return 'none';
  const st = checks.map(c => (c.__typename === 'StatusContext' || c.state ? { status: c.state === 'PENDING' || c.state === 'EXPECTED' ? 'PENDING' : 'COMPLETED', conclusion: c.state ?? '' } : { status: c.status ?? '', conclusion: c.conclusion ?? '' }));
  if (st.some(c => FAILED.has(c.conclusion.toUpperCase()))) return 'fail';
  if (st.some(c => c.status.toUpperCase() === 'IN_PROGRESS')) return 'run';
  if (st.some(c => WAITING.has(c.status.toUpperCase()))) return 'wait';
  return 'ok';
}
/**
 * A head's pipeline from GitHub's summary: FAILURE or ERROR is `fail`, SUCCESS is `ok`, PENDING or EXPECTED is `run` when a
 * check seen runs, else `wait`. No rollup at all: `none`. Without a summary, contexts that were not all read are never green.
 */
export function pipelineOf(r: GqlRollup | null | undefined): PipeStatus {
  if (!r) return 'none';
  const seen = rollup(r.contexts?.nodes);
  switch ((r.state ?? '').toUpperCase()) {
    case 'FAILURE': case 'ERROR': return 'fail';
    case 'SUCCESS': return 'ok';
    case 'PENDING': case 'EXPECTED': return seen === 'fail' ? 'fail' : seen === 'run' ? 'run' : 'wait';
    default: return r.contexts?.pageInfo?.hasNextPage && (seen === 'ok' || seen === 'none') ? 'wait' : seen;
  }
}
/**
 * What the checks of a head tell beyond their sum: a stage per workflow (by name, as the detail's columns), those of no workflow
 * together at the end, the first job that failed, and when the last one ended. Checks not all read tell no stage and no end.
 */
export function checksOf(r: GqlRollup | null | undefined): Pick<PrCore, 'stages' | 'failed' | 'pipelineEndedAt'> {
  const nodes = r?.contexts?.nodes ?? [];
  if (!nodes.length) return {};
  const all = nodes.map(c => (c.__typename === 'StatusContext'
    ? { name: c.context ?? '?', group: null, at: c.createdAt, conclusion: c.state ?? '', status: rollup([c]) }
    : { name: c.name ?? '?', group: c.checkSuite?.workflowRun?.workflow?.name ?? null, at: c.completedAt, conclusion: c.conclusion ?? '', status: jobStatus(c.status ?? '', c.conclusion ?? '') }));
  const bad = all.find(c => c.status === 'fail');
  const failed = bad ? { job: bad.name } : undefined;
  if (r?.contexts?.pageInfo?.hasNextPage) return present({ failed });
  const groups = [...new Set(all.map(c => c.group))].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)));
  const over = all.every(c => c.status !== 'run' && c.status !== 'wait');
  const last = over ? all.map(c => c.at).filter((x): x is string => !!x).sort((a, b) => Date.parse(a) - Date.parse(b)).pop() : undefined;
  return present({ stages: groups.map(g => stageOf(all.filter(c => c.group === g).map(c => c.status))), failed, pipelineEndedAt: last ? iso(last) : undefined });
}
/** What a request's own node tells: its author, its dates, who reviewed it, its last comment and whether it conflicts. */
type Told = Pick<GqlPr, 'author' | 'createdAt' | 'mergeable' | 'mergeStateStatus' | 'totalCommentsCount' | 'comments' | 'lastReviews'>;
/** GitHub's own refusals of a merge that neither the review nor the pipeline explains. */
const REFUSED = new Set(['BLOCKED', 'BEHIND']);
/** A GraphQL answer with errors is refused whole, even with data: a field left null by an error must never read as « nothing ». */
function noErrors<T extends { errors?: Array<{ message?: string }> }>(j: T): T {
  if (j.errors?.length) throw new ForgeError('error', j.errors.map(e => e.message ?? '').join('; ').slice(0, 400) || 'GitHub answered with errors');
  return j;
}
/** A job's or a run's status for the graph. */
export function jobStatus(status: string, conclusion: string): PipeStatus {
  const s = status.toLowerCase(), c = conclusion.toLowerCase();
  if (s === 'in_progress') return 'run';
  if (s !== 'completed') return 'wait';
  if (c === 'success') return 'ok';
  if (c === 'skipped' || c === 'neutral') return 'skip';
  return c ? 'fail' : 'none';
}

const reviewerName = (r: GhReviewer): string => r.login ?? r.name ?? r.slug ?? '?';
function stateOf(p: GhPr): PrState {
  if (p.state === 'MERGED') return 'merged';
  if (p.state === 'CLOSED') return 'closed';
  if (p.isDraft) return 'draft';
  return (p.reviewRequests?.length ?? 0) > 0 || p.reviewDecision === 'CHANGES_REQUESTED' ? 'review' : 'open';
}
function approvalsOf(p: GhPr): number {
  return new Set((p.latestReviews ?? []).filter(r => r.state === 'APPROVED').map(r => r.author?.login ?? '?')).size;
}

export function githubReader(run: ForgeRun): ForgeReader {
  const infos = new Map<string, Promise<RepoInfo>>();
  const api = (repo: ForgeRepo, args: string[], input?: string) => run('gh', repo.host === 'github.com' ? ['api', ...args] : ['api', '--hostname', repo.host, ...args], { input });
  const [ownerOf, nameOf] = [(r: ForgeRepo) => r.path.split('/')[0]!, (r: ForgeRepo) => r.path.split('/').slice(1).join('/')];

  function info(repo: ForgeRepo): Promise<RepoInfo> {
    let p = infos.get(repo.repo);
    if (!p) {
      p = run('gh', ['repo', 'view', repo.repo, '--json', 'defaultBranchRef,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed']).then(r => {
        const j = okJson<{ defaultBranchRef?: { name?: string }; mergeCommitAllowed?: boolean; squashMergeAllowed?: boolean }>(r, 'gh');
        return { defaultBranch: j.defaultBranchRef?.name ?? null, method: j.mergeCommitAllowed !== false ? 'merge' : j.squashMergeAllowed !== false ? 'squash' : 'rebase' } as RepoInfo;
      });
      p.catch(() => infos.delete(repo.repo));
      infos.set(repo.repo, p);
    }
    return p;
  }

  function core(repo: ForgeRepo, p: GhPr, openThreads: number, head: string, checks: GqlRollup | null | undefined, told: Told, me?: string): ReadPr {
    const state = stateOf(p), given = approvalsOf(p), pipeline = pipelineOf(checks), open = state !== 'merged' && state !== 'closed';
    const by = (s: string): string[] => [...new Set((p.latestReviews ?? []).filter(r => r.state === s).map(r => r.author?.login ?? 'ghost'))];
    const approvedBy = by('APPROVED');
    // An approved decision passes over the opinion of someone whose review does not count there.
    const changesBy = p.reviewDecision === 'APPROVED' ? [] : by('CHANGES_REQUESTED');
    const conflict = !open ? undefined : told.mergeable === 'CONFLICTING' ? true : told.mergeable === 'MERGEABLE' ? false : undefined;
    const own = blockersOf({ state, approvals: { given }, changesRequested: changesBy.length > 0 || p.reviewDecision === 'CHANGES_REQUESTED', approvalsMissing: p.reviewDecision === 'REVIEW_REQUIRED', conflict });
    const refused = open && !own.length && !pipelineBlocks(pipeline) && REFUSED.has(told.mergeStateStatus ?? '') ? told.mergeStateStatus!.toLowerCase() : undefined;
    const blockers = refused ? [...own, 'forge' as const] : own;
    return present<ReadPr>({
      id: prIdOf(repo.host, repo.path, p.number), forge: 'github', host: repo.host, repo: repo.path, number: p.number, ref: `#${p.number}`,
      url: p.url, title: p.title, state, branch: p.headRefName, target: p.baseRefName, headSha: p.headRefOid,
      pipeline, approvals: { given }, mergeable: blockers.length === 0, openThreads, updatedAt: iso(p.updatedAt), blockers, head,
      author: told.author?.login, me, createdAt: told.createdAt ? iso(told.createdAt) : undefined, conflict, approvedBy, changesBy, blocked: refused,
      reviewers: [...new Set([...(p.reviewRequests ?? []).map(reviewerName), ...changesBy])].filter(n => !approvedBy.includes(n)),
      comments: told.totalCommentsCount ?? undefined,
      lastComment: lastCommentOf([...(told.comments?.nodes ?? []).map(c => ({ author: c.author?.login ?? 'ghost', at: c.createdAt, body: c.bodyText })),
        ...(told.lastReviews?.nodes ?? []).map(r => ({ author: r.author?.login ?? 'ghost', at: r.submittedAt, body: r.bodyText || r.comments?.nodes[0]?.bodyText }))]),
      ...checksOf(checks)
    });
  }

  async function jobs(repo: ForgeRepo, headSha: string): Promise<{ jobs: PrJob[]; runs: GhRun[] }> {
    if (!SHA.test(headSha)) return { jobs: [], runs: [] };
    const runs = okJson<GhRun[]>(await run('gh', ['run', 'list', '-R', repo.repo, '--commit', headSha, '--limit', '50', '--json', 'databaseId,workflowName,status,conclusion,headSha']), 'gh');
    // The latest run of each workflow (the list is newest first); one column per workflow (R7), by name.
    const firsts = new Map<string, GhRun>();
    for (const r of runs) if (!firsts.has(r.workflowName)) firsts.set(r.workflowName, r);
    const cols = [...firsts.values()].sort((a, b) => a.workflowName.localeCompare(b.workflowName));
    const out: PrJob[] = [];
    await Promise.all(cols.map(async (wf, column) => {
      const v = okJson<{ jobs?: GhJob[] }>(await run('gh', ['run', 'view', String(wf.databaseId), '-R', repo.repo, '--json', 'jobs']), 'gh');
      for (const j of v.jobs ?? []) out.push({ id: String(j.databaseId), name: j.name, column, columnName: wf.workflowName, status: jobStatus(j.status, j.conclusion), durationS: seconds(j.startedAt, j.completedAt) });
    }));
    out.sort((a, b) => a.column - b.column);
    return { jobs: out, runs: [...firsts.values()] };
  }

  async function files(repo: ForgeRepo, n: number): Promise<RawFile[]> {
    const out: RawFile[] = [];
    for (let page = 1; page <= 30; page++) {
      const batch = okJson<GhFile[]>(await api(repo, [`repos/${repo.path}/pulls/${n}/files?per_page=100&page=${page}`]), 'gh');
      out.push(...batch.map(rawFile));
      if (batch.length < 100) break;
    }
    return out;
  }
  /** What the pushes since the account's last review changed. Only when they follow that head one after the other: after a forced push
   *  or a merge of the target branch, GitHub's comparison would mix in work that is not the request's. */
  async function since(repo: ForgeRepo, from: string | undefined, head: string): Promise<PrDetail['sinceMe']> {
    if (!from || from === head || !SHA.test(from) || !SHA.test(head)) return undefined;
    try {
      const c = okJson<{ status?: string; total_commits?: number; commits?: Array<{ parents?: unknown[] }>; files?: GhFile[] }>(await api(repo, [`repos/${repo.path}/compare/${from}...${head}`]), 'gh');
      if (c.status !== 'ahead' || !c.files || c.files.length >= 300 || (c.commits?.length ?? 0) < (c.total_commits ?? Infinity) || c.commits!.some(x => (x.parents?.length ?? 1) > 1)) return undefined;
      return sinceOf(from, c.files.map(rawFile));
    } catch { return undefined; }
  }

  /** A request as the list's query reads it (LIST_NODE). `head`: its head repository's path, '' for a deleted fork. */
  function fromNode(repo: ForgeRepo, n: GqlPr, open: boolean, head: string, me?: string): ReadPr {
    const pr: GhPr = { ...n, reviewDecision: n.reviewDecision ?? undefined,
      reviewRequests: (n.reviewRequests?.nodes ?? []).flatMap(r => (r.requestedReviewer ? [r.requestedReviewer] : [])),
      latestReviews: (n.latestReviews?.nodes ?? []).map(r => ({ author: r.author ?? undefined, state: r.state })) };
    const threads = open ? (n.reviewThreads?.nodes ?? []).filter(x => !x.isResolved).length : 0;
    return core(repo, pr, threads, head, n.commits?.nodes[0]?.commit?.statusCheckRollup, n, me);
  }

  /** The hosts whose GitHub does not know NEWER. */
  const noNewer = new Set<string>();
  /** A read query's answer, asked again without NEWER where the host does not know them (gh exits 1, the errors on stdout). */
  async function ask<T extends { errors?: Array<{ message?: string }> }>(host: string, body: (state: boolean) => string): Promise<T> {
    const args = host === 'github.com' ? ['api', 'graphql', '--input', '-'] : ['api', '--hostname', host, 'graphql', '--input', '-'];
    const state = !noNewer.has(host);
    const r = await run('gh', args, { input: body(state) });
    if (state) {
      let errors: Array<{ message?: string }> | undefined;
      try { errors = (JSON.parse(r.stdout) as T).errors; } catch { errors = undefined; }
      if (errors?.length && missingFields(errors, new Set(NEWER))) {
        noNewer.add(host);
        log(`forge: ${host}: GitHub has no ${NEWER.join(' or ')}; pull requests read without`);
        return ask(host, body);
      }
    }
    return noErrors(okJson<T>(r, 'gh'));
  }

  return {
    async defaultBranch(repo) { return (await info(repo)).defaultBranch; },

    async mine(host, since, cut) {
      const j = await ask<{ data?: (Record<string, GqlSearch | null | undefined> & { viewer?: never }) | null; errors?: Array<{ message?: string }> }>(host, state => JSON.stringify(mineQuery(since, state)));
      const me = (j.data as { viewer?: { login?: string } } | null | undefined)?.viewer?.login;
      const found: Array<{ pr: ReadPr; repo: ForgeRepo; role: PrRole }> = [];
      MINE_SEARCHES.forEach((s, i) => {
        for (const k of [`o${i}`, `c${i}`]) {
          const conn = j.data?.[k];
          if (!conn) throw new ForgeError('error', `incomplete answer for ${host}`);
          if (conn.pageInfo?.hasNextPage) cut?.();
          if (conn.pageInfo?.hasNextPage) log(`forge: ${host}: more than ${MINE_PER_SEARCH} requests for ${s.q} (${k.startsWith('o') ? 'open' : 'closed'}), the oldest left out`);
          for (const n of conn.nodes) {
            const path = n.repository?.nameWithOwner;
            if (!path || !SAFE_PATH.test(path) || typeof n.number !== 'number') continue;
            const repo: ForgeRepo = { cli: 'gh', host, path, repo: host === 'github.com' ? path : `${host}/${path}` };
            found.push({ pr: fromNode(repo, n as GqlPr, n.state === 'OPEN', n.headRepository?.nameWithOwner ?? '', me), repo, role: s.role });
          }
        }
      });
      return mergeMine(found);
    },

    async hasCi(repo) {
      const branch = (await info(repo)).defaultBranch;
      const r = await api(repo, [`repos/${repo.path}/contents/.github/workflows${branch ? `?ref=${encodeURIComponent(branch)}` : ''}`]);
      if (notFound(r)) return false;
      const list = okJson<unknown>(r, 'gh');
      return Array.isArray(list) && list.some((f: { type?: string; name?: string }) => f?.type === 'file' && /\.ya?ml$/i.test(f.name ?? ''));
    },

    async list(repo, targets) {
      const names = [...new Set(targets.map(t => t.branch))];
      if (!names.length) return [];
      const nodes: GqlPr[] = [];
      let me: string | undefined;
      // Each branch name's pages, newest first, followed to the end: a request older than any first page is still found.
      let pending = names.map((b, i) => ({ i, b, after: null as string | null }));
      for (let page = 0; pending.length; page++) {
        if (page >= MAX_PAGES) throw new ForgeError('error', `incomplete list: more than ${MAX_PAGES * PER_BRANCH} pull requests for a followed branch name in ${repo.path}`);
        const fields = (state: boolean): string => pending.map(p => `b${p.i}: pullRequests(headRefName: $b${p.i}, first: ${PER_BRANCH}, after: $a${p.i}, orderBy: { field: UPDATED_AT, direction: DESC }) { pageInfo { hasNextPage endCursor } nodes { ${listNode(state)} } }`).join(' ');
        const query = (state: boolean): string => `query($o: String!, $r: String!, ${pending.map(p => `$b${p.i}: String!, $a${p.i}: String`).join(', ')}) { viewer { login } repository(owner: $o, name: $r) { ${fields(state)} } }`;
        const variables: Record<string, string | null> = { o: ownerOf(repo), r: nameOf(repo) };
        for (const p of pending) { variables[`b${p.i}`] = p.b; variables[`a${p.i}`] = p.after; }
        const j = await ask<{ data?: { viewer?: { login?: string }; repository?: Record<string, { pageInfo?: { hasNextPage: boolean; endCursor: string | null }; nodes: GqlPr[] } | null> | null }; errors?: Array<{ message?: string }> }>(
          repo.host, state => JSON.stringify({ query: query(state), variables }));
        me ??= j.data?.viewer?.login;
        const r = j.data?.repository;
        if (!r) throw new ForgeError('error', `${repo.path} not found`);
        const next: typeof pending = [];
        for (const p of pending) {
          const conn = r[`b${p.i}`];
          if (!conn) throw new ForgeError('error', `incomplete answer for ${repo.path}`);
          nodes.push(...conn.nodes);
          if (conn.pageInfo?.hasNextPage && conn.pageInfo.endCursor) next.push({ ...p, after: conn.pageInfo.endCursor });
        }
        pending = next;
      }
      const all = nodes.map(n => ({ n, number: n.number, branch: n.headRefName, head: n.headRepository?.nameWithOwner ?? '', open: n.state === 'OPEN', updatedAt: n.updatedAt }));
      const out: ReadPr[] = [];
      for (const t of targets) {
        const hit = pickFor(t, all);
        if (!hit) continue;
        if (!out.some(o => o.number === hit.n.number)) out.push(fromNode(repo, hit.n, hit.open, hit.head, me));
      }
      return out;
    },

    async detail(repo, n, opts) {
      const v = okJson<GhPrView>(await run('gh', ['pr', 'view', String(n), '-R', repo.repo, '--json', VIEW_FIELDS]), 'gh');
      const q = (state: boolean): string => `query($o: String!, $r: String!, $n: Int!) { viewer { login } repository(owner: $o, name: $r) { pullRequest(number: $n) { author { login } createdAt mergeable ${state ? NEWER.join(' ') : ''} ${TALK} viewerLatestReview { commit { oid } } mergeCommit { statusCheckRollup { state } } commits(last: 1) { nodes { commit { ${ROLLUP} } } } closingIssuesReferences(first: 20) { nodes { number } } reviewThreads(first: 100) { nodes { id isResolved path line originalLine comments(first: 50) { nodes { id author { login __typename } body createdAt diffHunk } } } }
        saidBy: comments(last: 100) { nodes { id author { __typename } } } reviewedBy: reviews(last: 100) { nodes { id author { __typename } } } } } }`;
      type Extra = Told & Pick<GqlPr, 'latestReviews' | 'commits'> & { viewerLatestReview?: { commit?: { oid?: string } | null } | null; mergeCommit?: { statusCheckRollup?: GqlRollup | null } | null; closingIssuesReferences?: { nodes: Array<{ number: number }> }; reviewThreads?: { nodes: GhThread[] }; saidBy?: { nodes: GhSaid[] }; reviewedBy?: { nodes: GhSaid[] } };
      const g = await ask<{ data?: { viewer?: { login?: string }; repository?: { pullRequest?: Extra | null } | null }; errors?: Array<{ message?: string }> }>(
        repo.host, state => JSON.stringify({ query: q(state), variables: { o: ownerOf(repo), r: nameOf(repo), n: Math.trunc(n) } }));
      const gp = g.data?.repository?.pullRequest;
      if (!gp) throw new ForgeError('error', `pull request ${n} not found in ${repo.path}`);
      const bots = new Set([...(gp.saidBy?.nodes ?? []), ...(gp.reviewedBy?.nodes ?? []), ...(gp.reviewThreads?.nodes ?? []).flatMap(t => t.comments.nodes)].filter(c => c.author?.__typename === 'Bot').map(c => c.id));
      const bot = (id: string): Pick<PrComment, 'bot'> => (bots.has(id) ? { bot: true } : {});
      const reviewThreads: PrThread[] = (gp?.reviewThreads?.nodes ?? []).filter(t => t.comments.nodes.length).map(t => ({
        id: t.id, resolvable: true, resolved: t.isResolved, file: t.path, line: t.line ?? t.originalLine ?? undefined, code: lastLine(t.comments.nodes[0]!.diffHunk),
        comments: t.comments.nodes.map(c => ({ id: c.id, author: c.author?.login ?? 'ghost', at: iso(c.createdAt), body: c.body, ...bot(c.id) }))
      }));
      const talk: PrThread[] = [
        ...(v.comments ?? []).map(c => ({ id: c.id, resolvable: false, resolved: false, comments: [{ id: c.id, author: c.author?.login ?? 'ghost', at: iso(c.createdAt), body: c.body, ...bot(c.id) }] })),
        ...(v.reviews ?? []).filter(r => r.body.trim()).map(r => ({ id: r.id, resolvable: false, resolved: false, comments: [{ id: r.id, author: r.author?.login ?? 'ghost', at: iso(r.submittedAt), body: r.body, ...bot(r.id) }] }))
      ].sort((a, b) => a.comments[0]!.at.localeCompare(b.comments[0]!.at));
      const head = v.headRepositoryOwner?.login && v.headRepository?.name ? `${v.headRepositoryOwner.login}/${v.headRepository.name}` : '';
      // The pipeline as the list reads it (GitHub's summary over every check), never from the first contexts of `pr view`.
      const latest = gp.latestReviews?.nodes.map(r => ({ author: r.author ?? undefined, state: r.state })) ?? v.latestReviews ?? [];
      const pr = core(repo, { ...v, latestReviews: latest }, reviewThreads.filter(t => !t.resolved).length, head, gp.commits?.nodes[0]?.commit?.statusCheckRollup, gp, g.data?.viewer?.login);
      const reviewers = new Map<string, PrReviewer['state']>();
      for (const r of latest) if (r.state === 'APPROVED' || r.state === 'CHANGES_REQUESTED') reviewers.set(r.author?.login ?? '?', r.state === 'APPROVED' ? 'approved' : 'changes');
      for (const r of v.reviewRequests ?? []) reviewers.set(reviewerName(r), 'pending');
      const mine = !!g.data?.viewer?.login && g.data.viewer.login === (gp as { author?: { login?: string } | null }).author?.login;
      const [{ jobs: js }, fs, inf, sinceMe] = await Promise.all([jobs(repo, v.headRefOid), files(repo, n), info(repo), mine ? undefined : since(repo, gp.viewerLatestReview?.commit?.oid, v.headRefOid)]);
      let log: ReadDetail['log'];
      if (opts.log !== undefined) {
        if (!JOB_ID.test(opts.log)) throw new ForgeRefusal('invalid', 'not a job id');
        log = { jobId: opts.log, text: logTail(ok(await api(repo, [`repos/${repo.path}/actions/jobs/${opts.log}/logs`]), 'gh')) };
      }
      return {
        pr, description: v.body ?? '', author: v.author?.login ?? 'ghost',
        reviewers: [...reviewers].map(([name, state]) => ({ name, state })),
        labels: (v.labels ?? []).map(l => l.name), issues: (gp?.closingIssuesReferences?.nodes ?? []).map(i => `#${i.number}`),
        jobs: js, ...(log ? { log } : {}), threads: [...reviewThreads, ...talk], files: withinBudget(fs), ...(sinceMe ? { sinceMe } : {}),
        commits: (v.commits ?? []).map(c => ({ sha: c.oid, title: c.messageHeadline, author: c.authors?.[0]?.login || c.authors?.[0]?.name || '?', at: iso(c.committedDate), ...(SHA.test(c.oid) ? { url: `https://${repo.host}/${repo.path}/commit/${c.oid}` } : {}) })),
        ...(pr.state === 'merged' && gp.mergeCommit?.statusCheckRollup ? { afterMerge: pipelineOf(gp.mergeCommit.statusCheckRollup) } : {}),
        mergeCommand: shellJoin('gh', mergeArgs(repo, n, inf.method, SHA.test(v.headRefOid) ? v.headRefOid : '<head>')),
        mergeBlockers: mergeBlockersOf(pr), verdicts: githubVerdicts(v.state === 'OPEN', mine)
      };
    },

    async file(repo, n, path) {
      const f = (await files(repo, Math.trunc(n))).find(x => x.path === path);
      if (!f) throw new ForgeRefusal('invalid', 'not a file of this pull request');
      // Too long for GitHub's list: taken from the whole diff.
      return patchOr(f.patch ?? (f.cut ? patchIn(ok(await run('gh', ['pr', 'diff', String(Math.trunc(n)), '-R', repo.repo, '--color', 'never']), 'gh'), path) : undefined));
    },

    async act(repo, pr, action) {
      const n = String(Math.trunc(pr.number));
      const runGh = async (args: string[], input?: string, shown?: string[]): Promise<{ command: string }> => {
        ok(await run('gh', args, { input }), 'gh');
        return { command: shellJoin('gh', shown ?? args) };
      };
      const graphql = async (query: string, variables: Record<string, string>, label: string): Promise<{ command: string }> => {
        const args = repo.host === 'github.com' ? ['api', 'graphql', '--input', '-'] : ['api', '--hostname', repo.host, 'graphql', '--input', '-'];
        const r = await run('gh', args, { input: JSON.stringify({ query, variables }) });
        const j = okJson<{ errors?: Array<{ message?: string }> }>(r, 'gh');
        if (j.errors?.length) throw new ForgeError('error', j.errors.map(e => e.message ?? '').join('; ').slice(0, 400));
        return { command: `${shellJoin('gh', args)}  # ${label}` };
      };
      // A review thread id is a global node id: the mutation would act on any thread the machine's account can reach.
      // Only one of this pull request's threads, in this repository, is acted on (the GitLab path binds it already).
      const ownThread = async (threadId: string): Promise<void> => {
        if (!THREAD_ID.test(threadId)) throw new ForgeRefusal('invalid', 'not a thread id');
        const args = repo.host === 'github.com' ? ['api', 'graphql', '--input', '-'] : ['api', '--hostname', repo.host, 'graphql', '--input', '-'];
        const query = 'query($t: ID!) { node(id: $t) { ... on PullRequestReviewThread { pullRequest { number repository { nameWithOwner } } } } }';
        const j = okJson<{ data?: { node?: { pullRequest?: { number?: number; repository?: { nameWithOwner?: string } } } | null } }>(
          await run('gh', args, { input: JSON.stringify({ query, variables: { t: threadId } }) }), 'gh');
        const of = j.data?.node?.pullRequest;
        if (!of || of.number !== pr.number || of.repository?.nameWithOwner?.toLowerCase() !== repo.path.toLowerCase()) {
          throw new ForgeRefusal('invalid', 'not a thread of this pull request');
        }
      };
      switch (action.kind) {
        case 'comment': return runGh(['pr', 'comment', n, '-R', repo.repo, '--body-file', '-'], action.body);
        case 'reply':
          await ownThread(action.threadId);
          return graphql('mutation($t: ID!, $b: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $t, body: $b }) { comment { id } } }', { t: action.threadId, b: action.body }, 'addPullRequestReviewThreadReply');
        case 'resolve':
          await ownThread(action.threadId);
          return graphql('mutation($t: ID!) { resolveReviewThread(input: { threadId: $t }) { thread { id } } }', { t: action.threadId }, 'resolveReviewThread');
        case 'rerun': {
          const { runs } = await jobs(repo, pr.headSha);
          const failed = runs.filter(r => r.status === 'completed' && jobStatus(r.status, r.conclusion) === 'fail');
          if (!failed.length) throw new ForgeRefusal('not_offered', 'no failed run on the head commit');
          const cmds: string[] = [];
          for (const r of failed) cmds.push((await runGh(['run', 'rerun', String(r.databaseId), '-R', repo.repo, '--failed'])).command);
          return { command: cmds.join(' && ') };
        }
        case 'merge': {
          if (!SHA.test(action.headSha)) throw new ForgeRefusal('invalid', 'not a commit');
          return runGh(mergeArgs(repo, pr.number, (await info(repo)).method, action.headSha));
        }
      }
    }
  };
}

/** The merge (R5): the repository's default method, the branch kept, and only if the head is still the one the person saw. */
function mergeArgs(repo: ForgeRepo, n: number, method: RepoInfo['method'], headSha: string): string[] {
  return ['pr', 'merge', String(Math.trunc(n)), '-R', repo.repo, `--${method}`, '--match-head-commit', headSha];
}

export type { MinePr, PrCore };
