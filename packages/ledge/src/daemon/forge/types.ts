import { patchPrint, prKey, type PhoneForgeAction, type PipeStatus, type PrDetail, type PrFile, type PrRole, type PrState, type PullRequest, type RefusalCode } from '@ledge/protocol';
import { classify, errorText, type ForgeRepo, type ForgeRunResult } from './run.js';

/** A request as a reader gives it: no sessions yet, and why it could not be merged apart from its pipeline (R5). */
export type PrCore = Omit<PullRequest, 'sessions'>;
/**
 * `head`: the repository path its source branch lives in (a fork's, for a request from a fork). `notStarted`: no pipeline yet on
 * its head, in a repository with CI or whose CI is unknown (set by the service, never by a reader).
 */
export type ReadPr = PrCore & { blockers: MergeBlocker[]; head: string; notStarted?: true };
/**
 * What a session follows (R1): its branch, in the repository the branch is pushed to (`head`: the branch's push remote or
 * upstream, `origin` by default), on the same host as the repository listed. Two forks with the same branch name are two targets.
 */
export interface BranchTarget { branch: string; head: string;
  /** One request asked by its number (a re-read before an action): that one, even when a newer request reuses its branch. */
  number?: number }
export const targetKey = (t: BranchTarget): string => `${t.head.toLowerCase()}\n${t.branch}`;
/** The request of a target among those a branch name gives: the one whose head is the target's, open first, else the latest. */
export function pickFor<T extends { branch: string; head: string; open: boolean; updatedAt: string; number: number }>(t: BranchTarget, all: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const p of all) {
    if (p.branch !== t.branch || p.head.toLowerCase() !== t.head.toLowerCase()) continue;
    if (t.number !== undefined && p.number !== t.number) continue;
    if (!best || (p.open && !best.open) || (p.open === best.open && Date.parse(p.updatedAt) > Date.parse(best.updatedAt))) best = p;
  }
  return best;
}
export type ReadDetail = Omit<PrDetail, 'pr'> & { pr: ReadPr };
/** One of the account's own requests (issue #3): the request, the repository it is in, and the account's roles on it. */
export interface MinePr { pr: ReadPr; repo: ForgeRepo; roles: PrRole[] }
/**
 * What tells one request from another across the two reads: its web address as the forge gives it. A followed request's id is
 * built from the git remote's path, whose case may differ, or which may still name a renamed or moved repository (the forge
 * redirects); the forge's own address is canonical in both reads (review of 8c552e4a, M1).
 */
export const sameRequestKey = (pr: Pick<ReadPr, 'url'>): string => prKey(pr.url);
/** The roles in their fixed order (author, assignee, reviewer), each once. */
export const ROLE_ORDER: readonly PrRole[] = ['author', 'assignee', 'reviewer'];
export const sortRoles = (roles: Iterable<PrRole>): PrRole[] => { const set = new Set(roles); return ROLE_ORDER.filter(r => set.has(r)); };
/**
 * Merges the requests read under each role into one per request (by its id: host, repository, number), with all its roles. A request
 * read twice under the same role keeps the latest read.
 */
export function mergeMine(found: ReadonlyArray<{ pr: ReadPr; repo: ForgeRepo; role: PrRole }>): MinePr[] {
  const out = new Map<string, { pr: ReadPr; repo: ForgeRepo; roles: Set<PrRole> }>();
  for (const f of found) {
    const had = out.get(f.pr.id);
    if (!had) { out.set(f.pr.id, { pr: f.pr, repo: f.repo, roles: new Set([f.role]) }); continue; }
    had.roles.add(f.role);
    if (Date.parse(f.pr.updatedAt) > Date.parse(had.pr.updatedAt)) had.pr = f.pr;
  }
  return [...out.values()].map(m => ({ pr: m.pr, repo: m.repo, roles: sortRoles(m.roles) }));
}

/**
 * Why a merge is refused (R5), as `mergeBlockers` carries them: not open (merged or closed), a draft, the pipeline not green,
 * no pipeline started yet on the head of a repository with CI, an approval the repository demands missing, changes requested, a
 * conflict with the target, or a refusal of the forge Ledge does not model (`blocked`).
 */
export const MERGE_BLOCKERS = ['not_open', 'draft', 'pipeline', 'pipeline_not_started', 'approvals', 'changes_requested', 'conflict', 'forge'] as const;
export type MergeBlocker = (typeof MERGE_BLOCKERS)[number];
const BLOCKER_TEXT: Record<MergeBlocker, string> = {
  not_open: 'the request is not open', draft: 'the request is a draft', pipeline: 'the pipeline is not green',
  pipeline_not_started: 'no pipeline has started yet on the last commit',
  approvals: 'an approval is missing', changes_requested: 'changes are requested',
  conflict: 'the request conflicts with its target branch', forge: 'the forge refuses the merge'
};
/** R5: a pipeline that failed, runs or waits blocks a merge; 'none' does not. 'none' reaches here only for a repository without
 *  any CI (decision of the user, 2026-11-09): with CI, a head whose pipeline has not started yet reads 'wait' (forge/service.ts). */
export const pipelineBlocks = (p: PipeStatus): boolean => p !== 'ok' && p !== 'none';
/** Every reason a merge is refused now: the request's own, then its pipeline. */
export const mergeBlockersOf = (pr: Pick<ReadPr, 'blockers' | 'pipeline' | 'notStarted'>): MergeBlocker[] =>
  [...pr.blockers, ...(pr.notStarted ? ['pipeline_not_started' as const] : pipelineBlocks(pr.pipeline) ? ['pipeline' as const] : [])];
export const blockerText = (b: readonly MergeBlocker[]): string => b.map(x => BLOCKER_TEXT[x]).join('; ');

/** R5 apart from the pipeline: what `mergeable` sums up. */
export function blockersOf(p: { state: PrState; approvals: { given: number; required?: number }; changesRequested: boolean; approvalsMissing?: boolean; conflict?: boolean; blocked?: string }): MergeBlocker[] {
  const out: MergeBlocker[] = [];
  if (p.state === 'draft') out.push('draft');
  else if (p.state !== 'open' && p.state !== 'review') out.push('not_open');
  if (p.approvalsMissing || p.approvals.given < (p.approvals.required ?? 0)) out.push('approvals');
  if (p.changesRequested) out.push('changes_requested');
  if (p.conflict) out.push('conflict');
  if (p.blocked) out.push('forge');
  return out;
}

export interface ForgeReader {
  /**
   * The requests of `targets` in `repo`: one query for the repository, asking only for the followed branch names (so none is lost
   * past a page of the whole list); per target the request whose head repository is its own, open first, else the latest.
   */
  list(repo: ForgeRepo, targets: readonly BranchTarget[]): Promise<ReadPr[]>;
  /** One request in full; `log`: also that job's log; `me`: the account's name there, to tell what changed since it reviewed. */
  detail(repo: ForgeRepo, number: number, opts: { log?: string; me?: string }): Promise<ReadDetail>;
  /** One changed file's patch, whatever its size. Throws ForgeRefusal (`invalid`: not one of its files; `not_offered`: no text to show). */
  file(repo: ForgeRepo, number: number, path: string): Promise<string>;
  /** Runs the action (the caller has applied R5 and R6); `command`: what ran, the body left out. Throws ForgeRefusal or ForgeError. */
  act(repo: ForgeRepo, pr: PrCore, action: PhoneForgeAction): Promise<{ command: string }>;
  /** The repository's default branch, read once (R1). */
  defaultBranch(repo: ForgeRepo): Promise<string | null>;
  /**
   * Whether the repository has CI on its default branch: a GitHub workflow (`.github/workflows/*.yml`), or a GitLab CI file
   * (`.gitlab-ci.yml`, or the project's own CI config path). Throws when the forge cannot tell (the caller then assumes CI).
   */
  hasCi(repo: ForgeRepo): Promise<boolean>;
  /**
   * The account's own requests on one signed-in host (issue #3), whatever their repository: those it authored, is assigned or is
   * asked to review. Open ones whatever their age; merged and closed ones only since `since` (ISO date). One query per host.
   */
  mine(host: string, since: string, /** Called when a list was longer than what was read. */ cut?: () => void): Promise<MinePr[]>;
}

/** A refusal before anything ran on the forge. */
export class ForgeRefusal extends Error {
  constructor(public readonly code: RefusalCode, message: string, /** `busy`: the session in the way, when there is one to offer. */ public readonly session?: string) { super(message); }
}
/** The forge could not be read or written: its CLI missing, not signed in, or another error (message redacted). */
export class ForgeError extends Error {
  constructor(public readonly status: 'missing' | 'unauthenticated' | 'error', message: string) { super(message); }
}

/** The run's stdout, or a ForgeError. */
export function ok(r: ForgeRunResult, cli: string): string {
  const s = classify(r);
  if (s !== 'ok') throw new ForgeError(s, errorText(r, cli));
  return r.stdout;
}
/** The forge answered 404: `gh api` exits 1 with « (HTTP 404) », `glab api` exits 0 with it on stderr. */
export const notFound = (r: ForgeRunResult): boolean => /\(HTTP 404\)/.test(r.stderr);
/** The run's stdout as JSON, or a ForgeError. */
export function okJson<T>(r: ForgeRunResult, cli: string): T {
  const out = ok(r, cli);
  try { return JSON.parse(out) as T; } catch { throw new ForgeError('error', `${cli} did not answer JSON`); }
}

/** The ids a command may carry, checked before use: a thread, a job, a commit. */
export const THREAD_ID = /^[A-Za-z0-9][A-Za-z0-9_=-]{0,99}$/;
export const JOB_ID = /^\d{1,20}$/;
export const SHA = /^[0-9a-f]{7,64}$/;
/** The total size of the patches of one request's files. */
export const PATCH_BUDGET = 200 * 1024;
/** A changed file as a forge gives it: `sha`, its content's id; `cut`, the forge itself left the patch out for its size. */
export interface RawFile { path: string; from?: string; change?: PrFile['change']; added: number; removed: number; patch?: string; sha?: string; cut?: boolean }
/** The files with the patches that fit PATCH_BUDGET, in their order; the others say that `forge.file` gives theirs. */
export function withinBudget(files: readonly RawFile[]): PrFile[] {
  let budget = PATCH_BUDGET;
  return files.map(({ patch, sha, cut, from, change, ...f }) => {
    const fits = !!patch && patch.length <= budget;
    if (fits) budget -= patch.length;
    const print = patch ? patchPrint(patch) : sha;
    return { ...f, ...(change ? { change } : {}), ...(from && from !== f.path ? { from } : {}), ...(fits ? { patch } : patch || cut ? { more: true as const } : {}), ...(print ? { print } : {}) };
  });
}
/** What changed since the account's last review, or undefined when it cannot be shown whole: one patch missing would hide a change. */
export function sinceOf(from: string, files: readonly RawFile[]): PrDetail['sinceMe'] {
  if (!files.length || files.some(f => f.cut)) return undefined;
  const shown = withinBudget(files);
  return shown.some(f => f.more) ? undefined : { from, files: shown };
}
/** A `---` or `+++` line with its file's plain name: git ends a name that holds a space with a tab, and quotes one that holds an accent,
 *  its bytes in octal. */
function gitName(line: string): string {
  const m = /^(---|\+\+\+) (?:"(.*)"|(.*?))\t?$/.exec(line);
  if (!m) return line;
  if (m[2] === undefined) return `${m[1]} ${m[3]}`;
  const bytes: Buffer[] = [], plain: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v' };
  for (const x of m[2].matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/g)) bytes.push(x[1] ? Buffer.from([parseInt(x[1], 8)]) : Buffer.from(x[2] ? plain[x[2]] ?? x[2] : x[3]!));
  return `${m[1]} ${Buffer.concat(bytes).toString('utf8')}`;
}
/** A file's part of a whole diff (`git diff`), from its first hunk; undefined when the diff holds none for it. */
export function patchIn(diff: string, path: string): string | undefined {
  for (const part of diff.split(/^diff --git /m)) {
    const at = part.search(/^@@ /m);
    if (at < 0) continue;
    const head = part.slice(0, at).split('\n').map(gitName);
    if (head.includes(`+++ b/${path}`) || (head.includes('+++ /dev/null') && head.includes(`--- a/${path}`))) return part.slice(at).replace(/\n$/, '');
  }
  return undefined;
}
/** The patch asked for on its own, or why there is none. */
export const patchOr = (patch: string | undefined): string => { if (patch) return patch; throw new ForgeRefusal('not_offered', 'the forge gives no text for this file'); };

/** Seconds between two dates, when both are real. */
export function seconds(from?: string | null, to?: string | null): number | undefined {
  const a = from ? Date.parse(from) : NaN, b = to ? Date.parse(to) : NaN;
  return Number.isFinite(a) && Number.isFinite(b) && b >= a && a > 0 ? Math.round((b - a) / 1000) : undefined;
}
/** A date the protocol accepts (`datetime`, UTC), or the epoch. */
export const iso = (d: unknown): string => {
  const t = typeof d === 'string' ? Date.parse(d) : NaN;
  return new Date(Number.isFinite(t) ? t : 0).toISOString();
};
/** The longest text of a request's last comment. */
const COMMENT_TEXT_MAX = 200;
/** A comment as one line of plain text: no HTML, no Markdown marks, cut at COMMENT_TEXT_MAX characters. A code span keeps its text. */
export function plainText(body: string): string {
  const s = body.slice(0, 4000)
    .replace(/(`+)([\s\S]*?)\1|<!--[\s\S]*?(?:-->|$)|<\/?[a-z][^>]*>/gi, (_m, _t, code?: string) => code ?? '')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+)/gm, '')
    .replace(/\*\*|~~/g, '').replace(/(^|\s)[*_]([^*_\n]+)[*_](?=\W|$)/g, '$1$2')
    .replace(/\s+/g, ' ').trim();
  return [...s].slice(0, COMMENT_TEXT_MAX).join('');
}
/** The latest of these comments that has some text, for `lastComment`. */
export function lastCommentOf(all: ReadonlyArray<{ author?: string; at?: string | null; body?: string | null }>): PullRequest['lastComment'] {
  const newest = [...all].sort((a, b) => iso(b.at).localeCompare(iso(a.at)));
  for (const c of newest) {
    const text = plainText(c.body ?? '');
    if (text) return { author: c.author ?? '?', at: iso(c.at), text };
  }
  return undefined;
}
/** The status of a stage from its jobs': a failure, else one running, waiting, passed, skipped. */
export const stageOf = (jobs: readonly PipeStatus[]): PipeStatus => (['fail', 'run', 'wait', 'ok', 'skip'] as const).find(s => jobs.includes(s)) ?? 'none';
/** An object without its undefined values: a field the forge did not give is absent, never null. */
export const given = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
/** The words of a query a server may not know, among `optional`: read in GraphQL's own errors, or null when one is anything else. */
export function missingFields(errors: ReadonlyArray<{ message?: string }>, optional: ReadonlySet<string>): string[] | null {
  const out: string[] = [];
  for (const e of errors) {
    const text = (e.message ?? '').trim();
    // A server may add a suggestion: « (Did you mean `…`?) ».
    const m = /^Field '(\w+)' doesn't (?:exist on type '\w+'|accept argument '\w+')(?:\s*\(Did you mean .*\))?\.?$/.exec(text) ?? /^Argument '\w+' on Field '(\w+)' has an invalid value/.exec(text);
    if (!m || !optional.has(m[1]!)) return null;
    out.push(m[1]!);
  }
  return out.length ? out : null;
}
/** The diff line a review comment is on: the last line of its hunk. */
export const lastLine = (hunk?: string | null): string | undefined => (hunk ? hunk.split('\n').filter(Boolean).pop() : undefined);
export const shellJoin = (file: string, args: readonly string[]): string => [file, ...args.map(a => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`))].join(' ');
