import type { FleetRoutine } from '@ledge/fleet';
import type { Session } from '@ledge/protocol';
import type { CardTarget } from '@ledge/ui/thread/cards';
import type { ShownPr } from '../forge/useForge';
import { routineRef } from '../routines/model';

/** The tab a card of a session's thread opens: its routine (a name, on the thread's machine), or its request (its address, else
 *  its number, among the session's own first). Null when that is no longer one thing Ledge knows: the card then opens nothing. */
export function cardTab(target: Exclude<CardTarget, { kind: 'task' }>, session: Pick<Session, 'id' | 'machineId'>, routines: readonly FleetRoutine[], prs: readonly ShownPr[]): { kind: 'routine' | 'pr'; ref: string } | null {
  if (target.kind === 'routine') {
    const named = routines.filter(r => r.machineId === (session.machineId ?? 'local') && r.name === target.name);
    return named.length === 1 ? { kind: 'routine', ref: routineRef(named[0]!) } : null;
  }
  const same = prs.filter(p => (target.url ? p.url === target.url : p.ref === target.ref));
  const hit = same.find(p => p.sessions.includes(session.id)) ?? (same.length === 1 ? same[0] : undefined);
  return hit ? { kind: 'pr', ref: hit.id } : null;
}
