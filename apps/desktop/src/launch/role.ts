import { useCallback, useEffect, useState } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import { ROLE_TEXT_MAX, TOOL_AUTONOMIES, type OmpApproval, type RoleFile, type RoleHead, type Tool } from '@ledge/protocol';
import { askRole } from '../roles/useRoles';

/** Why the daemon would refuse a role: which of its texts cannot be read and the reason, or their length once together. */
export interface RoleProblem { part: 'role' | 'complement' | 'rules' | 'total'; why: string }
/** A role « Nouvelle session » offers: its head as a launch takes it, and whether the project adds its rules. One with a `problem` is
 *  shown and cannot be launched. */
export interface OfferedRole { id: string; label: string; head: RoleHead; rules: boolean; problem?: RoleProblem }

/** The roles the daemon would launch in `project` (its resolveRole): the general ones with what the project adds, and the project's own. */
export function rolesFor(files: readonly RoleFile[], project: string | null): OfferedRole[] {
  const rules = files.find(f => f.target.kind === 'rules' && f.target.project === project);
  const mine = files.filter(f => f.target.kind === 'role' || (f.target.kind === 'complement' && f.target.project === project));
  const byId = new Map<string, RoleFile[]>();
  // The general role first: what the project adds goes over it.
  for (const f of [...mine].sort((a, b) => Number(a.target.kind !== 'role') - Number(b.target.kind !== 'role'))) {
    const { role } = f.target as { role: string };
    byId.set(role, [...(byId.get(role) ?? []), f]);
  }
  return [...byId].flatMap(([id, parts]) => {
    const head: RoleHead = Object.assign({}, ...parts.map(p => p.head));
    const broken = parts.find(p => p.error) ?? (rules?.error ? rules : undefined);
    const total = [...parts, ...(rules ? [rules] : [])].reduce((n, p) => n + p.body.trim().length, 0);
    const problem: RoleProblem | undefined = broken ? { part: broken.target.kind, why: broken.error! } : total > ROLE_TEXT_MAX ? { part: 'total', why: String(total) } : undefined;
    // An old role, or a complement with nothing to complete, is no role yet; an unreadable one may lack anything.
    if (!parts.some(p => p.error) && (!head.label || !head.quand)) return [];
    return [{ id, label: head.label ?? id, head, rules: !!rules?.body.trim(), ...(problem ? { problem } : {}) }];
  }).sort((a, b) => a.label.localeCompare(b.label));
}

/** The role files of `machine`, null until they are read, `failed` when they could not be, and `reload` to ask again; null as a machine asks nothing. Another machine's are read once: only this
 *  one's daemon says when they change. */
export function useRoleFiles(client: DaemonClient, machine: string | null): { files: readonly RoleFile[] | null; failed: boolean; reload(): void } {
  const [read, setRead] = useState<{ machine: string; files: readonly RoleFile[] | null } | null>(null);
  const [asks, setAsks] = useState(0);
  const reload = useCallback(() => setAsks(n => n + 1), []);
  useEffect(() => {
    if (machine === null) return;
    let asked = 0;
    const load = () => {
      const mine = ++asked;
      void askRole(client, rid => ({ type: 'role.list', rid, machineId: machine })).then(r => { if (mine === asked) setRead(old => (r?.files ? { machine, files: r.files } : old?.machine === machine ? old : { machine, files: null })); });
    };
    load();
    const off = client.onMessage(m => { if (m.type === 'role.changed' && machine === 'local') load(); });
    return () => { asked = -1; off(); };
  }, [client, machine, asks]);
  const mine = read?.machine === machine ? read : null;
  return { files: mine?.files ?? null, failed: mine !== null && mine.files === null, reload };
}

/** OMP's approval mode for a role's autonomy, as its daemon passes it. */
export const approvalOf = (head: RoleHead | undefined): OmpApproval => (head?.autonomie === 'auto' ? 'yolo' : head?.autonomie === 'modifs' ? 'write' : 'always-ask');

/** Whether the role leaves `tool` out. */
export const leavesOut = (head: RoleHead | undefined, tool: Tool): boolean => !!head?.outils?.length && !head.outils.includes(tool);

/** Whether `tool` can hold the role's autonomy: the daemon refuses the launch otherwise. */
export const holds = (head: RoleHead | undefined, tool: Tool): boolean => !head?.autonomie || TOOL_AUTONOMIES[tool].includes(head.autonomie);
