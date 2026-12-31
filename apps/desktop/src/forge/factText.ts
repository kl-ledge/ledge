import type { PrFact, PrSection } from '@ledge/protocol';
import type { Messages } from '../i18n/messages';
import { personName } from './names';

/** A fact of `prFact` in words, the same in the table and on the page. `target`: the branch it goes into; `me`: the user's own login there. */
export function factText(f: PrFact, t: Messages, target: string, me?: string): string {
  const x = t.forge.fact;
  switch (f.kind) {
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
export function factTone(f: PrFact): 'ok' | 'bad' | 'info' | undefined {
  switch (f.kind) {
    case 'conflict': case 'failed': return 'bad';
    case 'approvedByMe': case 'ready': case 'merged': return 'ok';
    case 'agent': case 'texts': case 'running': return 'info';
    default: return undefined;
  }
}

/** What a shortcut does: open the page, hand the request to an agent, run the pipeline again, choose a reviewer, merge, have it reviewed. */
export type PrGesture = 'open' | 'delegate' | 'rerun' | 'reviewer' | 'merge' | 'review';

/** The one shortcut a fact offers in its section, when `can` has it (the gestures this version and the request's machine allow). */
export function factAction(f: PrFact, section: PrSection, can: ReadonlySet<PrGesture>): PrGesture | null {
  const own = section === 'mine';
  const g: PrGesture | null = f.kind === 'agent' || f.kind === 'texts' ? 'open'
    : f.kind === 'notApprovedByMe' ? 'review'
    : !own ? null
    : f.kind === 'conflict' ? 'delegate'
    : f.kind === 'failed' ? (f.infra ? 'rerun' : 'delegate')
    : f.kind === 'approvals' && f.noReviewer ? 'reviewer'
    : f.kind === 'ready' ? 'merge' : null;
  return g && can.has(g) ? g : null;
}
