// Writing, deleting and going back over the role files (roles spec 2026-12-31 §5.4): only after the owner's yes, never over a version the
// change was not made on, never a text no session could be launched with. The former version always goes to `.historique` first.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ProjectIdSchema, RoleIdSchema, ROLE_SOURCE_MAX, ROLE_TEXT_MAX, type RoleFile, type RoleTarget, type RoleVersion } from '@ledge/protocol';
import { redact } from '../daemon/forge/run.js';
import { fingerprint, pathOf, readRoleFile, readRoleFiles, roleFileOf, rolesHome } from './files.js';
import { writePrivate } from './texts.js';

/** The versions kept of one file. */
const KEPT = 20;
/** The author of a version Ledge did not write. */
export const BY_HAND = 'à la main';

export type Refusal = { reason: string; code: 'stale' | 'invalid'; current: RoleFile | null };
export interface RoleChange { target: RoleTarget; base: string | null; /** Who wrote it, as the history shows it. */ by: string; at: string }

/** Whether a text holds what looks like a secret. `redact` hides any word after « token »: in a role's prose only one that could be one counts. */
export function secretLike(text: string): boolean {
  const prose = text.replace(/\b(?:Bearer|token|Basic)\s+([^\s'"]+)/gi, (all, word: string) => (word.length < 12 || !/\d/.test(word) ? word : all));
  return redact(prose) !== prose || /\bsk-[\w-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(text);
}

const STALE: Record<'changed' | 'gone' | 'there', string> = {
  changed: 'le fichier a changé depuis : compare avec sa version actuelle', gone: 'le fichier n’existe plus', there: 'le fichier existe déjà'
};
/** The refusal of a change made on another version than the file's own, or on one that cannot be read; else undefined. */
function stale(o: Pick<RoleChange, 'target' | 'base'>, home: string): Refusal | undefined {
  const current = readRoleFile(o.target, home) ?? null;
  // A link, a file too long or one Ledge may not read: what would be replaced is unknown, and could not go to the history.
  if (current?.error && !current.source) return { code: 'invalid', current, reason: `le fichier actuel ne se lit pas : ${current.error}` };
  if ((current?.fingerprint ?? null) === o.base) return undefined;
  return { code: 'stale', current, reason: STALE[!current ? 'gone' : o.base === null ? 'there' : 'changed'] };
}

/** Why `source` cannot be this target's file: it would not launch, alone or with what any project adds. */
export function invalid(target: RoleTarget, source: string, home = rolesHome()): string | undefined {
  if (secretLike(source)) return 'cela ressemble à un secret : un rôle dit où il est, jamais sa valeur';
  if (source.length > ROLE_SOURCE_MAX) return `le fichier fait ${source.length} caractères, ${ROLE_SOURCE_MAX} au plus`;
  const next = roleFileOf(target, source, '');
  if (next.error) return next.error;
  const files = readRoleFiles(home);
  const has = (kind: RoleTarget['kind'], role?: string, project?: string) => files.find(f => f.target.kind === kind && (role === undefined || ('role' in f.target && f.target.role === role)) && (project === undefined || ('project' in f.target && f.target.project === project)));
  if (target.kind === 'role' && (!next.head.label || !next.head.quand)) return `« ${next.head.label ? 'quand' : 'label'} » manque`;
  if (target.kind === 'complement' && !(next.head.label && next.head.quand) && !has('role', target.role)) return `le rôle « ${target.role} » n’existe pas : il faut « label » et « quand » pour un rôle propre à ce projet`;
  // Every launch this text takes part in, with it in place of the file's.
  const size = (f: RoleFile | undefined) => f?.body.trim().length ?? 0;
  const mine = next.body.trim().length;
  const projects = 'project' in target ? [target.project] : [...new Set(files.flatMap(f => ('project' in f.target ? [f.target.project] : [])))];
  const roles = 'role' in target ? [target.role] : [...new Set(files.flatMap(f => ('role' in f.target && (f.target.kind === 'role' || f.target.project === target.project) ? [f.target.role] : [])))];
  for (const project of projects) for (const role of roles) {
    const total = (target.kind === 'role' ? mine : size(has('role', role))) + (target.kind === 'complement' ? mine : size(has('complement', role, project))) + (target.kind === 'rules' ? mine : size(has('rules', undefined, project)));
    if (total > ROLE_TEXT_MAX) return `le rôle « ${role} » ferait ${total} caractères avec les textes du projet ${project}, ${ROLE_TEXT_MAX} au plus`;
  }
  return undefined;
}

/** A target's folder of former versions, beside its files: `roles/.historique/<rôle>`, `projets/<id>/.historique/…`. */
function historyDir(t: RoleTarget, home: string): string {
  const file = pathOf(t, home); // checks the ids
  if (t.kind === 'role') return join(dirname(file), '.historique', t.role);
  const base = join(home, 'projets', ProjectIdSchema.parse(t.project), '.historique');
  return t.kind === 'rules' ? join(base, 'instructions') : join(base, 'roles', t.role);
}

/** Who wrote the file as it is now: kept beside its history, with the fingerprint it had, so a change by hand is not signed by another. */
const authorFile = (dir: string) => join(dir, 'auteur.json');
function authorOf(dir: string, file: RoleFile): { by: string; at: string } {
  try {
    const a = JSON.parse(readFileSync(authorFile(dir), 'utf8')) as { fingerprint?: unknown; by?: unknown; at?: unknown };
    if (a.fingerprint === file.fingerprint && typeof a.by === 'string' && typeof a.at === 'string') return { by: a.by, at: a.at };
  } catch { /* none: written by hand */ }
  return { by: BY_HAND, at: file.modifiedAt };
}

const versions = (dir: string): string[] => { try { return readdirSync(dir).filter(n => /^[\dTZ-]+(?:\.\d+)?\.md$/.test(n)).sort().reverse(); } catch { return []; } };
/** A version's first line, taken off when it is read back: its author and date. */
const HEADER = /^<!-- ledge (\{.*\}) -->\n/;

/** Puts the file as it is in its history; the oldest beyond twenty go. */
function archive(target: RoleTarget, at: string, home: string): void {
  const current = readRoleFile(target, home);
  if (!current) return;
  const dir = historyDir(target, home);
  // The exact file, even one Ledge cannot read as a role.
  const source = readFileSync(pathOf(target, home), 'utf8');
  const stamp = at.replace(/[:.]/g, '-');
  let name = `${stamp}.md`;
  for (let n = 1; existsSync(join(dir, name)); n++) name = `${stamp}.${n}.md`;
  // `>` cannot close the comment early: JSON keeps it escaped.
  writePrivate(join(dir, name), `<!-- ledge ${JSON.stringify(authorOf(dir, current)).replace(/>/g, '\\u003e')} -->\n${source}`);
  for (const old of versions(dir).slice(KEPT)) rmSync(join(dir, old), { force: true });
}

/** The former versions of a file, the last one first; a deleted file's too. */
export function roleHistory(target: RoleTarget, home = rolesHome()): RoleVersion[] {
  const dir = historyDir(target, home);
  return versions(dir).flatMap(n => {
    try {
      const text = readFileSync(join(dir, n), 'utf8'); const m = HEADER.exec(text);
      const by = m ? JSON.parse(m[1]!) as { by?: unknown; at?: unknown } : {};
      return [{ at: typeof by.at === 'string' ? by.at : '', by: typeof by.by === 'string' ? by.by : BY_HAND, source: m ? text.slice(m[0].length) : text }];
    } catch { return []; }
  });
}

/** Why a text would not be written, or undefined. */
export function changeRefusal(o: Pick<RoleChange, 'target' | 'base'> & { source: string }, home = rolesHome()): Refusal | undefined {
  const late = stale(o, home);
  if (late) return late;
  const why = invalid(o.target, o.source, home);
  return why ? { code: 'invalid', reason: why, current: readRoleFile(o.target, home) ?? null } : undefined;
}

/** The files deleted since, that their history can bring back. */
export function deletedRoles(home = rolesHome()): RoleTarget[] {
  const ids = (dir: string, valid: (n: string) => boolean): string[] => { try { return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && valid(e.name)).map(e => e.name).sort(); } catch { return []; } };
  const isRole = (n: string) => RoleIdSchema.safeParse(n).success;
  const all: RoleTarget[] = [
    ...ids(join(home, 'roles', '.historique'), isRole).map(role => ({ kind: 'role' as const, role })),
    ...ids(join(home, 'projets'), n => ProjectIdSchema.safeParse(n).success).flatMap((project): RoleTarget[] => [
      { kind: 'rules', project }, ...ids(join(home, 'projets', project, '.historique', 'roles'), isRole).map(role => ({ kind: 'complement' as const, role, project }))])
  ];
  return all.filter(t => !readRoleFile(t, home) && versions(historyDir(t, home)).length);
}

export function saveRole(o: RoleChange & { source: string }, home = rolesHome()): { file: RoleFile } | Refusal {
  const why = changeRefusal(o, home);
  if (why) return why;
  archive(o.target, o.at, home);
  writePrivate(pathOf(o.target, home), o.source);
  writePrivate(authorFile(historyDir(o.target, home)), JSON.stringify({ fingerprint: fingerprint(o.source), by: o.by, at: o.at }));
  return { file: readRoleFile(o.target, home)! };
}

/** Deletes a file, a role with what every project adds to it; all of it stays in its history. */
export function deleteRole(o: RoleChange, home = rolesHome()): { removed: RoleTarget[] } | Refusal {
  const late = stale(o, home);
  if (late) return late;
  if (o.base === null) return { code: 'stale', current: null, reason: STALE.gone };
  const { target } = o;
  const removed = [target, ...(target.kind === 'role' ? readRoleFiles(home).map(f => f.target).filter(t => t.kind === 'complement' && t.role === target.role) : [])];
  // All archived before the first one goes: a full disk stops the whole.
  for (const t of removed) archive(t, o.at, home);
  for (const t of removed) { rmSync(pathOf(t, home)); rmSync(authorFile(historyDir(t, home)), { force: true }); }
  return { removed };
}
