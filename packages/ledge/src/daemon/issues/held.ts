import { createHash } from 'node:crypto';
import { log } from '../../log.js';
import { HELD_MS } from './gate.js';
import type { Problem } from './health.js';
import { rigOf, stuckIssues } from './notices.js';
import type { KeptWatch, Told } from './state.js';
import { openOf } from './tell.js';
import { issuesUrl } from './work.js';

/** The issues held for a cause of their own, whatever the seat does: OpenRig refuses them, or GitHub gives them no more. */

/** An issue held without a break for causes that keep changing is told after this time. */
const CHANGING_MS = 2 * HELD_MS;
const CHANGING = 'la raison change à chaque essai';

/** `since`: when this cause began; `from`: when the issue began to wait, whatever the causes. Both are absent while a refused
 *  giving does not count, as one from before the seat stopped says nothing of now. `tried`: its last try. */
interface Wait { why: string; todo: string; giving: boolean; tried: number; since?: number; from?: number }
export type Waits = Map<number, Wait>;

function wait(waits: Waits, n: number, w: Pick<Wait, 'why' | 'todo' | 'giving'>, now: number): void {
  const last = waits.get(n);
  waits.set(n, { ...w, tried: now, since: last?.why === w.why ? last.since ?? now : now, from: last?.from ?? now });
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
  for (const w of waits.values()) {
    if (!w.giving) continue;
    delete w.since;
    delete w.from;
  }
}

/** The machine slept, or its clock was set: what counted starts again, and so do the turns, since a try dated in the future
 *  would leave its issue last until then. */
export function restartWaits(waits: Waits, now: number): void {
  for (const w of waits.values()) {
    w.tried = 0;
    if (w.since !== undefined) w.since = w.from = now;
  }
}

/** In the order to try them: those never refused, then the one refused the longest ago, so none holds back another. */
export const tryOrder = (waits: Waits, numbers: number[]): number[] =>
  [...numbers].sort((a, b) => (waits.get(a)?.tried ?? 0) - (waits.get(b)?.tried ?? 0) || a - b);

/** Whether an issue waits for nothing Ledge has to do. */
export const settled = (e: KeptWatch['issues'][string] | undefined): boolean =>
  e !== undefined && e.status !== 'giving' && !e.asking && !(e.status === 'proposed' && e.answer === 'do');

/** One problem for the issues that share a cause, once it lasts, and one for those whose cause keeps changing. It names its
 *  issues: one that joins them later is told in a problem of its own, unless the first is not told yet. */
export function heldProblems(kept: KeptWatch, waits: Waits, now: number): Array<Problem & { issues: number[]; cause: string }> {
  const open = Object.entries(openOf(kept.told)).filter(([key]) => key.startsWith('held:'));
  const counted = [...waits].flatMap(([n, w]) => (w.since === undefined || w.from === undefined ? [] : [{ ...w, n, since: w.since, from: w.from }]));
  type Counted = (typeof counted)[number];
  const problem = (cause: string, group: Counted[], lasts: boolean, why: string): Array<Problem & { issues: number[]; cause: string }> => {
    const untold = open.find(([, t]) => t.untold && t.cause === cause);
    if (!group.length || !(untold || lasts)) return [];
    const before = (untold?.[1].issues ?? []).filter(n => !settled(kept.issues[n]));
    const issues = [...new Set([...before, ...group.map(w => w.n)])].sort((a, b) => a - b);
    // The cause can quote someone else's text: the key holds only its hash.
    const key = untold?.[0] ?? `held:${issues[0]}:${createHash('sha256').update(cause).digest('hex').slice(0, 8)}`;
    return [{ ...stuckIssues(kept.watch.origin, key, issues, why, group[0]!.todo), issues, cause }];
  };

  const causes = new Map<string, Counted[]>();
  for (const w of counted) {
    if (open.some(([, t]) => !t.untold && t.cause === w.why && t.issues?.includes(w.n))) continue;
    causes.set(w.why, [...(causes.get(w.why) ?? []), w]);
  }
  const same = [...causes].flatMap(([cause, group]) => problem(cause, group, group.some(w => now - w.since >= HELD_MS), cause));
  const named = new Set([...same.flatMap(p => p.issues), ...open.flatMap(([, t]) => (t.untold && t.cause === CHANGING ? [] : t.issues ?? []))]);
  const changing = counted.filter(w => w.since !== w.from && !named.has(w.n)).sort((a, b) => b.tried - a.tried);
  return [...same, ...problem(CHANGING, changing, changing.some(w => now - w.from >= CHANGING_MS), `${CHANGING}, la dernière est : ${changing[0]?.why}`)];
}

/** Whether every issue of a told problem is settled. */
export const heldOver = (kept: KeptWatch, t: Told[string] | undefined): boolean => (t?.issues ?? []).every(n => settled(kept.issues[n]));
