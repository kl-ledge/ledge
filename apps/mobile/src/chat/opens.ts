import type { CardTarget } from '@ledge/ui/thread/cards';
import type { PhoneSession } from '@ledge/protocol';
import { href } from '../router';
import type { MobileState } from '../state/store';

/**
 * Where a card leads on this phone, or null when it has no screen for it: a card never opens on nothing. A routine goes by its
 * name, which only its session makes unique: the one that wakes this thread's session or was created by it, else the only one of
 * that name; none when several are left. A task has no screen here yet; the PRs left the phone.
 */
export function openHref(target: CardTarget, state: Pick<MobileState, 'routines'>, of: Pick<PhoneSession, 'id' | 'name'>): string | null {
  if (target.kind !== 'routine') return null;
  const named = state.routines?.filter(r => r.name === target.name) ?? [];
  const own = named.filter(r => r.target.name === of.name || (r.createdBy.kind === 'session' && r.createdBy.id === of.id));
  const [routine, ...others] = own.length ? own : named;
  return routine && !others.length ? href({ name: 'routines', routine: routine.id }) : null;
}
