import { formatRole, parseRole, ROLE_SOURCE_MAX, ROLE_TEXT_MAX, type Project, type RoleFile, type RoleHead, type RoleTarget } from '@ledge/protocol';
import type { Indexed } from '../settings/search';
import type { Messages } from '../i18n/lang';

export const targetKey = (t: RoleTarget): string => (t.kind === 'role' ? `role:${t.role}` : t.kind === 'rules' ? `rules:${t.project}` : `complement:${t.project}:${t.role}`);
export const sameTarget = (a: RoleTarget | null | undefined, b: RoleTarget | null | undefined): boolean => !!a && !!b && targetKey(a) === targetKey(b);
export const fileOf = (files: readonly RoleFile[], t: RoleTarget | null): RoleFile | undefined => files.find(f => sameTarget(f.target, t));

/** The id a new role's name gives it, '' when the name holds nothing an id can be made of. */
export const idFromName = (name: string): string => name.replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 40).replace(/-+$/, '');

/** What is being written on a role's page. `target` null: a new role, whose id comes from its name. `raw`: a file whose head does not
 *  read is edited whole, in `body`, so that nothing of it is dropped. `base`: the version it was made on, null when there was no file. */
export interface RoleDraft { target: RoleTarget | null; base: string | null; raw: boolean; head: RoleHead; body: string }

/** Whether the file's own head is not one Ledge reads (its text may be too long all the same). */
const unread = (f: RoleFile): boolean => f.target.kind !== 'rules' && parseRole(f.source).error !== undefined;
/** A file nothing of which could be read (a link, no right to it): it cannot be edited here. */
export const lost = (f: RoleFile): boolean => f.error !== undefined && f.source === '';

export function draftOf(target: RoleTarget | null, file: RoleFile | undefined): RoleDraft {
  if (!file) return { target, base: null, raw: false, head: {}, body: '' };
  const raw = unread(file);
  return { target, base: file.fingerprint, raw, head: raw ? {} : file.head, body: raw ? file.source : file.body };
}

const FIELDS = ['label', 'quand', 'outils', 'raison', 'autonomie', 'modeles'] as const;
const shape = (d: RoleDraft): string => JSON.stringify([d.raw, d.body, ...FIELDS.map(k => d.head[k] || null)]);
/** Whether two drafts hold the same text, whatever version each was made on. */
export const sameText = (a: RoleDraft, b: RoleDraft): boolean => shape(a) === shape(b);

export const sourceOf = (d: RoleDraft): string => (d.raw || d.target?.kind === 'rules' ? d.body : formatRole(d.head, d.body));
/** Where the draft is written; null while a new role's name gives no id. */
export function writtenTo(d: RoleDraft): RoleTarget | null {
  if (d.target) return d.target;
  const role = idFromName(d.head.label ?? '');
  return role ? { kind: 'role', role } : null;
}

const length = (f: RoleFile | undefined): number => f?.body.trim().length ?? 0;
/** The most characters one launch takes with this text in place: the role, what a project adds and its rules go together (spec §5.1). */
export function weigh(d: RoleDraft, files: readonly RoleFile[]): { total: number; project?: string; role?: string } {
  const target = writtenTo(d), mine = (d.raw ? parseRole(d.body).body : d.body).trim().length;
  if (!target) return { total: mine };
  const at = (t: RoleTarget) => (sameTarget(t, target) ? mine : length(fileOf(files, t)));
  const projects = 'project' in target ? [target.project] : [...new Set(files.flatMap(f => ('project' in f.target ? [f.target.project] : [])))];
  const rolesIn = (project: string) => ('role' in target ? [target.role] : [...new Set(files.flatMap(f => ('role' in f.target && (f.target.kind === 'role' || f.target.project === project) ? [f.target.role] : [])))]);
  let most: { total: number; project?: string; role?: string } = { total: mine };
  for (const project of projects) for (const role of rolesIn(project)) {
    const total = at({ kind: 'role', role }) + at({ kind: 'complement', role, project }) + at({ kind: 'rules', project });
    if (total > most.total) most = { total, project, role };
  }
  return most;
}

/** A role a project has of its own: a name and a use, and no general role under its id. */
export const ownRole = (head: RoleHead, target: RoleTarget | null, files: readonly RoleFile[]): boolean =>
  target?.kind === 'complement' && !!head.label && !!head.quand && !fileOf(files, { kind: 'role', role: target.role });

export const projectName = (projects: readonly Project[], id: string): string => projects.find(p => p.id === id)?.name ?? id;
export function roleName(files: readonly RoleFile[], role: string, project?: string): string {
  return fileOf(files, { kind: 'role', role })?.head.label ?? (project ? fileOf(files, { kind: 'complement', role, project })?.head.label : undefined) ?? role;
}

/** Why the draft cannot be saved, or null. */
export function problemOf(d: RoleDraft, files: readonly RoleFile[], projects: readonly Project[], r: Messages['settings']['roles']): string | null {
  if (d.raw) { const { error } = parseRole(d.body); if (error) return error; }
  const head = d.raw ? parseRole(d.body).head : d.head;
  const target = writtenTo(d);
  if (d.target === null) {
    if (!d.head.label?.trim()) return r.needName;
    if (!target) return r.noId;
    if (fileOf(files, target)) return r.taken((target as { role: string }).role);
  }
  if (target?.kind === 'role' || ownRole(fileOf(files, target)?.head ?? {}, target, files)) {
    if (!head.label?.trim()) return r.needName;
    if (!head.quand?.trim()) return r.needWhen;
  }
  if (head.outils?.length && !head.raison?.trim()) return r.needReason;
  if (sourceOf(d).length > ROLE_SOURCE_MAX) return r.fileTooLong(sourceOf(d).length, ROLE_SOURCE_MAX);
  const w = weigh(d, files);
  if (w.total > ROLE_TEXT_MAX) {
    const name = d.target === null || !w.role ? d.head.label ?? '' : roleName(files, w.role, w.project);
    return w.project ? r.tooLongIn(name, projectName(projects, w.project), w.total, ROLE_TEXT_MAX) : r.tooLong(w.total, ROLE_TEXT_MAX);
  }
  return null;
}

/** What « Chercher un réglage » finds in the list: each role and each text, as its row says them. */
export function roleEntries(files: readonly RoleFile[], projects: readonly Project[], r: Messages['settings']['roles']): Indexed[] {
  return files.map(f => {
    const t = f.target;
    const card = 'project' in t ? projectName(projects, t.project) : f.old ? r.old : r.everywhere;
    if (t.kind === 'rules') return { label: r.rules, card };
    const own = t.kind === 'role' || ownRole(f.head, t, files);
    return { label: own ? f.head.label ?? t.role : r.also(roleName(files, t.role, 'project' in t ? t.project : undefined)), hint: f.error ?? (own ? f.head.quand : f.body.trim().split('\n')[0]) ?? '', card };
  });
}
