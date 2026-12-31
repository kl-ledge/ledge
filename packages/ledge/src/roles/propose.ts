// What a session proposes about a role's text (roles spec 2026-12-31 §5.4): checked before the user is asked, written only on their yes,
// and only while the file is the one they saw.
import type { Autonomy, PhoneRoleProposal, RoleFile, RoleHead, RoleProposal } from '@ledge/protocol';
import { PENDING_MAX, readAnswer } from '../brain/write.js';
import { readRoleFile, roleFileOf, rolesHome } from './files.js';
import { hiddenIn } from '../visible.js';
import { changeRefusal, saveRole, secretLike } from './write.js';

export interface RoleAnswer { yes: boolean; source?: string | undefined; /** The fingerprint of the file the user was shown. */ base: string | null }

/** Why a proposal is not put to the user, or undefined. `pending`: its session's own, open now. */
export function checkRoleProposal(p: RoleProposal, pending: number, home = rolesHome()): string | undefined {
  if (pending >= PENDING_MAX) return `trop de propositions en attente (${PENDING_MAX} au plus) : attends que l'utilisateur réponde`;
  // The user accepts what they read: nothing may be hidden from the screen that shows it. A byte order mark opens some editors' files.
  const hidden = hiddenIn(p.source.replace(/^\uFEFF/, '')) ?? hiddenIn(p.why);
  if (hidden) return `un caractère invisible ou de contrôle (${hidden}) cacherait une partie du texte à l'utilisateur : retire-le`;
  if (secretLike(p.why)) return 'la raison ressemble à un secret';
  if (readRoleFile(p.target, home)?.source === p.source) return 'rien ne change : c’est déjà le texte du fichier';
  return changeRefusal(p, home)?.reason;
}

const RANK: Record<Autonomy, number> = { demander: 0, modifs: 1, auto: 2 };
/** The head as a launch takes it: a complement's fields over its role's. */
const effective = (p: RoleProposal, own: RoleHead | undefined, home: string): RoleHead => ({ ...(p.target.kind === 'complement' ? readRoleFile({ kind: 'role', role: p.target.role }, home)?.head : {}), ...own });
const WORDS: readonly [string, (h: RoleHead) => string][] = [
  ['nom', h => h.label ?? 'aucun'], ['quand', h => h.quand ?? 'non dit'], ['outils', h => h.outils?.join(', ') || 'tous'], ['raison', h => h.raison ?? 'aucune'],
  ['autonomie', h => h.autonomie ?? 'celle de l’outil'], ['modèles', h => Object.entries(h.modeles ?? {}).map(([t, m]) => `${t} : ${m}`).join(', ') || 'ceux des outils']
];
/** What the proposed head changes, in words; a wider autonomy says so. */
function headChanges(p: RoleProposal, before: RoleFile | undefined, home: string): string[] {
  if (p.target.kind === 'rules') return [];
  const [was, is] = [effective(p, before?.head, home), effective(p, roleFileOf(p.target, p.source, '').head, home)];
  // Left to the tool, its own setting may ask less than « demander » or « modifs » did.
  const wider = is.autonomie ? RANK[is.autonomie] > (was.autonomie ? RANK[was.autonomie] : 0) : was.autonomie !== 'auto';
  return WORDS.flatMap(([name, say]) => (say(was) === say(is) ? [] : [`${name} : ${say(was)} → ${say(is)}${name === 'autonomie' && wider ? ' (plus large)' : ''}`]));
}

const labelOf = (p: RoleProposal, home: string): string => (p.target.kind === 'rules' ? '' : effective(p, (readRoleFile(p.target, home) ?? roleFileOf(p.target, p.source, '')).head, home).label ?? p.target.role);
const of = (name: string): string => (/^[aeiouy]/i.test(name.normalize('NFD')) ? `d’${name}` : `de ${name}`);

/** The decision put to the user, its text left to the fronts that show the two versions. */
export function roleTask(p: RoleProposal, project: string | undefined, home = rolesHome()): { title: string; text: string } {
  const before = readRoleFile(p.target, home);
  const label = labelOf(p, home);
  const title = p.target.kind === 'rules' ? `Changer les règles ${of(project ?? p.target.project)} ?`
    : p.target.kind === 'complement' ? `Changer le rôle ${label} pour ${project ?? p.target.project} ?` : `${before ? 'Changer' : 'Créer'} le rôle ${label} ?`;
  // A new role's head is all new: the fronts show it whole.
  const changes = before || p.target.kind === 'complement' ? headChanges(p, before, home) : headChanges(p, before, home).filter(l => l.startsWith('autonomie') || l.startsWith('outils'));
  return { title, text: [p.why, ...(changes.length ? ['', ...changes] : []), '', 'oui — écrire ce texte, l’ancien reste dans l’historique', 'non — ne rien changer'].join('\n') };
}

/** A proposal as a screen away from this PC reads it: the file as it is now, what is proposed, and what the head changes. */
export function proposalView(p: RoleProposal, project: string | undefined, home = rolesHome()): PhoneRoleProposal {
  const now = readRoleFile(p.target, home);
  const base = now?.fingerprint ?? null;
  return { label: labelOf(p, home), ...('project' in p.target ? { project: project ?? p.target.project } : {}), ...(now ? {} : { create: true as const }), ...(base === p.base ? {} : { moved: true as const }),
    before: now?.source ?? null, source: p.source, base, changes: headChanges(p, now, home) };
}

/** The user answered: what its author is told, or why nothing could be written and the question stands. Synchronous, as the task's close. */
export function answerRole(p: RoleProposal, answer: string | RoleAnswer, by: string, at: string, home = rolesHome()): { result: string } | { reason: string } {
  const said = typeof answer === 'string' ? readAnswer(answer) : undefined;
  if (said ? !said.yes : !(answer as RoleAnswer).yes) return { result: typeof answer === 'string' ? `rien n’est écrit : l’utilisateur a répondu « ${answer.trim().slice(0, 200)} »` : 'rien n’est écrit : l’utilisateur a refusé' };
  // A plain « oui » comes from a front that did not show the text (the phone, an older Desktop): nobody accepts what they have not read.
  if (typeof answer === 'string') return { reason: 'le texte proposé se lit avant d’être accepté : mets Ledge à jour, ou lance `ledge decide` dans un terminal' };
  const a = answer;
  const source = a.source ?? p.source, edited = source !== p.source;
  const r = saveRole({ target: p.target, source, base: a.base, by: edited ? `${by}, corrigé par toi` : by, at }, home);
  if ('reason' in r) return { reason: r.reason };
  const what = p.target.kind === 'rules' ? 'les règles du projet sont à jour' : `le rôle ${labelOf({ ...p, source }, home)} est à jour`;
  return { result: `écrit : ${what}${edited ? ', corrigé par l’utilisateur' : ''}` };
}
