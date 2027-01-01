// The chat of a phone and a tablet (rework of 2027-01-01): what its head, its cards and its folded actions say. The cards' own
// sentences are @ledge/ui's (`thread/cardFace`), the same on every screen.
export const chatFr = {
  since: (age: string) => `depuis ${age}`,
  /** A long message, folded to its first lines. */
  more: 'Lire la suite', less: 'Replier',
  to: (name: string) => `à ${name}`,
  message: (from: string, to?: string) => `Message de ${from}${to ? ` ${to}` : ''}`,
  yours: (to?: string) => `Ton message${to ? ` ${to}` : ''}`,
  command: (c: string) => `Commande ${c}`,
  /** A message to another agent: Desktop's words. */
  notDelivered: 'Non remis', sending: 'Envoi…', held: (machine: string) => `En attente : ${machine} n’est pas joignable`,
  details: 'Détails',
  actions: (n: number) => (n === 1 ? '1 action' : `${n} actions`),
  /** What the agent does now, as a screen reader says it. */
  now: (name: string) => `${name} en ce moment`,
  /** The option the agent recommends. */
  advised: 'conseillé',
  answerTo: (name: string) => `Répondre à ${name}…`,
  facts: { label: 'À savoir', context: 'Contexte', branch: 'Branche', folder: 'Dossier', project: 'Projet', limit: (tool: string, window: string) => `Limite ${tool} ${window}` },
  percent: (n: number) => `${n} %`,
  /** What the message field says of its agent. */
  bar: {
    left: (pct: number) => `Contexte restant : ${pct} %. Voir le détail`, remaining: 'restant', used: 'Utilisé', close: 'Fermer',
    near: 'Contexte presque plein.', over: 'Contexte au-delà du seuil que tu as choisi.', next: (what: string, name: string) => `${what} dès que ${name} a fini son tour.`
  }
};
export type ChatCopy = typeof chatFr;
