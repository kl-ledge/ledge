import { redact } from '../forge/run.js';
import { log } from '../../log.js';
import type { issuesJournal, KeptState } from './state.js';

/** The one way to a `rig` call that creates a row: what the daemon knows is on disk first, so a crash repeats the same row. */
export interface Outbox {
  save(): void;
  /** Runs `call` once the state is on disk, if `may` still holds then; undefined when it did not run. */
  send<T>(may: () => boolean, call: () => Promise<T>): Promise<T | undefined>;
}

export function createOutbox(journal: ReturnType<typeof issuesJournal>, state: KeptState): Outbox {
  return {
    save: () => journal.save(state),
    async send(may, call) {
      try { await journal.flush(); } catch (e) {
        log(`issues: nothing sent, the state is not on disk: ${redact((e as Error).message)}`);
        return undefined;
      }
      return may() ? call() : undefined;
    }
  };
}
