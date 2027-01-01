// The mockups: an agent's list, the reader, and what stops one from opening (rework of 2027-01-01).
export const mockupsFr = {
  title: 'Maquettes',
  count: (n: number) => (n === 1 ? '1 maquette' : `${n} maquettes`),
  of: (agent: string) => `Maquettes de ${agent}`,
  own: 'De cette session', project: 'Du projet',
  by: (who: string) => `par ${who}`,
  on: (date: string) => `du ${date}`,
  place: (i: number, n: number) => `${i} sur ${n}`,
  missing: 'Plus sur le PC',
  more: (n: number) => (n === 1 ? 'Voir la maquette restante' : `Voir les ${n} autres`),
  loading: 'Chargement des maquettes…', empty: 'Aucune maquette pour l’instant.',
  listFailed: 'La liste n’est pas arrivée.', listOffline: 'Ton PC ne répond pas. La liste arrivera à son retour.',
  retry: 'Réessayer', close: 'Fermer', previous: 'Précédente', next: 'Suivante',
  width: 'Largeur', phone: 'Largeur téléphone', computer: 'Largeur ordinateur', size: 'Taille', fit: 'Ajuster', enlarge: 'Agrandir',
  opening: 'Ouverture de la maquette…',
  progress: (got: string, of: string) => `${got} sur ${of} Mo`,
  /** What a mockup cannot do here, said where the person meets it. */
  limits: 'Une maquette s’ouvre seule : ses liens vers une autre page ne mènent nulle part, et ce que tu y saisis n’est pas gardé.',
  failed: {
    tooLarge: { title: 'Trop lourde pour ce téléphone', body: 'Elle dépasse 8 Mo avec ses images. Ouvre-la sur ton PC.' },
    gone: { title: 'Cette maquette n’est plus là', body: 'Son fichier a été déplacé, supprimé, ou il vient de changer. S’il vient de changer, réessaie.' },
    offline: { title: 'Ton PC ne répond pas', body: 'La maquette s’ouvrira dès son retour.' },
    other: { title: 'La maquette n’est pas arrivée', body: 'L’ouverture s’est arrêtée en route.' }
  },
  reply: (agent: string) => `Répondre à ${agent}`, write: (agent: string) => `Écrire à ${agent}`, send: 'Envoyer',
  notSent: 'Le message n’est pas parti. Il reste dans le champ.',
  answerInChat: 'Répondre dans le chat', toChat: 'Retour au chat', toMission: 'Retour à la mission', toAsk: 'Retour à la demande'
};
export type MockupsCopy = typeof mockupsFr;
