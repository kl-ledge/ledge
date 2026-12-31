// A role as a session gets it (spec 2026-12-31 §5.1, §5.3): the role, what its project adds, the project's rules, in that order.
import { join } from 'node:path';
import { ROLE_TEXT_MAX, RoleIdSchema, type RoleHead, type Tool } from '@ledge/protocol';
import { readRoleFile, roleIds, rolesHome } from './files.js';

export type RolePart = { kind: 'role' | 'complement' | 'rules'; text: string };

/** The role as `project` runs it, or why it cannot be launched: nothing is ever left out or cut in silence. */
export function resolveRole(role: string, project: string | null, home = rolesHome()): { head: RoleHead; parts: RolePart[] } | { error: string } {
  if (!RoleIdSchema.safeParse(role).success) return { error: `« ${role} » n’est pas un nom de rôle` };
  const general = readRoleFile({ kind: 'role', role }, home);
  const complement = project ? readRoleFile({ kind: 'complement', role, project }, home) : undefined;
  const rules = project ? readRoleFile({ kind: 'rules', project }, home) : undefined;
  if (!general && !complement) return { error: `le rôle « ${role} » n’existe pas : \`ledge role list\` les montre` };
  for (const [what, f] of [['le rôle', general], ['le complément du rôle', complement], ['les règles du projet', rules]] as const) {
    if (f?.error) return { error: `${what} « ${f === rules ? project : role} » ne se lit pas : ${f.error}` };
  }
  const head: RoleHead = { ...general?.head, ...complement?.head };
  if (!head.label || !head.quand) {
    return { error: general ? `le rôle « ${role} » est un ancien rôle : « quand » manque, il est à relire dans Réglages › Rôles` : `le complément « ${role} » n’a pas de rôle à compléter` };
  }
  const parts: RolePart[] = ([['role', general], ['complement', complement], ['rules', rules]] as const)
    .flatMap(([kind, f]) => { const text = f?.body.trim(); return text ? [{ kind, text }] : []; });
  const total = parts.reduce((n, p) => n + p.text.length, 0);
  if (total > ROLE_TEXT_MAX) return { error: `le rôle « ${role} » et les textes du projet font ${total} caractères ensemble, ${ROLE_TEXT_MAX} au plus` };
  return { head, parts };
}

export interface OfferedRole { id: string; label: string; quand: string; tools?: Tool[]; raison?: string }

/** Every role `project` sees, its own included: what may be launched, and what may not with why. */
export function rolesOf(project: string | null, home = rolesHome()): { offered: OfferedRole[]; refused: { id: string; error: string }[] } {
  const ids = new Set([...roleIds(join(home, 'roles')), ...(project ? roleIds(join(home, 'projets', project, 'roles')) : [])]);
  const offered: OfferedRole[] = [], refused: { id: string; error: string }[] = [];
  for (const id of [...ids].sort()) {
    const r = resolveRole(id, project, home);
    if ('error' in r) refused.push({ id, error: r.error });
    else offered.push({ id, label: r.head.label!, quand: r.head.quand!, ...(r.head.outils ? { tools: r.head.outils, ...(r.head.raison ? { raison: r.head.raison } : {}) } : {}) });
  }
  return { offered, refused };
}
/** The roles a session of `project` may launch. */
export const offeredRoles = (project: string | null, home = rolesHome()): OfferedRole[] => rolesOf(project, home).offered;

const TITLES: Record<RolePart['kind'], string> = { role: 'Rôle', complement: 'Ce que ce projet ajoute au rôle', rules: 'Règles du projet' };

/** What the agent reads: each text under its name, and which one wins. */
export const roleText = (parts: readonly RolePart[], label: string): string => [
  `Ton rôle : ${label}. Les règles du projet priment sur le rôle, et la mission que tu reçois prime sur les deux.`,
  ...parts.map(p => `## ${TITLES[p.kind]}\n${p.text}`)
].join('\n\n');
