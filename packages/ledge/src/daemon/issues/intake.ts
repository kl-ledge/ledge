import { log } from '../../log.js';
import { redact, type ForgeRun } from '../forge/run.js';
import type { Outbox } from './outbox.js';
import { githubRepo, readIssue, readIssues, type Issue, type Read } from './reader.js';
import type { KeptEntry, KeptWatch } from './state.js';
import { entryOf, isFeature } from './work.js';

/** What a pass takes in from GitHub: the issues above the floor, read with a backoff, and what each new one is. */

export const PASS_MS = 120_000;
const BACKOFF_MAX_MS = 10 * 60_000;
const COLLABORATORS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

type FailureKind = 'missing' | 'unauthenticated' | 'error';
/** How the reads of a watch go since the daemon started. */
export interface Reading {
  lastReadAt?: string;
  failure?: { since: number; count: number; until: number; kind: FailureKind; error: string };
}

/** What one read found. `top` and `low`: the highest and lowest numbers seen, pull requests included.
 *  `oldest`: the last issue reached. */
export interface Fresh { issues: Map<number, Issue>; truncated: boolean; top: number; low: number; oldest?: number }

/** Whether an issue recorded as closed before it was given is open again, and so new, whatever its number. A feature is not: it is
 *  proposed again. */
export const isBack = (e: KeptEntry | undefined, issue: Issue): boolean => e?.status === 'closed' && !e.ask && !e.feature && !issue.closed;

export function createIntake(d: { forge: ForgeRun; signedIn: () => Promise<Set<string>>; outbox: Outbox; now: () => number }) {
  const { outbox, now } = d;

  /** The issues down to the floor; null when they were not read. */
  async function read(kept: KeptWatch, reading: Reading): Promise<Fresh | null> {
    const { origin } = kept.watch, at = now(), floor = kept.floor ?? kept.baseline;
    // A timer may fire a little early.
    if (reading.failure && at < reading.failure.until - 1000) return null;
    const failed = (kind: FailureKind, error: string): null => {
      const count = (reading.failure?.count ?? 0) + 1;
      reading.failure = { since: reading.failure?.since ?? at, count, until: at + Math.min(BACKOFF_MAX_MS, PASS_MS * 2 ** (count - 1)), kind, error };
      log(`issues: ${origin} not read: ${redact(error)}`);
      return null;
    };
    const host = githubRepo(origin)?.host;
    const hosts = await d.signedIn().catch(() => new Set<string>());
    if (!host || !hosts.has(host)) return failed('unauthenticated', `gh n’est pas connecté à ${host ?? origin}`);
    // Pull requests share the numbering and are left out of the answer: their numbers are seen only here.
    let top = 0, low = Infinity;
    const r = await readIssues(d.forge, origin, n => {
      top = Math.max(top, n);
      low = Math.min(low, n);
      // Nothing is left out between the floor and the number just above it.
      return floor === undefined || n <= floor + 1;
    });
    if (!r.ok) return failed(r.kind, r.error);
    delete reading.failure;
    reading.lastReadAt = new Date(now()).toISOString();
    const numbers = r.value.issues.map(i => i.number);
    return {
      issues: new Map(r.value.issues.map(i => [i.number, i])), truncated: r.value.truncated,
      top: Math.max(top, ...numbers), low: Math.min(low, ...numbers), ...(numbers.length ? { oldest: Math.min(...numbers) } : {})
    };
  }

  /** Sorts the new issues: closed, left out, a feature to ask, or, returned, one to give. */
  function classify(kept: KeptWatch, fresh: Fresh): number[] {
    const { watch, issues } = kept, toGive: number[] = [], t = now();
    for (const issue of fresh.issues.values()) {
      if (!isBack(issues[issue.number], issue) && (issue.number <= kept.baseline! || issues[issue.number])) continue;
      // Before anything else: an issue closed by mistake is often opened again at once.
      if (t - Date.parse(issue.createdAt) < watch.graceMinutes * 60_000) continue;
      if (issue.closed) issues[issue.number] = entryOf(issue, 'closed', t);
      else if (watch.authors === 'collaborators' && !COLLABORATORS.has(issue.association)) {
        issues[issue.number] = { ...entryOf(issue, 'skipped', t), untold: true };
      } else if (isFeature(watch, issue)) {
        issues[issue.number] = { ...entryOf(issue, 'proposed', t), feature: true, asking: true };
      } else {
        toGive.push(issue.number);
        continue;
      }
      outbox.save();
    }
    return toGive;
  }

  /** An issue as GitHub has it now. */
  async function current(origin: string, fresh: Fresh, n: number): Promise<Read<Issue>> {
    const seen = fresh.issues.get(n);
    if (seen) return { ok: true, value: seen };
    const r = await readIssue(d.forge, origin, n);
    if (r.ok) fresh.issues.set(n, r.value);
    return r;
  }

  /** Raises the floor to just under the first issue not settled. */
  function raiseFloor(kept: KeptWatch, fresh: Fresh): void {
    if (fresh.truncated) return;
    const unsettled = [...fresh.issues].filter(([n, issue]) => {
      const e = kept.issues[n];
      return isBack(e, issue) || (n > kept.baseline! && (!e || e.status === 'giving' || e.asking));
    }).map(([n]) => n);
    const floor = Math.max(kept.floor ?? kept.baseline!, unsettled.length ? Math.min(...unsettled) - 1 : fresh.top);
    if (floor === kept.floor) return;
    kept.floor = floor;
    outbox.save();
  }

  /** Once the owner knows which issues were left out, they are theirs to give: the next reads stop above them. */
  function leaveOlder(kept: KeptWatch, fresh: Fresh): void {
    kept.floor = Math.max(kept.floor ?? kept.baseline!, (fresh.oldest ?? fresh.low) - 1);
    outbox.save();
  }

  return { read, classify, current, raiseFloor, leaveOlder };
}
