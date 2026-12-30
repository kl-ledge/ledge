import { RIG_CLOSED_STATES } from '@ledge/protocol';
import { refusedBy, unreadIssue, type Waits } from './held.js';
import type { createIntake, Fresh } from './intake.js';
import type { Outbox } from './outbox.js';
import type { IssueRig } from './rig.js';
import type { KeptWatch } from './state.js';
import type { createWork } from './work.js';

/** The feature requests, which are the owner's to pick: put to them, their answers read, and proposed again when reopened. */

export const numbersOf = (kept: KeptWatch, test: (e: KeptWatch['issues'][string]) => boolean): number[] =>
  Object.entries(kept.issues).filter(([, e]) => test(e)).map(([n]) => Number(n));

export const closedRow = (row: { state: string; pickup?: string }): boolean =>
  row.pickup === 'terminal' || (RIG_CLOSED_STATES as readonly string[]).includes(row.state);

export function createFeatures(d: {
  rig: IssueRig; outbox: Outbox; work: ReturnType<typeof createWork>; intake: ReturnType<typeof createIntake>;
  isOn: (kept: KeptWatch) => boolean; now: () => number;
}) {
  const { rig, outbox, work, intake, isOn, now } = d;
  const iso = (): string => new Date(now()).toISOString();

  /** The owner's answers to the feature requests put to them. */
  async function readAnswers(kept: KeptWatch, nodes: unknown): Promise<void> {
    for (const e of Object.values(kept.issues)) {
      if (e.status !== 'proposed' || !e.ask || e.answer) continue;
      if (!isOn(kept)) return;
      const row = await rig.row(e.ask);
      if (!row && !Array.isArray(nodes)) return;
      // A row closed without an answer is left for later, never asked again.
      const answer = row?.answer ?? (row && closedRow(row) ? 'later' : undefined);
      if (!answer) continue;
      e.answer = answer;
      outbox.save();
    }
  }

  /** An issue closed before it was given, then opened again, is new. A feature is proposed again, under the same ask: one that
   *  can no longer be answered is left for the owner to give by hand. */
  async function reopen(kept: KeptWatch, fresh: Fresh): Promise<void> {
    for (const n of numbersOf(kept, e => e.status === 'closed')) {
      const issue = fresh.issues.get(n), { answer: _, ...e } = kept.issues[n]!;
      if (!issue || issue.closed) continue;
      if (e.ask) {
        const row = await rig.row(e.ask);
        if (!row) continue;
        kept.issues[n] = { ...e, status: 'proposed', at: iso(), ...(row.answer || closedRow(row) ? { answer: 'later' } : {}) };
      } else if (e.feature) kept.issues[n] = { ...e, status: 'proposed', at: iso(), asking: true };
      else {
        delete kept.issues[n];
        // Newer entries may push it further than a read goes: it stays in reach until it is settled.
        if (kept.floor !== undefined) kept.floor = Math.min(kept.floor, n - 1);
      }
      outbox.save();
    }
  }

  /** Puts the new feature requests to the owner. */
  async function askOwner(kept: KeptWatch, waits: Waits, fresh: Fresh, nodes: unknown): Promise<void> {
    for (const n of numbersOf(kept, e => e.asking === true)) {
      const read = await intake.current(kept.watch.origin, fresh, n);
      if (!read.ok) {
        unreadIssue(waits, kept, n, read.error, now());
        continue;
      }
      if (read.value.closed) {
        const { asking: _, ...e } = kept.issues[n]!;
        kept.issues[n] = { ...e, status: 'closed', at: iso() };
        outbox.save();
        continue;
      }
      const asked = await work.ask(kept, read.value, () => isOn(kept));
      if (!asked) return;
      if (asked.ok) continue;
      // OpenRig does not answer at all: that holds every issue, and is told as such.
      if (!Array.isArray(nodes)) return;
      refusedBy(waits, kept, n, { reason: asked.reason, giving: false }, now());
    }
  }

  return { readAnswers, reopen, askOwner };
}
