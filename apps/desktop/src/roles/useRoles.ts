import { useCallback, useEffect, useRef, useState } from 'react';
import type { DaemonClient, MachineState } from '@ledge/fleet';
import type { ClientMessage, RoleFile, RoleResult, RoleTarget, RoleVersion } from '@ledge/protocol';
import { sameTarget } from './model';

/** How long a `role.result` is waited for; past it, null. */
export const ROLE_TIMEOUT_MS = 8000;
export type RoleAnswered = RoleResult | null;
let seq = 0;

/** One `role.*` request to the local daemon. */
export function askRole(client: DaemonClient, make: (rid: string) => ClientMessage): Promise<RoleAnswered> {
  return new Promise(resolve => {
    const rid = `role-${Date.now()}-${++seq}`;
    const done = (r: RoleAnswered) => { clearTimeout(timer); off(); resolve(r); };
    const off = client.onMessage(m => { if (m.type === 'role.result' && m.rid === rid) done(m); });
    const timer = setTimeout(() => done(null), ROLE_TIMEOUT_MS);
    client.send(make(rid));
  });
}

export interface RolesState {
  /** `outdated`: this machine's Ledge has no roles; nothing is asked of it. */
  status: 'loading' | 'ready' | 'failed' | 'outdated';
  files: readonly RoleFile[];
  /** The files gone since, whose versions can bring them back. */
  deleted: readonly RoleTarget[];
  remove(target: RoleTarget, base: string | null): Promise<RoleAnswered>;
  /** Writes a text as it is, whatever is being written on the page (going back to a version). */
  save(target: RoleTarget, source: string, base: string | null): Promise<RoleAnswered>;
  history(target: RoleTarget): Promise<readonly RoleVersion[] | null>;
}

/** This machine's role files (roles spec §5.4), read again when one changed. `on`: false asks nothing. */
export function useRoles(client: DaemonClient, machines: readonly MachineState[], on = true): RolesState {
  const local = machines.find(m => m.id === 'local');
  const outdated = !!local?.daemon && !local.daemon.roles;
  const reach = on && !!local?.daemon?.roles && local.ready;
  const [state, setState] = useState<Pick<RolesState, 'files' | 'deleted'> & { status: 'loading' | 'ready' | 'failed' }>({ status: 'loading', files: [], deleted: [] });
  const asked = useRef(0);
  const load = useCallback(() => {
    const mine = ++asked.current;
    void askRole(client, rid => ({ type: 'role.list', rid })).then(r => {
      if (mine !== asked.current) return;
      if (r?.files) setState({ status: 'ready', files: r.files, deleted: r.deleted ?? [] });
      else setState(s => (s.status === 'ready' ? s : { ...s, status: 'failed' }));
    });
  }, [client]);
  useEffect(() => {
    if (!reach) return;
    load();
    const off = client.onMessage(m => {
      // A refusal on a file that is gone names none: the list says which.
      if (m.type === 'role.changed' || (m.type === 'role.result' && m.code === 'stale' && m.current === null)) load();
      // A write's answer holds the file as it is now, and a refusal the one that stood in its way: shown at once, before the list comes.
      else if (m.type === 'role.result' && m.deleted === undefined && (m.files || m.current)) {
        const next = m.files ?? [m.current!];
        setState(s => (s.status !== 'ready' ? s : { ...s, files: [...s.files.filter(f => !next.some(n => sameTarget(n.target, f.target))), ...next], deleted: s.deleted.filter(t => !next.some(n => sameTarget(n.target, t))) }));
      }
    });
    return () => { asked.current++; off(); };
  }, [client, load, reach]);
  const save = useCallback((target: RoleTarget, source: string, base: string | null) => askRole(client, rid => ({ type: 'role.save', rid, target, source, base })), [client]);
  const remove = useCallback((target: RoleTarget, base: string | null) => askRole(client, rid => ({ type: 'role.delete', rid, target, base })), [client]);
  const history = useCallback((target: RoleTarget) => askRole(client, rid => ({ type: 'role.history', rid, target })).then(r => r?.versions ?? null), [client]);
  return { ...state, status: outdated ? 'outdated' : state.status, save, remove, history };
}
