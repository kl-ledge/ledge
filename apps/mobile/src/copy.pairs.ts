// The Atelier: the agents on their map, and what two of them say to each other (rework of 2027-01-01). Ledge Desktop's words where it has them.
const s = (n: number) => (n > 1 ? 's' : '');
/** « de Nova », « d’Otto ». */
const de = (name: string) => (/^[aeiouyàâäéèêëîïôöùûü]/i.test(name) ? `d’${name}` : `de ${name}`);
export const pairsFr = {
  title: 'Atelier',
  /** The counts beside the title, each after its number. */
  counts: { working: 'au travail', waiting: (n: number): string => (n > 1 ? 't’attendent' : 't’attend'), free: (n: number) => `disponible${s(n)}` },
  /** A project's own line. */
  working: (n: number) => `${n} au travail`, calm: 'au calme',
  unassigned: 'Sans projet',
  agents: (group: string) => `Agents ${de(group)}`, links: (group: string) => `Échanges dans ${group}`,
  across: 'Entre projets',
  link: (a: string, b: string, n: number, open: number) =>
    `Échange entre ${a} et ${b} : ${n === 0 ? 'aucun message aujourd’hui' : `${n} message${s(n)} aujourd’hui`}${open ? `, ${open} tâche${s(open)} ouverte${s(open)}` : ''}`,
  partial: 'Seuls les échanges les plus récents sont montrés.',
  pair: {
    someone: 'Un agent',
    label: (a: string, b: string) => `Échange entre ${a} et ${b}`, title: (a: string, b: string) => `${a} et ${b}`, close: 'Fermer l’échange',
    view: 'Messages ou tâches', messages: (n: string) => `Messages ${n}`.trim(), tasks: (n: string) => `Tâches ${n}`.trim(),
    loading: 'Lecture de l’échange…',
    empty: (a: string, b: string) => `Aucun message entre ${a} et ${b} pour l’instant.`, emptyHint: 'Ils s’afficheront ici, en direct, dès que l’un écrira à l’autre.',
    noTask: 'Aucune tâche entre eux pour l’instant.',
    failed: 'L’échange n’a pas pu être lu.', gone: 'L’un des deux agents n’est plus sur le PC.', offline: 'Le PC ne répond pas : l’échange s’affichera à son retour.',
    stale: 'Dernier état lu : le PC ne répond pas.',
    retry: 'Réessayer', more: 'La suite, plus ancienne, est sur le PC.', cut: 'La fin du texte est sur le PC.',
    read: 'Tout lire', fold: 'Réduire', readOf: (name: string, at: string) => `Tout lire le message ${de(name)}, ${at}`, foldOf: (name: string, at: string) => `Réduire le message ${de(name)}, ${at}`
  },
  task: {
    sections: { taken: 'En cours', open: 'En attente', over: 'Terminées' },
    state: { open: 'En attente', taken: 'En cours', done: 'Finie', refused: 'Refusée', dropped: 'Abandonnée' },
    way: (giver: string, owner: string) => `${giver} à ${owner}`, from: (giver: string, owner: string) => `${de(giver)} à ${owner}`,
    all: (n: number) => `Voir les ${n} terminées`,
    result: 'Résultat', reason: 'Raison', request: 'La demande', log: 'Historique',
    did: { give: 'confiée', take: 'prise', done: 'terminée', refuse: 'refusée', pass: 'passée', cancel: 'annulée', drop: 'abandonnée' } as Partial<Record<string, string>>, changed: 'modifiée',
    by: (name: string) => `par ${name}`, chat: (name: string) => `Chat ${de(name)}`, close: 'Fermer la tâche'
  }
};
export type PairsCopy = typeof pairsFr;
