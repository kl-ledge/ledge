import { log } from '../../log.js';
import { diffProblems, type Problem } from './health.js';
import type { Outbox } from './outbox.js';
import type { IssueRig } from './rig.js';
import type { Told } from './state.js';

/**
 * Tells the owner each problem once when it starts and once when it ends. Each occurrence is saved with its time before its news
 * is sent, and that time is in the news' key: a retry finds the same row, and a later occurrence makes a new one.
 */

export interface Telling {
  told: Told; current: Array<Problem & { issues?: number[]; cause?: string }>;
  /** Whether a key's source was read this time: a problem not seen is over only then. */ read: (key: string) => boolean;
  /** Names the watch, or the machine, in the news' key. */ scope: string;
  url: (key: string) => string; may: () => boolean;
}

/** The problems that are on, those not told yet included. */
export const openOf = (told: Told): Told => Object.fromEntries(Object.entries(told).filter(([, t]) => !t.over));

/** What is kept of a problem besides its key. */
const said = ({ key: _, ...p }: Telling['current'][number]): Omit<Telling['current'][number], 'key'> => p;

export async function tell(t: Telling, d: { rig: IssueRig; outbox: Outbox; now: () => number; /** Called once OpenRig took the news that a problem started, never for its end. */ alert?: (text: string, scope: string, key: string) => void }): Promise<void> {
  const { told, scope } = t, at = new Date(d.now()).toISOString();
  const { raise, clear } = diffProblems(openOf(told), t.current, t.read);
  for (const p of raise) {
    // One that ended and is back before its end was told is a new occurrence, told anew.
    told[p.key] = { at, ...said(p), untold: true };
    log(`issues: ${scope} ${p.key}: ${p.text.split('\n')[0]}`);
  }
  // Until it is told, a problem follows what is true now, such as how many issues wait.
  let changed = raise.length + clear.length > 0;
  for (const p of t.current) {
    const known = told[p.key]!;
    if (known.untold && known.text !== p.text) { Object.assign(known, said(p)); changed = true; }
  }
  for (const key of clear) {
    const known = told[key]!;
    if (known.untold || !known.cleared) delete told[key]; else known.over = at;
    log(`issues: ${scope} ${key}: over`);
  }
  if (changed) d.outbox.save();

  for (const [key, known] of Object.entries(told)) {
    const text = known.over ? known.cleared : known.untold && known.text;
    if (!text) continue;
    const taken = await d.outbox.send(t.may, () => d.rig.news(text, t.url(key), `${scope}:${key}:${known.at}${known.over ? ':over' : ''}`));
    // OpenRig does not answer, or the watch was just paused: the rest would fail the same way.
    if (!taken) return;
    if (known.over) delete told[key]; else delete known.untold;
    if (!known.over) d.alert?.(text.split('\n')[0]!, scope, key);
    d.outbox.save();
  }
}
