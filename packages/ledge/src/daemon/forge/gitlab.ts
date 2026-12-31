import { gitlabVerdicts } from './gitlab-review.js';
import { prIdOf, type PipeStatus, type PrRole, type PrDetail, type PrJob, type PrReviewer, type PrState, type PrThread } from '@ledge/protocol';
import { logTail, SAFE_PATH, type ForgeRepo, type ForgeRun } from './run.js';
import { log } from '../../log.js';
import { blockersOf, given as present, lastCommentOf, mergeBlockersOf, mergeMine, missingFields, stageOf, ForgeError, pickFor, ForgeRefusal, iso, JOB_ID, notFound, ok, okJson, patchIn, patchOr, SHA, shellJoin, sinceOf, THREAD_ID, withinBudget, type ForgeReader, type MinePr, type PrCore, type RawFile, type ReadDetail, type ReadPr } from './types.js';

/**
 * GitLab merge requests through `glab api` (REST v4, R3): `glab mr list` of glab 1.36 has no JSON output. `glab api` exits 0 on
 * an HTTP error, which `classify` reads in stderr (Task 0). A body goes as JSON on standard input (`--input -`), always with an
 * explicit `--method` (an input turns a GET into a POST).
 */

interface GlUser { username?: string }
interface GlMr {
  iid: number; title: string; web_url: string; state: string; draft?: boolean; work_in_progress?: boolean;
  source_branch: string; target_branch: string; sha: string; merge_commit_sha?: string | null; squash_commit_sha?: string | null; updated_at: string; reviewers?: GlUser[]; author?: GlUser;
  description?: string | null; labels?: string[]; detailed_merge_status?: string;
  head_pipeline?: { id: number; project_id?: number; status: string; finished_at?: string | null } | null;
  project_id?: number; source_project_id?: number; created_at?: string; has_conflicts?: boolean; user_notes_count?: number;
}
/** The list's query (R1, review of d266f114): the merge requests of the followed branch names only, with their source project. */
const listQuery = (without: ReadonlySet<string>): string => `query($p: ID!, $b: [String!], $a: String) { currentUser { username } project(fullPath: $p) { mergeRequests(sourceBranches: $b, first: 100, after: $a, sort: UPDATED_DESC) { pageInfo { hasNextPage endCursor } nodes { iid state sourceBranch updatedAt sourceProject { fullPath } ${reviewersField(without)} ${pipelineField(without)} } } } }`;
/** The pages are followed to the end (review of 190032f7); past this many, the list is reported incomplete rather than cut silently. */
const MAX_PAGES = 20;
interface GlListNode extends GlTold { iid: string; state: string; sourceBranch: string; updatedAt: string; sourceProject?: { fullPath: string } | null }
interface GlApprovals { approved?: boolean; approvals_required?: number; approvals_left?: number; approved_by?: Array<{ user?: GlUser }>; user_can_approve?: boolean; user_has_approved?: boolean }
interface GlNote { id: number; type?: string | null; body: string; author?: GlUser; created_at: string; system?: boolean; resolvable?: boolean; resolved?: boolean;
  position?: { new_path?: string; old_path?: string; new_line?: number | null; old_line?: number | null; head_sha?: string } | null }
interface GlDiscussion { id: string; individual_note?: boolean; notes: GlNote[] }
interface GlDiff { new_path: string; old_path: string; diff: string; new_file?: boolean; renamed_file?: boolean; deleted_file?: boolean; collapsed?: boolean | null; too_large?: boolean | null }
/** A binary file's « diff » is one sentence, never a hunk; a file GitLab folded or found too large has none, nor its lines counted. */
const rawFile = (d: GlDiff): RawFile => ({ path: d.new_path, from: d.renamed_file ? d.old_path : undefined, change: d.new_file ? 'added' : d.deleted_file ? 'removed' : d.renamed_file ? 'renamed' : undefined,
  ...counts(d.diff), patch: d.diff.startsWith('@@') ? d.diff : undefined, cut: !d.diff && !!(d.collapsed || d.too_large) });
interface GlVersion { head_commit_sha: string; base_commit_sha: string; created_at: string }
interface GlJob { id: number; name: string; stage: string; status: string; allow_failure?: boolean; duration?: number | null; failure_reason?: string | null; finished_at?: string | null }

/**
 * The account's own merge requests (issue #3), on every project of the host: `currentUser`'s authored, assigned and review-requested
 * ones, open whatever their age (`o`) and any state updated since a date (`c`, its open ones dropped). One GraphQL query per role:
 * gitlab.com refuses a query over a complexity of 250, and the three roles' four lists in one weigh about 490 (checked 2026-11-17).
 */
const MINE_LISTS: ReadonlyArray<{ role: PrRole; field: string }> = [
  { role: 'author', field: 'authoredMergeRequests' }, { role: 'assignee', field: 'assignedMergeRequests' }, { role: 'reviewer', field: 'reviewRequestedMergeRequests' }
];
/** The most merge requests each list gives (GitLab's page maximum); past it, the oldest are left out and the log says so. */
export const MINE_PER_LIST = 100;
const MINE_FIELDS: readonly string[] = [
  'iid', 'title', 'state', 'draft', 'webUrl', 'sourceBranch', 'targetBranch', 'diffHeadSha', 'updatedAt', 'detailedMergeStatus', 'approved', 'approvalsLeft',
  'approvalsRequired', 'approvedBy { nodes { username } }', 'resolvableDiscussionsCount', 'resolvedDiscussionsCount', 'project { fullPath }', 'sourceProject { fullPath }',
  'author { username }', 'createdAt', 'userNotesCount'
];
/** Who was asked to review it, with each one's answer. */
const reviewersField = (without: ReadonlySet<string>): string => `reviewers { nodes { username${without.has('mergeRequestInteraction') || without.has('reviewState') ? '' : ' mergeRequestInteraction { reviewState }'} } }`;
/** The pipeline: its stages in their order, when it ended, and the first jobs that failed, not run again since. */
const pipelineField = (without: ReadonlySet<string>): string => `headPipeline { ${['status', 'finishedAt', 'stages { nodes { status } }',
  `jobs(statuses: [FAILED], retried: false, first: 5) { nodes { name allowFailure${without.has('failureMessage') ? '' : ' failureMessage'} } }`].filter(f => !without.has(fieldName(f))).join(' ')} }`;
/** The last comment left by someone, GitLab's own notes aside. */
const NOTES_FIELD = 'notes(filter: ONLY_COMMENTS, last: 1) { nodes { author { username } createdAt body } }';
/**
 * The fields an older GitLab may not have (#11: `resolvableDiscussionsCount` and `resolvedDiscussionsCount` on a self-hosted one): the
 * query goes again without them, the request read with what is left (no open threads counted, no approvals asked). Any other missing
 * field is an error.
 */
const HEAVY = ['notes', 'stages', 'jobs', 'finishedAt', 'mergeRequestInteraction'] as const;
export const MINE_OPTIONAL: ReadonlySet<string> = new Set([...HEAVY, 'conflicts', 'reviewState', 'failureMessage', 'detailedMergeStatus', 'approved', 'approvalsLeft', 'approvalsRequired', 'resolvableDiscussionsCount', 'resolvedDiscussionsCount', 'userNotesCount']);
const fieldName = (f: string): string => f.split(/[\s{(]/, 1)[0]!;
export const mineQuery = (field: string, without: ReadonlySet<string> = new Set()): string => {
  const base = MINE_FIELDS.filter(f => !without.has(fieldName(f))).join(' ');
  // The merged and closed ones show neither reviews, comments nor stages: asking for them there would pass gitlab.com's limit.
  const node = [base, ...['conflicts', NOTES_FIELD].filter(f => !without.has(fieldName(f))), reviewersField(without), pipelineField(without)].join(' ');
  const closed = `${base} reviewers { nodes { username } } headPipeline { status }`;
  return `query($since: Time) { currentUser { username ${[
    `o: ${field}(state: opened, first: ${MINE_PER_LIST}, sort: UPDATED_DESC) { pageInfo { hasNextPage } nodes { ${node} } }`,
    `c: ${field}(updatedAfter: $since, first: ${MINE_PER_LIST}, sort: UPDATED_DESC) { pageInfo { hasNextPage } nodes { ${closed} } }`
  ].join(' ')} } }`;
};
/**
 * The optional fields a GraphQL answer says this GitLab does not have, or null when an error is anything else. A query over the
 * server's complexity limit goes without its costly fields.
 */
export function missingOptional(errors: ReadonlyArray<{ message?: string }>): string[] | null {
  if (errors.some(e => /exceeds max complexity/.test(e.message ?? ''))) return [...HEAVY];
  return missingFields(errors, MINE_OPTIONAL);
}
/** What both GraphQL lists tell of a request's reviewers and pipeline. */
interface GlTold {
  reviewers?: { nodes: Array<GlUser & { mergeRequestInteraction?: { reviewState?: string | null } | null }> } | null;
  headPipeline?: { status?: string | null; finishedAt?: string | null; stages?: { nodes: Array<{ status?: string | null }> } | null; jobs?: { nodes: Array<{ name?: string | null; allowFailure?: boolean | null; failureMessage?: string | null }> } | null } | null;
}
type Told = Pick<PrCore, 'stages' | 'failed' | 'pipelineEndedAt' | 'changesBy'>;
/**
 * Why a job failed when GitLab itself says it is not the code's doing: no runner took it, or its system failed. By its code (REST), or
 * by the sentence GraphQL gives for that code. Anything unclear is an ordinary failure, whose log says more.
 */
const NO_RUNNER = new Set(['no_matching_runner', 'stuck_pending_no_matching_runners', 'stuck_pending_no_active_runners']);
const SYSTEM = new Set(['runner_system_failure', 'api_failure', 'scheduler_failure', 'data_integrity_failure', 'server_failure']);
export const infraOf = (why: string | null | undefined): 'runner' | 'system' | undefined =>
  (!why ? undefined : NO_RUNNER.has(why) || /no (?:matching|active) runners?\b/i.test(why) ? 'runner'
    : SYSTEM.has(why) || /runner system failure|\bAPI failure|scheduler failed|structural integrity/i.test(why) ? 'system' : undefined);
const failedJob = (name: string, why: string | null | undefined): PrCore['failed'] => present({ job: name, infra: infraOf(why) });
function toldOf(n: GlTold): Told {
  const p = n.headPipeline, status = glStatus(p?.status?.toLowerCase());
  const job = status === 'fail' ? p?.jobs?.nodes.find(j => !j.allowFailure) : undefined;
  const asked = n.reviewers?.nodes.filter(r => r.mergeRequestInteraction?.reviewState?.toUpperCase() === 'REQUESTED_CHANGES').map(r => r.username ?? '?');
  return present<Told>({ stages: p?.stages?.nodes.length ? p.stages.nodes.map(s => glStatus(s.status?.toLowerCase())) : undefined,
    pipelineEndedAt: p?.finishedAt ? iso(p.finishedAt) : undefined, failed: job?.name ? failedJob(job.name, job.failureMessage) : undefined, changesBy: asked });
}
/** GitLab's merge statuses that say nothing yet, and those Ledge tells by itself (draft, approvals, changes, conflict, pipeline). */
const UNSETTLED = new Set(['checking', 'unchecked', 'preparing', 'approvals_syncing']);
const MODELLED = new Set(['mergeable', 'not_open', 'draft_status', 'conflict', 'not_approved', 'requested_changes', 'ci_must_pass', 'ci_still_running']);
/** What GitLab says of merging an open request: a conflict, or a reason of its own; nothing while it still works it out. */
function mergeSaid(open: boolean, conflicts: boolean | null | undefined, status: string | null | undefined): Pick<PrCore, 'conflict' | 'blocked'> {
  if (!open) return {};
  const st = (status ?? '').toLowerCase();
  const conflict = conflicts || st === 'conflict' ? true : conflicts === false && !UNSETTLED.has(st) ? false : undefined;
  return present({ conflict, blocked: st && !conflict && !UNSETTLED.has(st) && !MODELLED.has(st) ? st : undefined });
}
/**
 * Whether an approval the project demands is missing. One that demands none has none missing, though GitLab says it is not « approved ».
 * A GitLab that tells no number (Community) means by « approved » only that someone did: its merge status alone says one is demanded.
 */
const approvalMissing = (required: number | null | undefined, approved: boolean | null | undefined, left: number | null | undefined, status: string | null | undefined): boolean =>
  (typeof required === 'number' ? required > 0 && (approved === false || (left ?? 0) > 0) : (left ?? 0) > 0 || status?.toLowerCase() === 'not_approved');
interface GlMineNode extends GlTold {
  iid: string; title: string; state: string; draft?: boolean; webUrl: string; sourceBranch: string; targetBranch: string; diffHeadSha?: string | null; updatedAt: string;
  detailedMergeStatus?: string | null; approved?: boolean | null; approvalsLeft?: number | null; approvalsRequired?: number | null;
  approvedBy?: { nodes: GlUser[] } | null; resolvableDiscussionsCount?: number | null; resolvedDiscussionsCount?: number | null;
  project?: { fullPath: string } | null; sourceProject?: { fullPath: string } | null;
  author?: GlUser | null; createdAt?: string | null; userNotesCount?: number | null; conflicts?: boolean | null; notes?: { nodes: Array<{ author?: GlUser | null; createdAt?: string; body?: string }> } | null;
}
/** A merge request as the mine query reads it, as `read` would give it from the REST answers. `me`: the account's own name there. */
export function fromMineNode(host: string, n: GlMineNode, me?: string): { pr: ReadPr; repo: ForgeRepo } | null {
  const path = n.project?.fullPath, iid = Number(n.iid);
  if (!path || !SAFE_PATH.test(path) || !Number.isInteger(iid) || iid <= 0) return null;
  const repo: ForgeRepo = { cli: 'glab', host, path, repo: `https://${host}/${path}` };
  const open = n.state === 'opened';
  const required = n.approvalsRequired ?? undefined;
  const state: PrState = n.state === 'merged' ? 'merged' : open ? (n.draft ? 'draft' : (n.reviewers?.nodes.length ?? 0) > 0 && n.approved !== true ? 'review' : 'open') : 'closed';
  return { repo, pr: withReview({
    id: prIdOf(host, path, iid), forge: 'gitlab', host, repo: path, number: iid, ref: `!${iid}`, url: n.webUrl, title: n.title, state,
    branch: n.sourceBranch, target: n.targetBranch, headSha: n.diffHeadSha ?? '', pipeline: glStatus(n.headPipeline?.status?.toLowerCase()),
    openThreads: open ? Math.max(0, (n.resolvableDiscussionsCount ?? 0) - (n.resolvedDiscussionsCount ?? 0)) : 0,
    updatedAt: iso(n.updatedAt), head: n.sourceProject?.fullPath ?? '',
    author: n.author?.username, me, createdAt: n.createdAt ? iso(n.createdAt) : undefined,
    comments: n.userNotesCount ?? undefined,
    lastComment: lastCommentOf((n.notes?.nodes ?? []).map(c => ({ author: c.author?.username, at: c.createdAt, body: c.body })))
  }, { approvedBy: (n.approvedBy?.nodes ?? []).map(u => u.username ?? '?'), required, missing: open && approvalMissing(required, n.approved, n.approvalsLeft, n.detailedMergeStatus), left: n.approvalsLeft,
    asked: (n.reviewers?.nodes ?? []).map(u => u.username ?? '?'), status: n.detailedMergeStatus, conflicts: n.conflicts, told: toldOf(n) }) };
}
/** Adds to a request who reviewed it and what stops its merge, the same rule for both ways it is read. */
function withReview(pr: Omit<ReadPr, 'approvals' | 'mergeable' | 'blockers'>, r: { approvedBy: string[]; required?: number; missing: boolean; left?: number | null; asked: string[]; status?: string | null; conflicts?: boolean | null; told: Told }): ReadPr {
  const open = pr.state !== 'merged' && pr.state !== 'closed';
  const said = mergeSaid(open, r.conflicts, r.status);
  const given = r.approvedBy.length;
  // A rule may still wait for one of its own people when the number is reached: what is demanded is then more than that number.
  const approvals = present({ given, required: r.missing && r.required !== undefined ? Math.max(r.required, given + Math.max(1, r.left ?? 0)) : r.required });
  const changesRequested = (r.status ?? '').toLowerCase() === 'requested_changes' || (r.told.changesBy?.length ?? 0) > 0;
  const blockers = blockersOf({ state: pr.state, approvals, changesRequested, approvalsMissing: r.missing, ...said });
  return present<ReadPr>({ ...pr, ...r.told, ...said, approvals, mergeable: blockers.length === 0, blockers, approvedBy: r.approvedBy, reviewers: r.asked.filter(n => !r.approvedBy.includes(n)) });
}

/** GitLab's statuses for the pipeline and its jobs (Task 4). */
export function glStatus(s: string | undefined | null): PipeStatus {
  switch (s) {
    case 'success': return 'ok';
    case 'running': return 'run';
    case 'pending': case 'created': case 'waiting_for_resource': case 'preparing': case 'scheduled': case 'manual': case 'waiting_for_callback': return 'wait';
    case 'failed': return 'fail';
    case 'canceled': case 'canceling': case 'skipped': return 'skip';
    default: return 'none';
  }
}

/** The text of the diff line a comment is on: the new line (or the old one for a removed line), with its +/-/space prefix. */
export function diffLine(diff: string, newLine?: number | null, oldLine?: number | null): string | undefined {
  let o = 0, n = 0;
  for (const l of diff.split('\n')) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) { o = Number(h[1]); n = Number(h[2]); continue; }
    if (l.startsWith('\\')) continue;
    const c = l[0];
    if (c === '+') { if (newLine && n === newLine) return l; n++; }
    else if (c === '-') { if (!newLine && oldLine && o === oldLine) return l; o++; }
    else { if ((newLine && n === newLine) || (!newLine && oldLine && o === oldLine)) return l; o++; n++; }
  }
  return undefined;
}

/** A diff's added and removed lines. */
function counts(diff: string): { added: number; removed: number } {
  let added = 0, removed = 0;
  for (const l of diff.split('\n')) { if (l.startsWith('+') && !l.startsWith('+++')) added++; else if (l.startsWith('-') && !l.startsWith('---')) removed++; }
  return { added, removed };
}

const notesOf = (d: GlDiscussion): GlNote[] => d.notes.filter(n => !n.system);
/** When the account last read the request: its last comment, or its approval, which GitLab notes itself. */
function lastPass(all: readonly GlDiscussion[], me: string): string | undefined {
  return all.flatMap(d => d.notes).filter(n => n.author?.username === me && (!n.system || /^approved this merge request/.test(n.body))).map(n => iso(n.created_at)).sort().at(-1);
}
/** A discussion still open: one of its notes can be resolved and is not. */
const isOpen = (d: GlDiscussion): boolean => notesOf(d).some(n => n.resolvable && !n.resolved);

export function gitlabReader(run: ForgeRun): ForgeReader {
  const project = (repo: ForgeRepo): string => `projects/${encodeURIComponent(repo.path)}`;
  const get = (repo: ForgeRepo, path: string) => run('glab', ['api', '--hostname', repo.host, path]);
  const getJson = async <T>(repo: ForgeRepo, path: string): Promise<T> => okJson<T>(await get(repo, path), 'glab');
  /** Every page of a list, 100 at a time, up to `max` pages. */
  async function pages<T>(repo: ForgeRepo, path: string, max = 10): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= max; page++) {
      const batch = await getJson<T[]>(repo, `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) break;
    }
    return out;
  }
  const defaults = new Map<string, Promise<string | null>>();
  /** Per host, the optional fields its GitLab does not have, or refuses for their cost (#11). */
  const mineWithout = new Map<string, Set<string>>();

  const projectPaths = new Map<number, Promise<string>>();
  /** The path of the project a merge request comes from: the listed one's, or a fork's (read once). */
  function sourcePath(repo: ForgeRepo, mr: GlMr): Promise<string> {
    const id = mr.source_project_id;
    if (!id || id === mr.project_id) return Promise.resolve(repo.path);
    let p = projectPaths.get(id);
    if (!p) {
      p = getJson<{ path_with_namespace?: string }>(repo, `projects/${Math.trunc(id)}`).then(j => j.path_with_namespace ?? '');
      p.catch(() => projectPaths.delete(id));
      projectPaths.set(id, p);
    }
    return p;
  }

  /** What the pushes since that date changed. Only when the request still starts from the same commit of its target branch: after a
   *  rebase or a merge of it, the comparison would mix in work that is not the request's. */
  async function since(repo: ForgeRepo, base: string, at: string | undefined, head: string): Promise<PrDetail['sinceMe']> {
    if (!at || !SHA.test(head)) return undefined;
    try {
      const versions = (await pages<GlVersion>(repo, `${base}/versions`)).sort((a, b) => iso(b.created_at).localeCompare(iso(a.created_at)));
      const now = versions.find(v => v.head_commit_sha === head), then = versions.find(v => iso(v.created_at) <= at);
      if (!now || !then || then.head_commit_sha === head || then.base_commit_sha !== now.base_commit_sha || !SHA.test(then.head_commit_sha)) return undefined;
      const c = await getJson<{ diffs?: GlDiff[]; compare_timeout?: boolean }>(repo, `${project(repo)}/repository/compare?from=${then.head_commit_sha}&to=${head}&straight=true`);
      return c.compare_timeout ? undefined : sinceOf(then.head_commit_sha, (c.diffs ?? []).map(rawFile));
    } catch { return undefined; }
  }

  type Read = { mr: GlMr; approvals: GlApprovals; discussions: GlDiscussion[]; pr(told: Told, me?: string): ReadPr };
  async function read(repo: ForgeRepo, m: GlMr, open: boolean, knownHead?: string): Promise<Read> {
    const base = `${project(repo)}/merge_requests/${Math.trunc(m.iid)}`;
    const [mr, approvals, discussions] = await Promise.all([
      getJson<GlMr>(repo, base),
      open ? getJson<GlApprovals>(repo, `${base}/approvals`) : Promise.resolve({} as GlApprovals),
      open ? pages<GlDiscussion>(repo, `${base}/discussions`) : Promise.resolve([] as GlDiscussion[])
    ]);
    const head = knownHead ?? await sourcePath(repo, mr);
    const required = approvals.approvals_required;
    const draft = mr.draft ?? mr.work_in_progress ?? false;
    const state: PrState = mr.state === 'merged' ? 'merged' : mr.state === 'opened' ? (draft ? 'draft' : (mr.reviewers?.length ?? 0) > 0 && approvals.approved !== true ? 'review' : 'open') : 'closed';
    return { mr, approvals, discussions, pr: (told, me) => withReview({
      id: prIdOf(repo.host, repo.path, mr.iid), forge: 'gitlab', host: repo.host, repo: repo.path, number: mr.iid, ref: `!${mr.iid}`,
      url: mr.web_url, title: mr.title, state, branch: mr.source_branch, target: mr.target_branch, headSha: mr.sha,
      pipeline: glStatus(mr.head_pipeline?.status), openThreads: discussions.filter(isOpen).length, updatedAt: iso(mr.updated_at), head,
      author: mr.author?.username, me, createdAt: mr.created_at ? iso(mr.created_at) : undefined,
      comments: mr.user_notes_count,
      lastComment: lastCommentOf(discussions.flatMap(notesOf).map(n => ({ author: n.author?.username, at: n.created_at, body: n.body })))
    }, { approvedBy: (approvals.approved_by ?? []).map(a => a.user?.username ?? '?'), required, missing: approvalMissing(required, approvals.approved, approvals.approvals_left, mr.detailed_merge_status), left: approvals.approvals_left,
      asked: (mr.reviewers ?? []).map(u => u.username ?? '?'), status: mr.detailed_merge_status, conflicts: mr.has_conflicts, told }) };
  }

  /**
   * A read query's answer. An older GitLab without some optional fields is asked again without them, remembered for its host (#11).
   * glab exits 1 on GraphQL errors, the answer still on stdout (review of 9caacc2a): read there before the run counts as failed.
   */
  async function ask<T extends { errors?: Array<{ message?: string }> }>(host: string, body: (without: ReadonlySet<string>) => { query: string; variables: Record<string, unknown> }): Promise<T> {
    for (;;) {
      const without = mineWithout.get(host) ?? new Set<string>();
      const r = await run('glab', ['api', '--hostname', host, '--method', 'POST', '-H', 'Content-Type: application/json', 'graphql', '--input', '-'], { input: JSON.stringify(body(without)) });
      let errs: Array<{ message?: string }> | undefined;
      try { errs = (JSON.parse(r.stdout) as T).errors; } catch { errs = undefined; }
      const missing = errs?.length ? missingOptional(errs) : null;
      if (missing && missing.some(f => !without.has(f))) {
        mineWithout.set(host, new Set([...(mineWithout.get(host) ?? []), ...missing]));
        log(`forge: ${host}: GitLab gives no ${missing.join(', ')}; merge requests read without`);
        continue;
      }
      return okJson<T>(r, 'glab');
    }
  }

  /** A JSON body on standard input, with an explicit method. */
  async function send(repo: ForgeRepo, method: 'POST' | 'PUT', path: string, body?: Record<string, unknown>): Promise<{ command: string }> {
    const args = ['api', '--hostname', repo.host, '--method', method, path, ...(body ? ['-H', 'Content-Type: application/json', '--input', '-'] : [])];
    ok(await run('glab', args, body ? { input: JSON.stringify(body) } : {}), 'glab');
    return { command: shellJoin('glab', args) };
  }
  const mergePath = (repo: ForgeRepo, iid: number): string => `${project(repo)}/merge_requests/${Math.trunc(iid)}/merge`;

  return {
    async mine(host, since, cut) {
      const found: Array<{ pr: ReadPr; repo: ForgeRepo; role: PrRole }> = [];
      type MineList = { pageInfo?: { hasNextPage: boolean }; nodes: GlMineNode[] } | null;
      type MineAnswer = { data?: { currentUser?: { username?: string; o?: MineList; c?: MineList } | null } | null; errors?: Array<{ message?: string }> };
      // Every role read, or none: one failed query fails the host's read (its last list is kept), never a list missing a role.
      await Promise.all(MINE_LISTS.map(async l => {
        const j = await ask<MineAnswer>(host, without => ({ query: mineQuery(l.field, without), variables: { since } }));
        if (j.errors?.length) throw new ForgeError('error', j.errors.map(e => e.message ?? '').join('; ').slice(0, 400) || 'GitLab answered with errors');
        const user = j.data?.currentUser;
        if (!user) throw new ForgeError('unauthenticated', `glab is not signed in to ${host}`);
        for (const k of ['o', 'c'] as const) {
          const conn = user[k];
          if (!conn) throw new ForgeError('error', `incomplete answer for ${host}`);
          if (conn.pageInfo?.hasNextPage) cut?.();
          if (conn.pageInfo?.hasNextPage) log(`forge: ${host}: more than ${MINE_PER_LIST} merge requests in ${l.field} (${k === 'o' ? 'open' : 'recent'}), the oldest left out`);
          for (const n of conn.nodes) {
            // The recent list's open ones are the open list's (and an open one past its first page must not come back through it).
            if (k === 'c' && n.state === 'opened') continue;
            const m = fromMineNode(host, n, user.username);
            if (m) found.push({ ...m, role: l.role });
          }
        }
      }));
      return mergeMine(found);
    },

    defaultBranch(repo) {
      let p = defaults.get(repo.repo);
      if (!p) {
        p = getJson<{ default_branch?: string }>(repo, project(repo)).then(j => j.default_branch ?? null);
        p.catch(() => defaults.delete(repo.repo));
        defaults.set(repo.repo, p);
      }
      return p;
    },

    async hasCi(repo) {
      const p = await getJson<{ default_branch?: string | null; ci_config_path?: string | null; auto_devops_enabled?: boolean | null }>(repo, project(repo));
      // Auto DevOps runs pipelines without any file in the repository (it can be on by default for the whole instance).
      if (p.ci_config_path || p.auto_devops_enabled) return true;
      if (!p.default_branch) return false;
      const r = await get(repo, `${project(repo)}/repository/files/.gitlab-ci.yml?ref=${encodeURIComponent(p.default_branch)}`);
      if (notFound(r)) return false;
      ok(r, 'glab');
      return true;
    },

    async list(repo, targets) {
      const names = [...new Set(targets.map(t => t.branch))];
      if (!names.length) return [];
      // The branch names go as GraphQL variables on standard input; `--method POST` is needed for glab to send that body.
      const nodes: GlListNode[] = [];
      let after: string | null = null, me: string | undefined;
      for (let page = 0; ; page++) {
        if (page >= MAX_PAGES) throw new ForgeError('error', `incomplete list: more than ${MAX_PAGES * 100} merge requests for the followed branches of ${repo.path}`);
        const j = await ask<{ data?: { currentUser?: GlUser | null; project?: { mergeRequests?: { pageInfo?: { hasNextPage: boolean; endCursor: string | null }; nodes: GlListNode[] } | null } | null }; errors?: Array<{ message?: string }> }>(repo.host, without => ({ query: listQuery(without), variables: { p: repo.path, b: names, a: after } }));
        // An answer with errors is refused whole, even with data (a field left null by an error is never « nothing »).
        if (j.errors?.length) throw new ForgeError('error', j.errors.map(e => e.message ?? '').join('; ').slice(0, 400) || 'GitLab answered with errors');
        if (!j.data?.project) throw new ForgeError('error', `${repo.host}/${repo.path} not found`);
        const conn = j.data.project.mergeRequests;
        if (!conn) throw new ForgeError('error', `incomplete answer for ${repo.host}/${repo.path}`);
        me ??= j.data.currentUser?.username;
        nodes.push(...conn.nodes);
        if (!conn.pageInfo?.hasNextPage || !conn.pageInfo.endCursor) break;
        after = conn.pageInfo.endCursor;
      }
      const all = nodes.map(n => ({ n, iid: Number(n.iid), number: Number(n.iid), branch: n.sourceBranch, head: n.sourceProject?.fullPath ?? '', open: n.state === 'opened', updatedAt: n.updatedAt }));
      const chosen = new Map<number, (typeof all)[number]>();
      for (const t of targets) { const hit = pickFor(t, all); if (hit && Number.isInteger(hit.iid) && hit.iid > 0) chosen.set(hit.iid, hit); }
      return Promise.all([...chosen.values()].map(async m => (await read(repo, { iid: m.iid } as GlMr, m.open, m.head)).pr(m.open ? toldOf(m.n) : {}, me)));
    },

    async detail(repo, iid, opts) {
      const base = `${project(repo)}/merge_requests/${Math.trunc(iid)}`;
      const { pr: prWith, mr, approvals, discussions } = await read(repo, { iid } as GlMr, true);
      const pipeProject = mr.head_pipeline ? `projects/${Math.trunc(mr.head_pipeline.project_id ?? 0) || encodeURIComponent(repo.path)}` : null;
      // What the merge put on the target branch: its own commit, or the head itself for a fast-forward.
      const landed = mr.state === 'merged' ? mr.merge_commit_sha || mr.squash_commit_sha || mr.sha : '';
      const [diffs, commits, closes, reviewers, rawJobs, after, sinceMe] = await Promise.all([
        pages<GlDiff>(repo, `${base}/diffs`, 30),
        pages<{ id: string; title: string; author_name?: string; committed_date?: string; created_at?: string }>(repo, `${base}/commits`),
        getJson<Array<{ iid: number }>>(repo, `${base}/closes_issues`),
        getJson<Array<{ user?: GlUser; state?: string }>>(repo, `${base}/reviewers`).catch(() => [] as Array<{ user?: GlUser; state?: string }>),
        mr.head_pipeline && pipeProject ? pages<GlJob>(repo, `${pipeProject}/pipelines/${Math.trunc(mr.head_pipeline.id)}/jobs?include_retried=false`) : Promise.resolve([] as GlJob[]),
        SHA.test(landed) ? getJson<{ last_pipeline?: { status?: string } | null }>(repo, `${project(repo)}/repository/commits/${landed}`).then(c => c.last_pipeline?.status, () => undefined) : undefined,
        opts.me && opts.me !== mr.author?.username ? since(repo, base, lastPass(discussions, opts.me), mr.sha) : undefined
      ]);
      // The API gives jobs newest first: the stages' order is that of the jobs' creation (Task 0).
      const sorted = [...rawJobs].sort((a, b) => a.id - b.id);
      const stages: string[] = [];
      for (const j of sorted) if (!stages.includes(j.stage)) stages.push(j.stage);
      const jobs: PrJob[] = sorted.map(j => ({ id: String(j.id), name: j.name, column: stages.indexOf(j.stage), columnName: j.stage, status: glStatus(j.status), ...(typeof j.duration === 'number' ? { durationS: Math.round(j.duration) } : {}) }));
      let log: ReadDetail['log'];
      if (opts.log !== undefined) {
        if (!JOB_ID.test(opts.log) || !pipeProject) throw new ForgeRefusal('invalid', 'not a job of this pipeline');
        log = { jobId: opts.log, text: logTail(ok(await get(repo, `${pipeProject}/jobs/${opts.log}/trace`), 'glab')) };
      }
      const byPath = new Map(diffs.map(d => [d.new_path, d.diff] as const));
      const threads: PrThread[] = discussions.flatMap(d => {
        const notes = notesOf(d);
        if (!notes.length) return [];
        const pos = notes[0]!.position;
        const file = pos?.new_path ?? pos?.old_path;
        // A comment GitLab could not carry over to the last push keeps the line it had then, which is another one now.
        const current = !pos?.head_sha || pos.head_sha === mr.sha;
        const code = file && pos && current ? diffLine(byPath.get(file) ?? '', pos.new_line, pos.old_line) : undefined;
        // A deleted line's number counts in the file as it was: without its text, it would be taken for another line.
        const line = current ? pos?.new_line ?? (code ? pos?.old_line : undefined) ?? undefined : undefined;
        const resolvable = notes.some(n => n.resolvable);
        return [{ id: d.id, resolvable, resolved: resolvable && !isOpen(d), ...(file ? { file } : {}), ...(line ? { line } : {}), ...(code ? { code } : {}),
          comments: notes.map(n => ({ id: String(n.id), author: n.author?.username ?? '?', at: iso(n.created_at), body: n.body })) }];
      });
      const files = withinBudget(diffs.map(rawFile));
      const approvedBy = new Set((approvals.approved_by ?? []).map(a => a.user?.username));
      const rv: PrReviewer[] = (reviewers.length ? reviewers.map(r => ({ name: r.user?.username ?? '?', st: r.state })) : (mr.reviewers ?? []).map(u => ({ name: u.username ?? '?', st: undefined })))
        .map(r => ({ name: r.name, state: approvedBy.has(r.name) || r.st === 'approved' ? 'approved' : r.st === 'requested_changes' ? 'changes' : 'pending' }));
      const bad = glStatus(mr.head_pipeline?.status) === 'fail' ? sorted.find(j => j.status === 'failed' && !j.allow_failure) : undefined;
      const ended = mr.head_pipeline?.finished_at;
      const pr = prWith(present<Told>({ stages: jobs.length ? stages.map(s => stageOf(jobs.filter(j => j.columnName === s).map(j => j.status))) : undefined, pipelineEndedAt: ended ? iso(ended) : undefined,
        failed: bad ? failedJob(bad.name, bad.failure_reason) : undefined, changesBy: rv.filter(r => r.state === 'changes').map(r => r.name) }));
      const verdicts = await gitlabVerdicts(mr.state === 'opened', approvals, (mr.reviewers ?? []).some(u => u.username === opts.me),
        async () => (await getJson<unknown[]>(repo, `${base}/draft_notes`)).length > 0);
      return {
        pr, description: mr.description ?? '', author: mr.author?.username ?? '?', reviewers: rv, labels: mr.labels ?? [],
        issues: closes.map(i => `#${i.iid}`), jobs, ...(log ? { log } : {}), threads, files,
        commits: commits.map(c => ({ sha: c.id, title: c.title, author: c.author_name ?? '?', at: iso(c.committed_date ?? c.created_at), ...(SHA.test(c.id) ? { url: `https://${repo.host}/${repo.path}/-/commit/${c.id}` } : {}) })),
        ...(after ? { afterMerge: glStatus(after) } : {}), ...(sinceMe ? { sinceMe } : {}),
        // The head comes from the forge: shown only when it is a commit id, so the line stays one shell command.
        mergeCommand: shellJoin('glab', ['api', '--hostname', repo.host, '--method', 'PUT', mergePath(repo, iid), '-H', 'Content-Type: application/json', '--input', '-']) + (SHA.test(mr.sha) ? `  # {"sha":"${mr.sha}"}` : ''),
        mergeBlockers: mergeBlockersOf(pr), verdicts
      };
    },

    async file(repo, iid, path) {
      const base = `${project(repo)}/merge_requests/${Math.trunc(iid)}`;
      const d = (await pages<GlDiff>(repo, `${base}/diffs`, 30)).find(x => x.new_path === path);
      if (!d) throw new ForgeRefusal('invalid', 'not a file of this merge request');
      const f = rawFile(d);
      // Folded by GitLab: taken from the whole diff.
      return patchOr(f.patch ?? (f.cut ? patchIn(ok(await get(repo, `${base}/raw_diffs`), 'glab'), path) : undefined));
    },

    async act(repo, pr, action) {
      const base = `${project(repo)}/merge_requests/${Math.trunc(pr.number)}`;
      switch (action.kind) {
        case 'comment': return send(repo, 'POST', `${base}/notes`, { body: action.body });
        case 'reply':
          if (!THREAD_ID.test(action.threadId)) throw new ForgeRefusal('invalid', 'not a discussion id');
          return send(repo, 'POST', `${base}/discussions/${action.threadId}/notes`, { body: action.body });
        case 'resolve':
          if (!THREAD_ID.test(action.threadId)) throw new ForgeRefusal('invalid', 'not a discussion id');
          return send(repo, 'PUT', `${base}/discussions/${action.threadId}?resolved=true`);
        case 'rerun': {
          const mr = await getJson<GlMr>(repo, base);
          const p = mr.head_pipeline;
          if (!p) throw new ForgeRefusal('not_offered', 'the request has no pipeline');
          if (glStatus(p.status) !== 'fail') throw new ForgeRefusal('not_offered', 'the pipeline has not failed');
          return send(repo, 'POST', `projects/${Math.trunc(p.project_id ?? 0) || encodeURIComponent(repo.path)}/pipelines/${Math.trunc(p.id)}/retry`);
        }
        case 'merge':
          if (!SHA.test(action.headSha)) throw new ForgeRefusal('invalid', 'not a commit');
          // The project's own method (merge commit, fast-forward, squash option): nothing chosen here; the branch is kept (R5).
          return send(repo, 'PUT', mergePath(repo, pr.number), { sha: action.headSha, should_remove_source_branch: false });
      }
    }
  };
}
