// What a session is told of roles when it starts (spec 2026-12-31 §5.3): its own, read again each time, and those it may launch.
import { projectOf, ROLES_TOLD, type Projects, type Session } from '@ledge/protocol';
import { readProjects } from '../daemon/projects.js';
import { gitInfo } from '../daemon/git.js';
import { log } from '../log.js';
import { offeredRoles, resolveRole, roleText, type OfferedRole } from './assemble.js';
import { rolesHome } from './files.js';
import { keepText, keptText } from './texts.js';

/** The project a session's texts come from. Its repository's origin is read from git when its record has none yet (#160). */
export async function roleProject(s: Pick<Session, 'cwd'> & Partial<Pick<Session, 'id' | 'repoId' | 'repoPath'>>, projects: Projects = readProjects()): Promise<string | null> {
  const known = projectOf(s, projects);
  if (known || s.repoId) return known;
  const git = await gitInfo(s.cwd).catch(() => null);
  return git ? projectOf({ ...s, ...git }, projects) : null;
}

/** A session's role as it is now, else the text it was last given, with why. */
export function roleNow(o: { session?: string | undefined; role: string; project: string | null }): { text?: string; error?: string } {
  const r = resolveRole(o.role, o.project);
  if (!('error' in r)) return { text: roleText(r.parts, r.head.label ?? o.role) };
  const kept = o.session ? keptText(o.session) : undefined;
  return { error: r.error, ...(kept ? { text: kept } : {}) };
}

/** When and how to propose a better text (§5.4): told only to a session that has a role. */
const proposeLines = (role: string, project: string | null): string => [
  'Quand l\'utilisateur te corrige sur un point qui vaudra la prochaine fois, propose-le :',
  `copie le fichier ${rolesHome()}/roles/${role}.md${project ? ` (ou ${rolesHome()}/projets/${project}/roles/${role}.md pour ce projet seul, ${rolesHome()}/projets/${project}/instructions.md pour ses règles)` : ''} dans un fichier à toi (\`ledge role show ${role} --source\` l'affiche si tu ne peux pas le lire), corrige-le en entier, puis lance`,
  `\`ledge role propose ${role} --file <chemin> --why "<raison>"\`${project ? ` (avec \`--project ${project}\` pour ce projet seul ; \`ledge role propose --instructions --project ${project} --file <chemin> --why "<raison>"\` pour ses règles ; \`--new\` si le fichier n'existe pas)` : ''}.`,
  'L\'utilisateur valide avant que rien ne change : n\'écris jamais toi-même dans ces dossiers.'
].join(' ');

/** A role's text with how to correct it: the whole of what its session reads. */
export const roleBlock = (role: string, project: string | null, text: string): string => `${text}\n\n${proposeLines(role, project)}`;

const offeredLine = (r: OfferedRole): string => `- ${r.id} — quand : ${r.quand}${r.tools ? ` — seulement sur ${r.tools.join(', ')}${r.raison ? ` (${r.raison})` : ''}` : ''}`;
/** What replaces the list in an answer that has no room for it. */
export const ROLES_SHORT = 'Des rôles sont prêts pour lancer une autre session : `ledge role list` les montre.';

export function rolesList(project: string | null): string {
  const roles = offeredRoles(project);
  if (!roles.length) return '';
  return [
    'Rôles prêts pour lancer une autre session, sans récrire ses consignes : `ledge start <rôle> -- "<mission>"` (`--tool <outil>`, `--model <modèle>`, `--name <nom>`, `--cwd <dossier>` au besoin) :',
    ...roles.slice(0, ROLES_TOLD).map(offeredLine),
    ...(roles.length > ROLES_TOLD ? [`- et ${roles.length - ROLES_TOLD} autre(s) : \`ledge role list\``] : [])
  ].join('\n');
}

/**
 * The role block of a session: its text (read again, and kept), a warning when that text is not the file's or is missing, and the
 * list of the roles it may launch. `role` left out: a session without one, or one the daemon has not recorded yet, found by its kept text.
 */
export function sessionRoles(o: { session?: string | undefined; role?: string | undefined; project: string | null }): { text?: string; warning?: string; list: string } {
  const list = rolesList(o.project);
  if (!o.role) { const kept = o.session ? keptText(o.session) : undefined; return { ...(kept ? { text: kept } : {}), list }; }
  const now = roleNow({ ...o, role: o.role });
  if (!now.text) return { list, warning: `Ledge t'a lancé avec le rôle « ${o.role} », mais son texte est introuvable (${now.error}). N'entreprends rien sans lui : arrête-toi et dis-le.` };
  if (now.error) return { list, text: now.text, warning: `Le fichier de ton rôle ne se lit plus (${now.error}) : voici le dernier texte que Ledge t'a donné. Continue avec lui, et signale-le.` };
  if (o.session) try { keepText(o.session, now.text); } catch (e) { log(`role text of ${o.session} not kept: ${(e as Error).message}`); }
  return { list, text: roleBlock(o.role, o.project, now.text) };
}

/** The same in one text, for the tools whose hook gives them none (OMP's command line, Cursor Agent's first prompt). */
export const roleTold = (r: { text?: string; warning?: string }, list = ''): string => [r.warning, r.text, list].filter(Boolean).join('\n\n');

/** The parts of a hook's answer joined. Those with a `short` form give way to it while the whole is over `max`: in order, the `late` ones after the others. */
export function fitContext(parts: readonly { text: string; short?: string; late?: number }[], max = 10_000): string {
  const kept = parts.filter(p => p.text).map(p => ({ ...p }));
  const join = () => kept.map(p => p.text).join('\n');
  for (const p of [...kept].sort((a, b) => (a.late ?? 0) - (b.late ?? 0))) { if (join().length <= max) break; if (p.short !== undefined && p.short.length < p.text.length) p.text = p.short; }
  return join();
}
