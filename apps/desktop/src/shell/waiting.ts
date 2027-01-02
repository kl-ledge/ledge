import type { Session } from '@ledge/protocol';
import type { Wait } from '../list/time';
import { dotOf } from '../nav/agents';
import { asksUser, NO_ASKERS, type Askers } from '../tasks/requests';

const ms = (iso: string) => Date.parse(iso) || 0;

/** The sessions that wait for the user (a permission, a question, or a request in `askers`; not offline), the oldest wait first: since the wait began
 *  (the shell's `waits`, as the List's « depuis »), else the last activity. */
export function waitingSessions(sessions: readonly Session[], waits: ReadonlyMap<string, Wait>, askers: Askers = NO_ASKERS): Session[] {
  const since = (s: Session) => ms(waits.get(s.id)?.since ?? askers.get(s.id) ?? s.lastActivityAt);
  return sessions.filter(s => { const d = dotOf(s); return d === 'approval' || d === 'question' || asksUser(s, askers); }).sort((a, b) => since(a) - since(b));
}
