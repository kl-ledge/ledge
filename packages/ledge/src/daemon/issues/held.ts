import { createHash } from 'node:crypto';
import { log } from '../../log.js';
import { HELD_MS } from './gate.js';
import type { Problem } from './health.js';
import { rigOf, stuckIssues } from './notices.js';
import type { KeptWatch, Told } from './state.js';
import { openOf } from './tell.js';
import { issuesUrl } from './work.js';

/** The issues held for a cause of their own, whatever the seat does: OpenRig refuses them, or GitHub gives them no more. */

/** `since` is absent while the cause does not count: a giving refused before the seat stopped says nothing of now. */
interface Wait { why: string; todo: string; giving: boolean; since?: number }
export type Waits = Map<number, Wait>;

function wait(waits: Waits, n: number, w: Omit<Wait, 'since'>, now: number): void {
  waits.set(n, { ...w, since: waits.get(n)?.since ?? now });
}

/** OpenRig refused the row of an issue: its `giving` to the seat, or its ask to the owner. */
export function refusedBy(waits: Waits, kept: KeptWatch, n: number, o: { reason: string; giving: boolean }, now: number): void {
  const { origin, seat } = kept.watch;
  log(`issues: ${origin} #${n} refused: ${o.reason}`);
  wait(waits, n, { why: o.reason, todo: `Pour voir l’état du rig : rig ps --nodes --rig ${rigOf(seat)}`, giving: o.giving }, now);
}

/** An issue GitHub gave before and gives no more, such as one moved to another repository. */
export function unreadIssue(waits: Waits, kept: KeptWatch, n: number, error: string, now: number): void {
  wait(waits, n, { why: `GitHub ne donne plus le contenu demandé (${error})`, todo: `Regarde sur GitHub : ${issuesUrl(kept.watch.origin)}`, giving: false }, now);
}

/** The seat cannot work: its refusals count again from the first one after its return. */
export function pauseGivings(waits: Waits): void {
  for (const w of waits.values()) if (w.giving) delete w.since;
}

/** Whether an issue waits for nothing Ledge has to do. */
export const settled = (e: KeptWatch['issues'][string] | undefined): boolean =>
  e !== undefined && e.status !== 'giving' && !e.asking && !(e.status === 'proposed' && e.answer === 'do');

/** One problem for the issues that share a cause, once it lasts. It names its issues: one that joins them later is told in a
 *  problem of its own, unless the first is not told yet. */
export function heldProblems(kept: KeptWatch, waits: Waits, now: number): Array<Problem & { issues: number[]; cause: string }> {
  const open = Object.entries(openOf(kept.told)).filter(([key]) => key.startsWith('held:'));
  const told = (n: number, why: string): boolean => open.some(([, t]) => !t.untold && t.cause === why && t.issues?.includes(n));
  const causes = new Map<string, Array<[number, Wait & { since: number }]>>();
  for (const [n, w] of waits) {
    if (w.since === undefined || told(n, w.why)) continue;
    causes.set(w.why, [...(causes.get(w.why) ?? []), [n, { ...w, since: w.since }]]);
  }
  return [...causes].flatMap(([cause, group]) => {
    const untold = open.find(([, t]) => t.untold && t.cause === cause);
    if (!untold && !group.some(([, w]) => now - w.since >= HELD_MS)) return [];
    const before = (untold?.[1].issues ?? []).filter(n => !settled(kept.issues[n]));
    const issues = [...new Set([...before, ...group.map(([n]) => n)])].sort((a, b) => a - b);
    // The cause can quote someone else's text: the key holds only its hash.
    const key = untold?.[0] ?? `held:${issues[0]}:${createHash('sha256').update(cause).digest('hex').slice(0, 8)}`;
    return [{ ...stuckIssues(kept.watch.origin, key, issues, cause, group[0]![1].todo), issues, cause }];
  });
}

/** Whether every issue of a told problem is settled. */
export const heldOver = (kept: KeptWatch, t: Told[string] | undefined): boolean => (t?.issues ?? []).every(n => settled(kept.issues[n]));
