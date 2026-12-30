import { z } from 'zod';

/**
 * Issue watches (spec 2026-12-30-issue-watch-design): the daemon reads a GitHub repository's new issues and gives each one,
 * once, to an OpenRig seat. It owns them (`~/.ledge/issues.json`); the CLI asks through `issues.cmd`, which only local
 * fronts may send. Parts of different versions read each other (packages/protocol/AGENTS.md): no object here is strict, a
 * key a reader does not know is dropped. In the view, a value a reader does not know reads as absent; a command and the kept
 * file refuse it.
 */

/** What a watch is set to. `origin` is `github.com/owner/name`; `checkout` is where local branches and worktrees are looked up. */
export const IssueWatchSchema = z.object({
  origin: z.string().min(1).max(500), seat: z.string().min(1).max(200), checkout: z.string().min(1).max(4096).optional(),
  authors: z.enum(['all', 'collaborators']), featureLabels: z.array(z.string().min(1).max(100)).max(50),
  graceMinutes: z.number().int().nonnegative(), perPass: z.number().int().positive(), staleHours: z.number().positive(),
  wake: z.enum(['coordinator', 'no']), state: z.enum(['on', 'paused'])
});
export type IssueWatch = z.infer<typeof IssueWatchSchema>;

/** Where an issue stands: its brief saved and being given, given, a feature waiting for the owner's pick, left out, or closed
 *  before it was given. */
export const IssueStatusSchema = z.enum(['giving', 'given', 'proposed', 'skipped', 'closed']);
export type IssueStatus = z.infer<typeof IssueStatusSchema>;

/** What the daemon remembers of one issue. `qitem` is its queue row, `ask` the row of a feature's decision. */
export const IssueEntrySchema = z.object({
  status: IssueStatusSchema, at: z.string(), title: z.string().optional(), author: z.string().optional(), association: z.string().optional(),
  qitem: z.string().optional(), ask: z.string().optional(), answer: z.enum(['do', 'later']).optional(), feature: z.literal(true).optional(),
  review: z.array(z.number().int().positive()).optional(), settled: z.literal(true).optional(),
  /** The bytes sent to `rig`, so a retry sends the same ones. The daemon's alone: the wire view drops it. */
  brief: z.object({ title: z.string(), text: z.string() }).optional()
});
export type IssueEntry = z.infer<typeof IssueEntrySchema>;

/** Why work does not move: told once when it starts, under `key`. */
export const IssueProblemSchema = z.object({ key: z.string(), text: z.string(), since: z.string() });
export type IssueProblem = z.infer<typeof IssueProblemSchema>;

/** As a front reads them: a value only a newer daemon knows is absent, never shown as one of these, and costs nothing else. */
const seen = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined);
const ShownWatchSchema = IssueWatchSchema.extend({
  authors: seen(IssueWatchSchema.shape.authors), wake: seen(IssueWatchSchema.shape.wake), state: seen(IssueWatchSchema.shape.state)
});
const ShownEntrySchema = IssueEntrySchema.omit({ brief: true }).extend({ status: seen(IssueStatusSchema), answer: seen(IssueEntrySchema.shape.answer) });

/** A watch as a front shows it. `held` numbers wait for their seat; `issues` is keyed by issue number. */
export const IssueWatchViewSchema = z.object({
  watch: ShownWatchSchema, baseline: z.number().int().nonnegative().optional(), lastReadAt: z.string().optional(),
  held: z.array(z.number().int().positive()), issues: z.record(z.string(), ShownEntrySchema),
  problems: z.array(IssueProblemSchema),
  instructions: z.array(z.object({ file: z.string(), own: z.boolean(), error: z.string().optional() }))
});
export type IssueWatchView = z.infer<typeof IssueWatchViewSchema>;

/** A command about the watches. `repo` names one (any form of its remote), `number` an issue of it; `imported` is the old
 *  bot's state, as read from its file; `by` names the calling session. */
export const IssuesCmdSchema = z.object({
  type: z.literal('issues.cmd'), rid: z.string().min(1).max(100),
  op: z.enum(['add', 'edit', 'pause', 'resume', 'rm', 'give', 'preview', 'list', 'import']),
  repo: z.string().min(1).max(500).optional(), watch: IssueWatchSchema.partial().optional(), number: z.number().int().positive().optional(),
  confirm: z.literal(true).optional(), imported: z.unknown().optional(), dryRun: z.literal(true).optional(),
  by: z.string().min(1).max(100).optional()
});
export type IssuesCmd = z.infer<typeof IssuesCmdSchema>;

export const IssueRefusalSchema = z.enum(['forbidden', 'unknown', 'exists', 'invalid', 'unreadable', 'failed']);
export type IssueRefusal = z.infer<typeof IssueRefusalSchema>;

/** The answer to an `issues.cmd`. `brief` and `related` are what a `preview`, or a `give` not yet confirmed, shows. */
export const IssuesResultSchema = z.object({
  type: z.literal('issues.result'), rid: z.string(), views: z.array(IssueWatchViewSchema).optional(),
  brief: z.object({ title: z.string(), text: z.string() }).optional(), related: z.string().optional(), reason: z.string().optional(),
  /** A code a reader does not know yet (a newer daemon's) still reads as a refusal: `invalid`. */
  code: IssueRefusalSchema.catch('invalid').optional()
});
export type IssuesResult = z.infer<typeof IssuesResultSchema>;

/** A snapshot without the daemon's offer of issue watches, for a front of another machine: they are set on their own. */
export function withoutIssues<T extends { type: string; daemon?: { issues?: boolean } }>(msg: T): T {
  if (msg.type !== 'snapshot' || msg.daemon?.issues === undefined) return msg;
  const { issues: _, ...daemon } = msg.daemon;
  return { ...msg, daemon };
}
