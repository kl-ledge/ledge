import type { PullRequest } from './forge.js';

/**
 * Where a request stands, as one fact (docs/superpowers/specs/2026-12-31-mr-pr-design.md, « La colonne État »): the same for the table's
 * last column and the page's banner. Facts only: nothing here says whose move it is.
 */

/** The section a request is listed in: the account's own, those it reviews, and those only a session follows. */
export type PrSection = 'mine' | 'review' | 'followed';
export function sectionOf(pr: Pick<PullRequest, 'roles'>): PrSection {
  const roles = pr.roles ?? [];
  if (roles.includes('author')) return 'mine';
  if (roles.includes('reviewer')) return 'review';
  return roles.includes('assignee') ? 'mine' : 'followed';
}

export type PrFact =
  /** An agent the request was given to is at work, or its texts wait to be read. */
  | { kind: 'agent'; name: string } | { kind: 'texts'; count: number }
  | { kind: 'draft' } | { kind: 'conflict' }
  /** `infra`: the failure is not the code's, so running the pipeline again may be enough. */
  | { kind: 'failed'; job?: string; infra: boolean }
  | { kind: 'changes'; by: string[] } | { kind: 'threads'; count: number } | { kind: 'running' }
  | { kind: 'approvals'; given: number; required: number; noReviewer: boolean }
  /** `reason`: the forge's own code, or `pipeline_skip` for a pipeline that was cancelled or skipped. */
  | { kind: 'approvedByMe' } | { kind: 'blocked'; reason: string } | { kind: 'ready' } | { kind: 'notApprovedByMe' }
  | { kind: 'merged' } | { kind: 'closed' };

/** The first of the facts that is true, in the spec's order. `desk`: what the owner's agents are doing on it. */
export function prFact(pr: PullRequest, desk: { agent?: string; texts?: number } = {}): PrFact {
  if (pr.state === 'merged' || pr.state === 'closed') return { kind: pr.state };
  if (desk.agent) return { kind: 'agent', name: desk.agent };
  if (desk.texts) return { kind: 'texts', count: desk.texts };
  if (pr.state === 'draft') return { kind: 'draft' };
  if (pr.conflict) return { kind: 'conflict' };
  if (pr.pipeline === 'fail') return { kind: 'failed', ...(pr.failed ? { job: pr.failed.job } : {}), infra: pr.failed?.infra === true };
  if (pr.changesBy?.length) return { kind: 'changes', by: pr.changesBy };
  if (pr.openThreads > 0) return { kind: 'threads', count: pr.openThreads };
  if (pr.pipeline === 'run' || pr.pipeline === 'wait') return { kind: 'running' };
  if (sectionOf(pr) === 'review') return pr.me !== undefined && pr.approvedBy?.includes(pr.me) ? { kind: 'approvedByMe' } : { kind: 'notApprovedByMe' };
  const { given, required } = pr.approvals;
  // `mergeable` sums up everything but the pipeline: with the other reasons ruled out above, what is left is the review.
  const short = required !== undefined && given < required;
  if (short || (!pr.mergeable && !pr.blocked)) {
    if (!short && required !== undefined) return { kind: 'changes', by: [] };
    return { kind: 'approvals', given, required: required ?? given + 1, noReviewer: pr.reviewers?.length === 0 && !pr.approvedBy?.length };
  }
  if (pr.blocked) return { kind: 'blocked', reason: pr.blocked };
  return pr.pipeline === 'skip' ? { kind: 'blocked', reason: 'pipeline_skip' } : { kind: 'ready' };
}

/** How long a request stays among the active ones after its last movement. */
export const ACTIVE_DAYS = 7;
/** A date to the second: two reads of one request may write the same date with and without its milliseconds. */
const second = (at: string): number => Math.floor(Date.parse(at) / 1000);
/** Whether « Actives » shows it: it moved less than ACTIVE_DAYS ago, and since it was hidden (`hiddenAt`: its `updatedAt` then). */
export const isActive = (pr: Pick<PullRequest, 'updatedAt'>, now: number, hiddenAt?: string): boolean =>
  now - Date.parse(pr.updatedAt) < ACTIVE_DAYS * 24 * 60 * 60_000 && (hiddenAt === undefined || second(pr.updatedAt) !== second(hiddenAt));
