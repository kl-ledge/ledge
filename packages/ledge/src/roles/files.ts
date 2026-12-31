// The role files of this machine (spec 2026-12-31 §5.1): `roles/<rôle>.md`, and for each project `projets/<id>/instructions.md` and
// `projets/<id>/roles/<rôle>.md`, under ~/.ledge. Read whole at each use: a file edited by hand is seen at once.
import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRole, ProjectIdSchema, ROLE_TEXT_MAX, RoleIdSchema, type RoleFile, type RoleTarget } from '@ledge/protocol';
import { paths } from '../paths.js';

export const rolesHome = (): string => paths().dir;

/** Where a target's file is. Only checked ids make a path: anything else throws. */
export function pathOf(t: RoleTarget, home = rolesHome()): string {
  const project = t.kind === 'role' ? undefined : join(home, 'projets', ProjectIdSchema.parse(t.project));
  if (t.kind === 'rules') return join(project!, 'instructions.md');
  return join(project ?? home, 'roles', `${RoleIdSchema.parse(t.role)}.md`);
}

/** A file's version, over its exact text: what a change was made on. */
export const fingerprint = (source: string): string => createHash('sha256').update(source, 'utf8').digest('hex');

/** A file far past any role is not read at all. */
const FILE_MAX = 256 * 1024;

/** One role file read with its own errors; whether a complement has a role is `readRoleFiles`'s to say. */
export function roleFileOf(target: RoleTarget, source: string, modifiedAt: string): RoleFile {
  // A project's rules are plain text: a line `---` at their top is a line, not a head.
  const { head, body, error } = target.kind === 'rules' ? { head: {}, body: source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), error: undefined } : parseRole(source);
  const long = body.trim().length;
  const why = error ?? (long > ROLE_TEXT_MAX ? `le texte fait ${long} caractères, ${ROLE_TEXT_MAX} au plus` : undefined)
    ?? (target.kind === 'role' && head.quand && !head.label ? '« label » manque' : undefined);
  return { target, source, fingerprint: fingerprint(source), head, body, modifiedAt, ...(why ? { error: why } : {}), ...(!why && target.kind === 'role' && !head.quand ? { old: true as const } : {}) };
}

/** One target's file now; undefined when there is none. An unreadable one is a file with its error. */
export function readRoleFile(target: RoleTarget, home = rolesHome()): RoleFile | undefined {
  const path = pathOf(target, home);
  let modifiedAt = new Date(0).toISOString();
  try {
    // As the lists do: a link would show one file under two names, and a save would replace the link.
    const st = lstatSync(path);
    if (st.isSymbolicLink()) return { ...roleFileOf(target, '', st.mtime.toISOString()), error: 'c’est un lien symbolique : mets-y le fichier lui-même' };
    modifiedAt = st.mtime.toISOString();
    if (st.size > FILE_MAX) return { ...roleFileOf(target, '', modifiedAt), error: `le fichier fait ${st.size} octets, bien plus qu’un rôle` };
    return roleFileOf(target, readFileSync(path, 'utf8'), modifiedAt);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    const { old: _o, ...file } = roleFileOf(target, '', modifiedAt);
    return { ...file, error: `fichier illisible (${(e as NodeJS.ErrnoException).code ?? 'erreur'})` };
  }
}

/** The names in a folder, sorted; no link is followed and a missing folder has none. */
const names = (dir: string, kind: 'isFile' | 'isDirectory'): string[] => {
  try { return readdirSync(dir, { withFileTypes: true }).filter(e => e[kind]()).map(e => e.name).sort(); } catch { return []; }
};
export const roleIds = (dir: string): string[] => names(dir, 'isFile').flatMap(n => (n.endsWith('.md') && RoleIdSchema.safeParse(n.slice(0, -3)).success ? [n.slice(0, -3)] : []));

/** Every role file of the machine: the roles, then each project's rules and complements. A file whose name is not a role's is left out. */
export function readRoleFiles(home = rolesHome()): RoleFile[] {
  const read = (t: RoleTarget): RoleFile[] => { const f = readRoleFile(t, home); return f ? [f] : []; };
  const general = roleIds(join(home, 'roles'));
  return [
    ...general.flatMap(role => read({ kind: 'role', role })),
    ...names(join(home, 'projets'), 'isDirectory').filter(p => ProjectIdSchema.safeParse(p).success).flatMap(project => [
      ...read({ kind: 'rules', project }),
      ...roleIds(join(home, 'projets', project, 'roles')).flatMap(role => read({ kind: 'complement', role, project })).map(f => {
        const t = f.target as Extract<RoleTarget, { kind: 'complement' }>;
        // With a name and a use of its own it is a role of this project; without them it completes nothing.
        return general.includes(t.role) || (f.head.label && f.head.quand) ? f : { ...f, orphan: true as const, error: f.error ?? `il complète le rôle « ${t.role} », qui n’existe pas` };
      })
    ])
  ];
}
