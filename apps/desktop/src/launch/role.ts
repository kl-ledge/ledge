import { useEffect, useState } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import type { OmpApproval, RoleFile, RoleHead, Tool } from '@ledge/protocol';
import { askRole } from '../roles/useRoles';

/** A role « Nouvelle session » offers: its head as a launch takes it, and whether the project adds its rules. */
export interface OfferedRole { id: string; label: string; head: RoleHead; rules: boolean }

/** The roles the daemon would launch in `project` (its resolveRole): the general ones with what the project adds, and the project's own. */
export function rolesFor(files: readonly RoleFile[], project: string | null): OfferedRole[] {
  const rules = files.find(f => f.target.kind === 'rules' && f.target.project === project);
  if (rules?.error) return [];
  const mine = files.filter(f => f.target.kind === 'role' || (f.target.kind === 'complement' && f.target.project === project));
  const byId = new Map<string, RoleFile[]>();
  // The general role first: what the project adds goes over it.
  for (const f of [...mine].sort((a, b) => Number(a.target.kind !== 'role') - Number(b.target.kind !== 'role'))) {
    const { role } = f.target as { role: string };
    byId.set(role, [...(byId.get(role) ?? []), f]);
  }
  return [...byId].flatMap(([id, parts]) => {
    const head: RoleHead = Object.assign({}, ...parts.map(p => p.head));
    return parts.some(p => p.error) || !head.label || !head.quand ? [] : [{ id, label: head.label, head, rules: !!rules?.body.trim() }];
  }).sort((a, b) => a.label.localeCompare(b.label));
}

/** The role files of `machine`, null while they are read; null as a machine asks nothing. Another machine's are read once: only this
 *  one's daemon says when they change. */
export function useRoleFiles(client: DaemonClient, machine: string | null): readonly RoleFile[] | null {
  const [read, setRead] = useState<{ machine: string; files: readonly RoleFile[] } | null>(null);
  useEffect(() => {
    if (machine === null) return;
    let asked = 0;
    const load = () => {
      const mine = ++asked;
      void askRole(client, rid => ({ type: 'role.list', rid, machineId: machine })).then(r => { if (mine === asked && r?.files) setRead({ machine, files: r.files }); });
    };
    load();
    const off = client.onMessage(m => { if (m.type === 'role.changed' && machine === 'local') load(); });
    return () => { asked = -1; off(); };
  }, [client, machine]);
  return read && read.machine === machine ? read.files : null;
}

/** OMP's approval mode for a role's autonomy, as its daemon passes it. */
export const approvalOf = (head: RoleHead | undefined): OmpApproval => (head?.autonomie === 'auto' ? 'yolo' : head?.autonomie === 'modifs' ? 'write' : 'always-ask');

/** Whether the role leaves `tool` out. */
export const leavesOut = (head: RoleHead | undefined, tool: Tool): boolean => !!head?.outils?.length && !head.outils.includes(tool);
