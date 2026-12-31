import { z } from 'zod';
import { ModelIdSchema, EffortSchema } from './models.js';
import { RoleIdSchema } from './roleTypes.js';
import { OmpApprovalSchema, ToolSchema } from './session.js';
import { RefusalCodeSchema } from './refusal.js';

/**
 * GitHub pull requests and GitLab merge requests (IDE lot 8a, docs/ide-workspace/ide-workspace.md « MR et PR »). Each daemon reads, with the
 * machine's own `gh` and `glab`, the requests whose source branch is the branch of one of its sessions or OpenRig seats, and
 * pushes them in `forge.state`. The detail and the actions are requests answered with the same `requestId`. No token ever
 * travels here: the CLIs use the machine's own sign-in.
 */

const FORGE_KINDS = ['github', 'gitlab'] as const;
export const ForgeKindSchema = z.enum(FORGE_KINDS);
export type ForgeKind = z.infer<typeof ForgeKindSchema>;

/** A pipeline's or a job's state; `none`: no pipeline at all. */
const PIPE_STATUSES = ['ok', 'run', 'fail', 'wait', 'skip', 'none'] as const;
export const PipeStatusSchema = z.enum(PIPE_STATUSES);
export type PipeStatus = z.infer<typeof PipeStatusSchema>;

/** `review`: reviewers are awaited or asked for changes; `open` otherwise (R4). */
const PR_STATES = ['draft', 'open', 'review', 'merged', 'closed'] as const;
export const PrStateSchema = z.enum(PR_STATES);
export type PrState = z.infer<typeof PrStateSchema>;

/**
 * What the machine's signed-in account is to a request (issue #3): its author, an assignee, or a reviewer asked for. Read on each
 * forge the CLI is signed in to, whatever the repository.
 */
const PR_ROLES = ['author', 'assignee', 'reviewer'] as const;
export const PrRoleSchema = z.enum(PR_ROLES);
export type PrRole = z.infer<typeof PrRoleSchema>;
/** Tolerance for a front older than its daemon: a role it does not know is dropped, not the request. */
const dropUnknownRoles = (raw: unknown): unknown => (Array.isArray(raw) ? raw.filter(r => known(PR_ROLES, r)) : raw);

/** The same tolerance for the stages: a status this front does not know reads `none`, so the others keep their place. */
const noneForUnknown = (raw: unknown): unknown => (Array.isArray(raw) ? raw.map(s => (known(PIPE_STATUSES, s) ? s : 'none')) : raw);

/** The longest comment or reply a front may send (64 KiB). */
export const FORGE_BODY_MAX = 65536;

/** The stable id of a request: its host, its repository path and its number. */
export const prIdOf = (host: string, path: string, number: number): string => `${host}/${path}#${number}`;

export const PullRequestSchema = z.object({
  /** `${host}/${repo}#${number}`, stable. */
  id: z.string().min(1),
  forge: ForgeKindSchema,
  host: z.string().min(1),
  /** The repository's path: `owner/name`, or `group/sub/project`. */
  repo: z.string().min(1),
  number: z.number().int().positive(),
  /** As the forge shows it: `#226` (GitHub) or `!41` (GitLab). */
  ref: z.string(),
  /** « Ouvrir sur GitHub / GitLab »: the front opens it itself (R11). */
  url: z.string().url(),
  title: z.string(),
  state: PrStateSchema,
  /** The source branch, and the branch it goes into. */
  branch: z.string(), target: z.string(),
  headSha: z.string(),
  pipeline: PipeStatusSchema,
  /** `required` when the forge gives it (GitLab); GitHub leaves it out. */
  approvals: z.object({ given: z.number().int().min(0), required: z.number().int().min(0).optional() }),
  /** The mockup's `ok`: all that a merge needs (R5), the pipeline set apart. */
  mergeable: z.boolean(),
  /** Threads that can be resolved and are not. */
  openThreads: z.number().int().min(0),
  updatedAt: z.string().datetime(),
  /** The daemon's sessions on that branch, most recently active first (R12); the fleet qualifies them `machine:id`. */
  sessions: z.array(z.string()),
  /**
   * The account's roles on the request (issue #3), in the order author, assignee, reviewer; absent when it has none, and from a daemon
   * older than this field.
   */
  roles: z.preprocess(dropUnknownRoles, z.array(PrRoleSchema)).optional(),
  // What the table and the page tell of a request (docs/superpowers/specs/2026-12-31-mr-pr-design.md). Each is absent when the forge does
  // not say, and from a daemon older than these fields.
  author: z.string().optional(),
  /** The machine's signed-in account on that host. */
  me: z.string().optional(),
  createdAt: z.string().datetime().optional(),
  /** Whether it conflicts with its target; absent while the forge has not worked it out. */
  conflict: z.boolean().optional(),
  /** Who approved it, who asks for changes, and who was asked to review it without having approved it yet. */
  approvedBy: z.array(z.string()).optional(), changesBy: z.array(z.string()).optional(), reviewers: z.array(z.string()).optional(),
  /** The latest comment by a person or a bot, as plain text cut at 200 characters. */
  lastComment: z.object({ author: z.string(), at: z.string().datetime(), text: z.string() }).optional(),
  /** How many comments people and bots left, as the forge counts them. */
  comments: z.number().int().nonnegative().optional(),
  /** The pipeline by stage (GitLab) or by workflow (GitHub), in the order of the detail's graph; an unknown status reads `none`. */
  stages: z.preprocess(noneForUnknown, z.array(PipeStatusSchema)).optional(),
  pipelineEndedAt: z.string().datetime().optional(),
  /** The job that made the pipeline fail; `infra`: the forge says it is not the code's doing, as no runner
   *  took the job (`runner`) or its own system failed (`system`). */
  failed: z.object({ job: z.string(), infra: z.enum(['runner', 'system']).optional().catch(undefined) }).optional(),
  /** The forge refuses a merge for a reason Ledge does not model: its own code for it (`need_rebase`, `behind`). */
  blocked: z.string().optional()
});
export type PullRequest = z.infer<typeof PullRequestSchema>;

/**
 * A session the daemon follows (its branch is not its repository's default one): the forge and host its repository is on, so a
 * front can tell « no request » from « that forge cannot be read here » (the chip « PR ? »). The fleet qualifies `session`.
 */
export const FollowedSessionSchema = z.object({ session: z.string(), forge: ForgeKindSchema, host: z.string(), repo: z.string() });
export type FollowedSession = z.infer<typeof FollowedSessionSchema>;

/** Whether a forge could be read on the machine: its CLI missing, not signed in, or another error, with its (redacted) message. */
export const ForgeStatusSchema = z.object({
  forge: ForgeKindSchema, host: z.string(),
  status: z.enum(['ok', 'missing', 'unauthenticated', 'error']),
  message: z.string().optional(),
  at: z.string().datetime(),
  /** Not `ok`: since when the forge cannot be read, whatever its messages since (« le relevé échoue depuis 10:42 »). */
  since: z.string().datetime().optional(),
  /** After a failed read (`error` mostly): when the daemon reads it again, its backoff of 2 to 10 minutes (« Nouvel essai à 10:50 »). */
  retryAt: z.string().datetime().optional(),
  /** Not `ok`: when its requests, still shown, were last read; absent when they never were. */
  readAt: z.string().datetime().optional()
});
export type ForgeStatus = z.infer<typeof ForgeStatusSchema>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const known = (list: readonly string[], v: unknown): boolean => typeof v === 'string' && list.includes(v);

/** Tolerance for a front older than its daemon: a request whose forge, state or pipeline it does not know is dropped, not the message. */
export const dropUnknownPrs = (raw: unknown): unknown =>
  Array.isArray(raw) ? raw.filter(p => isRecord(p) && known(FORGE_KINDS, p.forge) && known(PR_STATES, p.state) && known(PIPE_STATUSES, p.pipeline)) : raw;
/** The same for the forges' statuses: an unknown forge is dropped. */
export const dropUnknownForges = (raw: unknown): unknown => (Array.isArray(raw) ? raw.filter(f => isRecord(f) && known(FORGE_KINDS, f.forge)) : raw);

/** The daemon's requests and forges, after each snapshot and on every change. */
export const ForgeStateMessageSchema = z.object({
  type: z.literal('forge.state'),
  prs: z.preprocess(dropUnknownPrs, z.array(PullRequestSchema)),
  forges: z.preprocess(dropUnknownForges, z.array(ForgeStatusSchema)),
  /** Absent from a daemon older than this field. */
  followed: z.preprocess(dropUnknownForges, z.array(FollowedSessionSchema)).optional(),
  /**
   * The account's own requests no session follows (issue #3): `sessions` empty, `roles` set. A request is in `prs` or here, never in
   * both; a followed one carries its `roles` in `prs`. Absent from a daemon older than this field.
   */
  mine: z.preprocess(dropUnknownPrs, z.array(PullRequestSchema)).optional(),
  /** The daemon has not finished its first read: an empty list says nothing yet. */
  reading: z.literal(true).optional(),
  /** The hosts where the account's own requests cannot be read now (status `error`): those in `mine` are their last read. */
  mineFailed: z.preprocess(dropUnknownForges, z.array(ForgeStatusSchema)).optional(),
  machineId: z.string().optional()
});
export type ForgeStateMessage = z.infer<typeof ForgeStateMessageSchema>;

/**
 * A pipeline's job, for the graph (R7): GitLab, `column` is its stage's index; GitHub, one column per workflow. An unknown
 * status reads `none`.
 */
export const PrJobSchema = z.object({
  id: z.string(), name: z.string(),
  column: z.number().int().min(0), columnName: z.string(),
  status: z.preprocess(s => (known(PIPE_STATUSES, s) ? s : 'none'), PipeStatusSchema),
  durationS: z.number().min(0).optional()
});
export type PrJob = z.infer<typeof PrJobSchema>;

export const PrCommentSchema = z.object({ id: z.string(), author: z.string(), at: z.string().datetime(), body: z.string(),
  /** Written by a program, when the forge says so. */ bot: z.literal(true).optional() });
export type PrComment = z.infer<typeof PrCommentSchema>;
/**
 * A discussion: a review thread on a line (`file`, `line`, the diff's line as `code`), or a comment on the request itself
 * (not resolvable). The first comment opens it, the others are its replies.
 */
export const PrThreadSchema = z.object({
  id: z.string(), resolvable: z.boolean(), resolved: z.boolean(),
  file: z.string().optional(), line: z.number().int().optional(), code: z.string().optional(),
  comments: z.array(PrCommentSchema).min(1)
});
export type PrThread = z.infer<typeof PrThreadSchema>;
/** A changed file; its `patch` left out past 200 KiB for the whole request, or when the forge gives none (a binary file). */
export const PrFileSchema = z.object({
  path: z.string(), added: z.number().int().min(0), removed: z.number().int().min(0), patch: z.string().optional(),
  /** What happened to the file when it is not only modified; `from`: its path before a rename. */
  change: z.enum(['added', 'removed', 'renamed']).optional().catch(undefined), from: z.string().optional(),
  /** Its patch was left out for its size: `forge.file` gives it. Absent from an older daemon, which gives none. */
  more: z.literal(true).optional(),
  /** What « Vu » is kept with: it changes when the file's change does (`patchPrint`, or the forge's own id of its content). */
  print: z.string().optional()
});
export type PrFile = z.infer<typeof PrFileSchema>;
export const PrReviewerSchema = z.object({ name: z.string(), state: z.enum(['approved', 'changes', 'pending']) });
export type PrReviewer = z.infer<typeof PrReviewerSchema>;
export const PrCommitSchema = z.object({ sha: z.string(), title: z.string(), author: z.string(), at: z.string().datetime(),
  /** Its page on the forge; absent from an older daemon. */
  url: z.string().optional() });
export type PrCommit = z.infer<typeof PrCommitSchema>;

/** What a review says of the request as a whole. */
export const PR_VERDICTS = ['comment', 'changes', 'approve'] as const;
export type PrVerdict = (typeof PR_VERDICTS)[number];

export const PrDetailSchema = z.object({
  pr: PullRequestSchema,
  description: z.string(), author: z.string(),
  reviewers: z.array(PrReviewerSchema),
  labels: z.array(z.string()),
  /** The tickets it closes, as the forge shows them (`#38`). */
  issues: z.array(z.string()),
  jobs: z.array(PrJobSchema),
  /** A job's log when asked (`forge.detail` with `log`): its last 60 lines, no ANSI, redacted. */
  log: z.object({ jobId: z.string(), text: z.string() }).optional(),
  threads: z.array(PrThreadSchema),
  files: z.array(PrFileSchema),
  commits: z.array(PrCommitSchema),
  /** What changed since the account last reviewed it, `from` that head; absent when the forge cannot tell it for sure, and on the
   *  account's own requests. */
  sinceMe: z.object({ from: z.string(), files: z.array(PrFileSchema) }).optional(),
  /** Merged: the target branch's pipeline on the commit of the merge; absent when the forge does not tell it. */
  afterMerge: PipeStatusSchema.optional().catch(undefined),
  /** The exact command a merge runs, for the front's confirmation (R5). */
  mergeCommand: z.string(),
  /**
   * Why a merge is refused now, as codes; empty: it can be merged (R5). `not_open`, `draft`, `approvals`, `changes_requested`, `conflict`;
   * `forge`: the forge refuses it for a reason of its own (`pr.blocked`);
   * `pipeline`: the pipeline is not green (`pr.pipeline` says how); `pipeline_not_started`: no pipeline yet on the head, in a
   * repository with CI or whose CI is unknown (`pr.pipeline` reads `wait`). A repository without any CI gives `none` and no code.
   * A front shows a code it does not know as is.
   */
  mergeBlockers: z.array(z.string()),
  /** The verdicts the forge offers this account here, for the publication of a review; absent: none is known (an older daemon, a
   *  request no longer open). Without `changes`, a review that asks for changes can only be sent as comments. */
  verdicts: z.preprocess(v => (Array.isArray(v) ? v.filter(x => known(PR_VERDICTS, x)) : undefined), z.array(z.enum(PR_VERDICTS)).optional()),
  /** Its source branch is in another repository: an agent may review it, not correct it. Absent: not known. */
  fork: z.boolean().optional(),
  /** Its repository is already on this machine: an agent needs no clone. Absent: not known. */
  here: z.boolean().optional()
});
export type PrDetail = z.infer<typeof PrDetailSchema>;

/** What the phone may do on a request (R5, R6): a closed list. */
const EVERYWHERE = [
  z.object({ kind: z.literal('rerun') }),
  /** `headSha`: the head the person saw; `stale` when it has moved. */
  z.object({ kind: z.literal('merge'), headSha: z.string().min(1).max(64) }),
  z.object({ kind: z.literal('comment'), body: z.string().min(1).max(FORGE_BODY_MAX) }),
  z.object({ kind: z.literal('reply'), threadId: z.string().min(1).max(200), body: z.string().min(1).max(FORGE_BODY_MAX) }),
  z.object({ kind: z.literal('resolve'), threadId: z.string().min(1).max(200) })
] as const;
export const PhoneForgeActionSchema = z.discriminatedUnion('kind', [...EVERYWHERE]);
export type PhoneForgeAction = z.infer<typeof PhoneForgeActionSchema>;
/** The most texts of one request the desk keeps, and one publication sends. */
export const PR_TEXTS_MAX = 500;
/** The closed list of what a computer's front may do on a request: the phone's, and the gestures of a review. */
export const ForgeActionSchema = z.discriminatedUnion('kind', [
  ...EVERYWHERE,
  /** Sends the kept texts named (`PrText.id`) with the verdict, from the daemon that keeps them. Asked again after a failure, the same
   *  list sends only what has not gone. `headSha`: the head the person saw; `stale`, and nothing goes, when it has moved. */
  z.object({ kind: z.literal('publish'), verdict: z.enum(PR_VERDICTS), texts: z.array(z.string().min(1).max(100)).max(PR_TEXTS_MAX), headSha: z.string().min(1).max(64) }),
  /** Adds reviewers, by login, to those already asked; `message` is left as a comment. */
  z.object({ kind: z.literal('askReviewers'), add: z.array(z.string().min(1).max(255)).min(1).max(50), message: z.string().min(1).max(FORGE_BODY_MAX).optional() })
]);
export type ForgeAction = z.infer<typeof ForgeActionSchema>;

/** Client → daemon: a request's detail (`log`: also a job's log, by job id). Routed by the fleet with `machineId`. */
export const ForgeDetailSchema = z.object({ type: z.literal('forge.detail'), requestId: z.string().min(1).max(100), prId: z.string().min(1).max(500), log: z.string().min(1).max(40).optional(), machineId: z.string().optional() });
export type ForgeDetail = z.infer<typeof ForgeDetailSchema>;
export const ForgeActSchema = z.object({ type: z.literal('forge.act'), requestId: z.string().min(1).max(100), prId: z.string().min(1).max(500), machineId: z.string().optional(), action: ForgeActionSchema });
export type ForgeAct = z.infer<typeof ForgeActSchema>;

/** Client → daemon: one file's patch (`PrFile.more`), at the head the person sees; `stale` when it has moved. Routed as `forge.detail`. */
export const ForgeFileSchema = z.object({ type: z.literal('forge.file'), requestId: z.string().min(1).max(100), prId: z.string().min(1).max(500), path: z.string().min(1).max(4096), headSha: z.string().min(1).max(64), machineId: z.string().optional() });
export type ForgeFile = z.infer<typeof ForgeFileSchema>;
export const ForgeFileReplySchema = z.object({ type: z.literal('forge.file.reply'), requestId: z.string(), ok: z.boolean(), patch: z.string().optional(), message: z.string().optional(), code: RefusalCodeSchema.optional() });
export type ForgeFileReply = z.infer<typeof ForgeFileReplySchema>;

/** Daemon → its requester. */
export const ForgeDetailReplySchema = z.object({ type: z.literal('forge.detail.reply'), requestId: z.string(), ok: z.boolean(), detail: PrDetailSchema.optional(), message: z.string().optional(), code: RefusalCodeSchema.optional() });
export type ForgeDetailReply = z.infer<typeof ForgeDetailReplySchema>;
/** `command`: what was run; a refusal carries its `code` (`not_offered` with the reason, `stale`, `busy`, `unavailable`;
 *  `verdict_failed`: every text of a publication went, its verdict did not). */
export const ForgeActReplySchema = z.object({ type: z.literal('forge.act.reply'), requestId: z.string(), ok: z.boolean(), command: z.string().optional(), message: z.string().optional(), code: RefusalCodeSchema.optional() });
export type ForgeActReply = z.infer<typeof ForgeActReplySchema>;

/** Client → daemon: who can be asked to review a request; `query`: part of a name. Routed as `forge.detail`. */
export const ForgeReviewersSchema = z.object({ type: z.literal('forge.reviewers'), requestId: z.string().min(1).max(100), prId: z.string().min(1).max(500), query: z.string().max(200).optional(), machineId: z.string().optional() });
export type ForgeReviewers = z.infer<typeof ForgeReviewersSchema>;
/** `knows`: they already reviewed in this repository; those come first. */
export const PrPersonSchema = z.object({ login: z.string(), name: z.string(), knows: z.boolean() });
export type PrPerson = z.infer<typeof PrPersonSchema>;
export const ForgeReviewersReplySchema = z.object({ type: z.literal('forge.reviewers.reply'), requestId: z.string(), ok: z.boolean(), people: z.array(PrPersonSchema).optional(), message: z.string().optional(), code: RefusalCodeSchema.optional() });
export type ForgeReviewersReply = z.infer<typeof ForgeReviewersReplySchema>;

/** The account's roles in their order (author, assignee, reviewer). */
export const PR_ROLE_ORDER: readonly PrRole[] = PR_ROLES;

// Issue #3 (docs/mockups/ledge-prs-mine.html): the filter of « MR et PR », the same on Desktop and the phone.
/** How long the merged and closed requests stay listed after their last change (issue #3, the user's choice: 7 days). */
export const CLOSED_KEEP_DAYS = 7;
export const CLOSED_KEEP_MS = CLOSED_KEEP_DAYS * 24 * 60 * 60_000;
/** The merged and closed ones of the last CLOSED_KEEP_MS, most recently updated first. */
export const closedPrs = <T extends PullRequest>(prs: readonly T[], now: number): T[] =>
  prs.filter(p => (p.state === 'merged' || p.state === 'closed') && !(Date.parse(p.updatedAt) < now - CLOSED_KEEP_MS))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** The role filter of « MR et PR »: every request, or those where the account has that role. */
export type PrRoleFilter = 'all' | PrRole;
export const PR_ROLE_FILTERS: readonly PrRoleFilter[] = ['all', ...PR_ROLES];
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** The requests of that role whose ref, title or repository holds the query (case and accents aside; blank: all). */
export function filterPrs<T extends PullRequest>(prs: readonly T[], role: PrRoleFilter, query: string): T[] {
  const q = fold(query.trim());
  return prs.filter(p => (role === 'all' || (p.roles ?? []).includes(role)) && (q === '' || fold(`${p.ref} ${p.title} ${p.repo}`).includes(q)));
}
/** Each filter's count: the open requests only, whatever the search (the user's choice: it shows where to look). */
export function prRoleCounts(prs: readonly PullRequest[]): Record<PrRoleFilter, number> {
  const open = prs.filter(p => p.state === 'draft' || p.state === 'open' || p.state === 'review');
  const n = (r: PrRole) => open.filter(p => (p.roles ?? []).includes(r)).length;
  return { all: open.length, author: n('author'), assignee: n('assignee'), reviewer: n('reviewer') };
}


/** A request's own key across machines, windows and remotes: its web address, whose case and final `/` do not count. */
export const prKey = (url: string): string => url.trim().replace(/\/+$/, '').toLowerCase();

/** A patch's print, for « Vu »: the same while the change is, wherever a rebase moves it in the file (the hunks' line numbers do not
 *  count). A short hash, not a proof: only the owner's own marks rest on it. */
export function patchPrint(patch: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of patch.replace(/^@@+ [^@\n]*@@+/gm, '@@')) {
    const n = c.codePointAt(0)!;
    a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// What the owner did with the requests, kept by their own machine's daemon whichever machine reads them (spec 2026-12-31-mr-pr, §8).
/** One request: the `updatedAt` it was hidden at, and the files marked « Vu » with the print of the patch then seen. */
export const ForgeDeskEntrySchema = z.object({ hidden: z.string().optional(), seen: z.record(z.string()).optional() });
/** Where a text of a review goes. */
export const PrTextAtSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reply'), threadId: z.string().min(1).max(200) }),
  /** `line` counts on its `side`. An unchanged line is on both: `side` new, and its old number in `otherLine`, which GitLab asks for.
   *  `from`: the file's path before a rename; `code`: the line as it was read, to say later that it changed, with the sign the diff puts before it (`+`, `-` or a space). */
  z.object({ kind: z.literal('line'), path: z.string().min(1).max(4096), line: z.number().int().min(1), side: z.enum(['old', 'new']),
    otherLine: z.number().int().min(1).optional(), from: z.string().min(1).max(4096).optional(), code: z.string().max(2000).optional() }),
  z.object({ kind: z.literal('general') }),
  /** A request to open after this one (delivery 3). */
  z.object({ kind: z.literal('request'), branch: z.string().min(1).max(255), target: z.string().min(1).max(255), title: z.string().min(1).max(500) })
]);
export type PrTextAt = z.infer<typeof PrTextAtSchema>;
/**
 * A text of the owner's review, kept by their machine until it is sent. `proposed`: being written, or offered by a session; `kept`: to
 * send; `dropped`: put aside; `sending`: on its way; `sent`, with the forge's id; `failed`: it did not go (`error`); `unsure`: the forge
 * did not answer, and the request is read again before anything is sent once more.
 */
export const PrTextSchema = z.object({
  id: z.string().min(1).max(100), at: PrTextAtSchema, body: z.string().max(FORGE_BODY_MAX), why: z.string().max(FORGE_BODY_MAX).optional(),
  headSha: z.string().min(1).max(64), /** `owner`, or the id of the session that wrote it. */ by: z.string().min(1).max(200),
  state: z.enum(['proposed', 'kept', 'dropped', 'sending', 'sent', 'failed', 'unsure']), error: z.string().optional(),
  /** Its id on the forge once sent; for a `request`, the web address of the one opened. */ forgeId: z.string().optional(),
  /** How much the agent makes of its remark. */ level: z.enum(['important', 'remark']).optional().catch(undefined),
  /** Why a text once kept is to sort again: its thread was answered, or its line changed. */ note: z.enum(['answered', 'moved']).optional().catch(undefined)
});
export type PrText = z.infer<typeof PrTextSchema>;
/** One request handed to an agent (spec 2026-12-31-mr-pr, §7); one at a time for a request, the last one kept once it is over. */
export const MandateSchema = z.object({
  /** The request's `prKey`. */ key: z.string().min(1).max(2048),
  kind: z.enum(['fix', 'review']),
  /** `cloning`: the repository is being fetched, there is no session yet; `stopped`: the session ended before the agent said it was done. */
  state: z.enum(['cloning', 'working', 'done', 'failed', 'stopped']),
  startedAt: z.string().datetime(),
  /** The agent's session, once there is one; its tool and its name stay after it. */
  session: z.string().optional(), tool: ToolSchema.optional(), name: z.string().optional(),
  /** The threads handed over; empty: the whole request. `followUp`: corrected in a request of its own. */
  threads: z.array(z.string()), followUp: z.boolean(),
  /** What the agent said when it was done, and the file to begin with. */
  summary: z.string().optional(), startWith: z.string().optional(),
  /** What the agent found of earlier remarks: said on the page, never sent. */
  checks: z.array(z.object({ threadId: z.string(), ok: z.boolean(), body: z.string() })).optional(),
  error: z.string().optional(),
  /** The request is over and its copy stays, as it may hold work that is nowhere else: where it is, and why. */
  kept: z.object({ path: z.string(), why: z.string() }).optional(),
  /** « Fusionner ensuite »: `head`, the commit the agent announced, the only one merged; `until`: given up then; `reason`: why it waits
   *  or was cancelled, a `mergeBlockers` code, `checking` (the forge works out whether it can be merged) or `agent` (it has not said it is done), `texts`, `commented`, `moved`, `closed`, `expired`, `owner`. */
  mergeAfter: z.object({ state: z.enum(['waiting', 'merged', 'cancelled']), until: z.string().datetime(), head: z.string().optional(), reason: z.string().optional() }).optional()
});
export type Mandate = z.infer<typeof MandateSchema>;
/** The whole desk, by `prKey`, after each snapshot and on every change. */
export const ForgeDeskMessageSchema = z.object({ type: z.literal('forge.desk'), hidden: z.record(z.string()), seen: z.record(z.record(z.string())),
  /** The texts of each request's review; absent from an older daemon. One a front cannot read is left out. */
  texts: z.record(z.preprocess(v => (Array.isArray(v) ? v.filter(t => PrTextSchema.safeParse(t).success) : v), z.array(PrTextSchema))).optional(),
  /** The requests handed to an agent; absent from an older daemon. One a front cannot read is left out. */
  mandates: z.preprocess(v => (Array.isArray(v) ? v.filter(m => MandateSchema.safeParse(m).success) : v), z.array(MandateSchema).optional()) });
export type ForgeDeskMessage = z.infer<typeof ForgeDeskMessageSchema>;
/** `null` takes the mark back. */
const ForgeDeskChangeSchema = z.object({
  hidden: z.string().datetime({ offset: true }).nullable().optional(),
  seen: z.object({ path: z.string().min(1).max(4096), print: z.string().min(1).max(100).nullable() }).optional()
});
export type ForgeDeskChange = z.infer<typeof ForgeDeskChangeSchema>;
/** Client → its local daemon; `key`: the request's `prKey`. */
export const ForgeDeskSetSchema = z.object({ type: z.literal('forge.desk.set'), requestId: z.string().min(1).max(100), key: z.string().min(1).max(2048), ...ForgeDeskChangeSchema.shape });
export type ForgeDeskSet = z.infer<typeof ForgeDeskSetSchema>;
export const ForgeDeskReplySchema = z.object({ type: z.literal('forge.desk.reply'), requestId: z.string(), ok: z.boolean(), message: z.string().optional() });
/** Client → its local daemon: one text written, kept or put aside. Without `id`, a new one, whose id the reply gives. A text on its
 *  way, sent or unsure is not changed. */
export const ForgeTextSetSchema = z.object({
  type: z.literal('forge.text.set'), requestId: z.string().min(1).max(100), key: z.string().min(1).max(2048),
  text: z.object({ id: z.string().min(1).max(100).optional(), at: PrTextAtSchema, body: z.string().max(FORGE_BODY_MAX), state: z.enum(['proposed', 'kept', 'dropped']), headSha: z.string().min(1).max(64) })
    .refine(t => t.state !== 'kept' || t.body.trim() !== '', { message: 'a kept text is not empty' })
});
export type ForgeTextSet = z.infer<typeof ForgeTextSetSchema>;
export const ForgeTextReplySchema = z.object({ type: z.literal('forge.text.reply'), requestId: z.string(), ok: z.boolean(), id: z.string().optional(), message: z.string().optional(), code: RefusalCodeSchema.optional() });
export type ForgeTextReply = z.infer<typeof ForgeTextReplySchema>;

/** Client → its local daemon: hands a request to an agent, one that runs (`session`) or a new one (`launch`), in a copy of its own. Only the
 *  owner's own request, not from a fork, is given to `fix`. `mergeAfter`: Ledge merges it once all is met. */
export const ForgeDelegateSchema = z.object({
  type: z.literal('forge.delegate'), requestId: z.string().min(1).max(100), prId: z.string().min(1).max(500),
  session: z.string().min(1).max(200).optional(),
  launch: z.object({ tool: ToolSchema, model: ModelIdSchema.optional(), effort: EffortSchema.optional(), role: RoleIdSchema.optional(), name: z.string().min(1).max(100).optional(),
    /** OMP only, as in `session.launch`. */ approval: OmpApprovalSchema.optional(),
    /** With a role, as in `session.launch`. */ toolFromRole: z.boolean().optional(), ownModel: z.boolean().optional() }).optional(),
  kind: z.enum(['fix', 'review']), threads: z.array(z.string().min(1).max(200)).max(PR_TEXTS_MAX), followUp: z.boolean(), mergeAfter: z.boolean(),
  prompt: z.string().max(FORGE_BODY_MAX)
});
export type ForgeDelegate = z.infer<typeof ForgeDelegateSchema>;
/** Given once the mandate is kept; the clone and the launch go on, told by `forge.desk`. `busy`: the request is already handed over, its merge is asked for,
 *  or an agent still works in its copy: `session` is then that agent, which can go on with it. */
export const ForgeDelegateReplySchema = z.object({ type: z.literal('forge.delegate.reply'), requestId: z.string(), ok: z.boolean(), session: z.string().optional(), message: z.string().optional(), code: RefusalCodeSchema.optional() });
export type ForgeDelegateReply = z.infer<typeof ForgeDelegateReplySchema>;
/** Client → its local daemon, one of the two: gives up the merge a mandate waits for (`mergeAfter: null`), or stops saying how it ended
 *  (`seen`: the `MergeEnd.id` the island showed). */
export const ForgeMandateSetSchema = z.object({ type: z.literal('forge.mandate.set'), requestId: z.string().min(1).max(100), key: z.string().min(1).max(2048), mergeAfter: z.null().optional(), seen: z.string().min(1).max(200).optional() });
export type ForgeMandateSet = z.infer<typeof ForgeMandateSetSchema>;
export const ForgeMandateReplySchema = z.object({ type: z.literal('forge.mandate.reply'), requestId: z.string(), ok: z.boolean(), message: z.string().optional(), code: RefusalCodeSchema.optional() });
export type ForgeMandateReply = z.infer<typeof ForgeMandateReplySchema>;

/** How a merge asked for ahead (« Fusionner ensuite ») ended, which the island says once, until it is seen (`forge.mandate.set`).
 *  `key`: the request's `prKey`; `ref`: `!12` or `#12`. `reason`: why it was given up: `pipeline`, `conflict`, `commented` (by `who`),
 *  `moved`, `closed`, `expired`, or `forge` (asked for, never confirmed); one a front does not know is shown without a reason. Never the
 *  words of a comment. The owner's own « Annuler » is not told. */
export const MergeEndSchema = z.object({
  id: z.string().min(1).max(200), key: z.string(), prId: z.string(), forge: ForgeKindSchema, ref: z.string(), outcome: z.enum(['merged', 'cancelled']),
  /** The request's title, on one line: two repositories may each have their `!12`. */ title: z.string().max(200).optional(),
  reason: z.string().optional(), who: z.string().max(100).optional(), at: z.string().datetime()
});
export type MergeEnd = z.infer<typeof MergeEndSchema>;

// What the session a request is handed to may say of it, with `ledge pr` (§7). Nothing here publishes, approves or merges.
/** One text an agent offers: it waits for the owner as `proposed`. */
export const PrProposedTextSchema = z.object({ at: PrTextAtSchema, body: z.string().min(1).max(FORGE_BODY_MAX), why: z.string().min(1).max(4000).optional(), level: z.enum(['important', 'remark']).optional() }).strict();
export type PrProposedText = z.infer<typeof PrProposedTextSchema>;
export const PR_PROPOSED_MAX = 100;
/** What `ledge pr propose` reads in its file. Each text is checked on its own, so that a wrong one does not take the others with it. */
export const PrProposalSchema = z.object({
  /** The commit the agent read, asked for with a text on a line; refused when it is no longer the request's last one. */ head: z.string().regex(/^[0-9a-f]{7,64}$/).optional(),
  texts: z.array(z.unknown()).max(PR_PROPOSED_MAX).optional(),
  checks: z.array(z.object({ threadId: z.string().min(1).max(200), ok: z.boolean(), body: z.string().min(1).max(4000) }).strict()).max(PR_PROPOSED_MAX).optional(),
  startWith: z.string().min(1).max(4096).optional()
}).strict();
export type PrProposal = z.infer<typeof PrProposalSchema>;
/** A session → its daemon. `mr`: the request as the agent names it (`!41`, `#41`, its number or its web address). */
export const PrCmdSchema = z.object({
  type: z.literal('pr.cmd'), rid: z.string().min(1).max(100), by: z.string().min(1).max(200), key: z.string().max(200).optional(), mr: z.string().min(1).max(2048),
  cmd: z.discriminatedUnion('op', [
    z.object({ op: z.literal('show') }),
    z.object({ op: z.literal('propose'), proposal: PrProposalSchema }),
    z.object({ op: z.literal('done'), summary: z.string().min(1).max(4000), head: z.string().regex(/^[0-9a-f]{7,64}$/).optional() })
  ])
});
export type PrCmd = z.infer<typeof PrCmdSchema>;
/** `reason`: why nothing was done. `texts`: what became of each text proposed, in its order. `show`: the request without its patches, the
 *  owner's words, and what to do. */
export const PrResultSchema = z.object({
  type: z.literal('pr.result'), rid: z.string(), reason: z.string().optional(),
  texts: z.array(z.object({ id: z.string().optional(), reason: z.string().optional() })).optional(),
  show: z.object({ brief: z.string(), detail: PrDetailSchema, texts: z.array(PrTextSchema) }).optional()
});
export type PrResult = z.infer<typeof PrResultSchema>;
