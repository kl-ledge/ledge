import { redact } from '../forge/run.js';
import { log } from '../../log.js';
import type { IssueProblem } from '@ledge/protocol';
import { paths } from '../../paths.js';
import { unwritten } from './notices.js';
import type { issuesJournal, KeptState } from './state.js';

/** The one way to a `rig` call that creates a row: what the daemon knows is on disk first, so a crash repeats the same row. */
export interface Outbox {
  save(): void;
  /** Writes the state again if the last write failed; whether it is on disk. */
  written(): Promise<boolean>;
  /** Why nothing can be sent: the state is not on disk. */
  problem(): IssueProblem | undefined;
  /** Runs `call` once the state is on disk, if `may` still holds then; undefined when it did not run. */
  send<T>(may: () => boolean, call: () => Promise<T>): Promise<T | undefined>;
}

export function createOutbox(journal: ReturnType<typeof issuesJournal>, state: KeptState, now: () => number): Outbox {
  let problem: IssueProblem | undefined;
  async function written(): Promise<boolean> {
    try {
      await journal.flush();
      problem = undefined;
      return true;
    } catch (e) {
      const why = redact((e as Error).message);
      log(`issues: nothing sent, the state is not on disk: ${why}`);
      problem = { key: 'state', text: unwritten(paths().issues, why), since: problem?.since ?? new Date(now()).toISOString() };
      return false;
    }
  }
  return {
    written, problem: () => problem,
    save: () => journal.save(state),
    async send(may, call) {
      return await written() && may() ? call() : undefined;
    }
  };
}
