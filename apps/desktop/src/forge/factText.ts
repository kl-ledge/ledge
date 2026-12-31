import { prFact, type Mandate, type PrFact, type PrSection, type PullRequest } from '@ledge/protocol';
import type { Messages } from '../i18n/messages';
import { personName } from './names';

/** What an agent the request was handed to adds to its facts: who works on it, and the merge that waits (« Fusionner ensuite »). */
export type DeskFact = PrFact | { kind: 'working'; name?: string; review: boolean } | { kind: 'waits'; name?: string } | { kind: 'planned'; running: boolean; missing: number };
/** An agent has it now: it cannot be handed over again. */
export const isWorking = (m: Mandate | null | undefined): boolean => m?.state === 'cloning' || m?.state === 'working';
/** The one fact of a request, the owner's desk included; `texts`: how many of its agent's texts are to sort; `waits`: the
 *  agent that has it waits for the owner's answer. */
export function deskFact(pr: PullRequest, { mandate, texts = 0, waits = false }: { mandate?: Mandate | null; texts?: number; waits?: boolean }): DeskFact {
  if (pr.state === 'merged' || pr.state === 'closed') return prFact(pr);
  if (mandate && isWorking(mandate)) return waits ? { kind: 'waits', name: mandate.name } : { kind: 'working', name: mandate.name, review: mandate.kind === 'review' };
  // One that waits for an agent that stopped will not come: what is to do shows instead.
  if (!texts && mandate?.mergeAfter?.state === 'waiting' && mandate.state === 'done') return { kind: 'planned', running: pr.pipeline === 'run' || pr.pipeline === 'wait', missing: Math.max(0, (pr.approvals.required ?? 0) - pr.approvals.given) };
  return prFact(pr, { texts });
}

/** A fact in words, the same in the table and on the page. `target`: the branch it goes into; `me`: the user's own login there. */
export function factText(f: DeskFact, t: Messages, target: string, me?: string): string {
  const x = t.forge.fact;
  switch (f.kind) {
    case 'working': return (f.review ? x.reviews : x.agent)(f.name ?? t.forge.deleg.fresh);
    case 'waits': return x.waits(f.name ?? t.forge.deleg.fresh);
    case 'planned': return x.planned(f.running, f.missing);
    case 'agent': return x.agent(f.name);
    case 'texts': return x.texts(f.count);
    case 'conflict': return x.conflict(target);
    case 'failed': return !f.job ? x.failed : f.infra === 'runner' ? x.noRunner(f.job) : f.infra ? x.systemError(f.job) : x.failedJob(f.job);
    case 'changes': return x.changes(f.by.map(who => (who === me ? t.forge.byYou : personName(who))).join(', '));
    case 'threads': return x.threads(f.count);
    case 'approvals': return x.approvals(f.given, f.required, f.noReviewer);
    case 'blocked': return x.blocked(x.reasons[f.reason] ?? f.reason.replaceAll('_', ' '));
    default: return x[f.kind];
  }
}

/** The colour of a fact: what failed, what is done, what is going on; none for the rest. */
export function factTone(f: DeskFact): 'ok' | 'bad' | 'info' | undefined {
  switch (f.kind) {
    case 'conflict': case 'failed': return 'bad';
    case 'approvedByMe': case 'ready': case 'merged': return 'ok';
    case 'agent': case 'working': case 'waits': case 'planned': case 'texts': case 'running': return 'info';
    default: return undefined;
  }
}

/** What a shortcut does: open the page, hand the request to an agent, run the pipeline again, choose a reviewer, merge, have it reviewed. */
export type PrGesture = 'open' | 'delegate' | 'rerun' | 'reviewer' | 'merge' | 'review';

/** The one shortcut a fact offers in its section, when `can` has it (the gestures this version and the request's machine allow). */
export function factAction(f: DeskFact, section: PrSection, can: ReadonlySet<PrGesture>): PrGesture | null {
  const own = section === 'mine';
  const g: PrGesture | null = f.kind === 'agent' || f.kind === 'working' || f.kind === 'waits' || f.kind === 'texts' ? 'open'
    : f.kind === 'notApprovedByMe' ? 'review'
    : !own ? null
    : f.kind === 'conflict' || f.kind === 'threads' ? 'delegate'
    : f.kind === 'failed' ? (f.infra ? 'rerun' : 'delegate')
    : f.kind === 'approvals' && f.noReviewer ? 'reviewer'
    : f.kind === 'ready' ? 'merge' : null;
  return g && can.has(g) ? g : null;
}
