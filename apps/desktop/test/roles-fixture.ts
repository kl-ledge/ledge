import { createHash } from 'node:crypto';
import { formatRole, parseRole, type RoleFile, type RoleHead, type RoleTarget } from '@ledge/protocol';

/** A role file as the daemon reads it; its fingerprint is made of its text. */
export function roleFile(target: RoleTarget, head: RoleHead, body: string, extra: Partial<RoleFile> = {}): RoleFile {
  const source = extra.source ?? (target.kind === 'rules' ? body : formatRole(head, body));
  return { target, source, fingerprint: createHash('sha256').update(source).digest('hex'), head, body, modifiedAt: '2026-12-30T10:00:00.000Z', ...extra };
}
/** What the daemon would list after a text was written. */
export function written(target: RoleTarget, source: string): RoleFile {
  if (target.kind === 'rules') return roleFile(target, {}, source);
  const { head, body } = parseRole(source);
  return roleFile(target, head, body, { source });
}

export const RELECTEUR = roleFile({ kind: 'role', role: 'relecteur' }, { label: 'Relecteur', quand: 'relire un travail avant de le livrer', autonomie: 'auto' },
  'Relis le travail des autres sans modifier leur code.\nVérifie toi-même au lieu de croire le compte rendu du développeur.');
export const TEAMS = roleFile({ kind: 'role', role: 'messager-teams' }, { label: 'Messager Teams', quand: 'envoyer un message Teams en mon nom', outils: ['codex'], raison: 'besoin du connecteur Teams', autonomie: 'auto' }, 'Écris en français, sur un ton direct.');
export const OLD = roleFile({ kind: 'role', role: 'testeur' }, { label: 'Testeur' }, 'Teste.', { old: true });
export const BROKEN = roleFile({ kind: 'role', role: 'casse' }, { label: 'Cassé' }, 'Texte.', { source: '---\nlabel: Cassé\ncouleur: bleu\n---\nTexte.', error: 'champ inconnu : « couleur »' });
export const RULES = roleFile({ kind: 'rules', project: 'ledge' }, {}, 'Ne fais ni push, ni merge.\nLance une seule suite lourde à la fois.');
export const COMPLEMENT = roleFile({ kind: 'complement', role: 'relecteur', project: 'ledge' }, {}, 'Relis contre le plan et la spec du lot en cours.');
export const ROLE_FILES: RoleFile[] = [BROKEN, TEAMS, RELECTEUR, OLD, RULES, COMPLEMENT];
