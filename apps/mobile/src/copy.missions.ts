// « OpenRig », the missions then the teams (rework of 2027-01-01): Desktop's words where it has them (its `openrig.missions`).
const de = (who: string) => (/^[aeéèêiouyh]/i.test(who) ? `d’${who}` : `de ${who}`);
export const missionsFr = {
  title: 'OpenRig',
  view: { legend: 'Ce que montre OpenRig', missions: 'Missions', teams: 'Équipes' },
  columns: { mine: 'À toi', waiting: 'En attente', running: 'En cours', delivered: 'Livré' },
  columnsLabel: 'Colonnes', columnLabel: (name: string, n: number) => `${name}, ${n < 2 ? `${n} mission` : `${n} missions`}`,
  empty: 'Rien ici pour l’instant.',
  loading: 'Lecture des missions…',
  kinds: {
    question: 'Question', permission: 'Autorisation', team_choice: 'Choix d’équipe', blocked: 'Bloquée', held: 'Attente prévue', stalled: 'Sans activité',
    unclaimed: 'À prendre', working: 'En cours', delivered: 'Livré', denied: 'Refusée', canceled: 'Annulée'
  },
  ask: { question: 'Question', permission: 'Autorisation', team_choice: 'Choix d’équipe', update: 'Nouvelle', parked: 'En attente de toi' },
  sent: { answered: 'Réponse envoyée', allowed: 'Autorisé une fois', refused: 'Refusé', woken: 'Réveil envoyé', lifted: 'Attente levée' },
  resuming: (who: string) => `En attente de la reprise ${de(who)}.`,
  silent: (who: string) => `${who} ne donne plus signe d’activité.`,
  notStarted: (who: string) => `${who} n’a pas encore commencé.`,
  late: (who: string, age: string) => `${who} n’a pas pris ta demande depuis ${age}.`,
  deniedFact: (what: string) => `Le mode auto a refusé : ${what}`,
  waitsFor: (what: string) => `Attend : ${what}`, wakeAt: (time: string) => `Réveil à ${time}`, nobody: 'Personne n’y travaille.',
  result: 'Résultat',
  news: (n: number) => (n === 1 ? '1 nouvelle' : `${n} nouvelles`),
  cut: 'Carte incomplète : une partie n’est pas affichée ici.',
  partial: 'Lecture partielle : des missions peuvent manquer.',
  /** What keeps the board from being the PC's now. */
  states: {
    absent: { title: 'OpenRig n’est pas installé', body: (pc: string) => `Installe-le sur ${pc} pour confier des missions à des équipes d’agents.` },
    stopped: { title: 'OpenRig est arrêté', body: 'Les missions reprennent quand il redémarre.', start: 'Démarrer OpenRig', last: 'Dernières missions connues' },
    unreachable: { title: 'OpenRig ne répond pas', body: 'Ce qui est affiché est le dernier état connu.' },
    failed: { title: 'Les missions n’ont pas pu être lues', retry: 'Réessayer' }
  },
  detail: {
    back: 'Retour aux missions', close: 'Fermer la mission', label: 'Mission',
    tabs: { activity: 'Activité', tasks: 'Tâches', agents: 'Agents', deliverables: 'Livrables' }, tabsLabel: 'Détails de la mission',
    loading: 'Lecture de la mission…', offline: 'Le PC ne répond pas.', unavailable: 'Le PC n’a pas répondu.', gone: 'Cette mission n’est plus sur le tableau.',
    unknown: 'Le détail n’a pas pu être lu.', retry: 'Réessayer',
    partial: 'Une partie du détail manque : OpenRig n’a pas tout rapporté.',
    now: 'En ce moment', news: 'Nouvelles', noNews: 'Aucune nouvelle pour l’instant.', allNews: (n: number) => `Voir les ${n} nouvelles`,
    request: 'Demande initiale', followups: 'Compléments', yourAnswer: (at: string) => `Ta réponse · ${at}`, noRequest: 'Aucune demande liée.',
    unseen: 'nouveau', report: (title: string) => `Lire le compte rendu : ${title}`, reportCut: 'La fin du compte rendu n’est pas affichée ici.',
    lead: (who: string) => `Responsable · ${who}`, you: 'Toi'
  },
  events: {
    gave: (title: string, to: string) => `Confie « ${title} » à ${to}.`, handed: (title: string) => `Confie « ${title} ».`,
    asks: (question: string) => `Te demande : « ${question} »`, answered: (text: string) => `Tu réponds : « ${text} »`,
    allowed: 'Tu autorises cette commande une fois.', refused: 'Tu refuses la commande.', wrote: (to: string, text: string) => `À ${to} : « ${text} »`
  },
  tasks: {
    groups: { mine: 'À toi', running: 'En cours', waiting: 'En attente', ended: 'Terminées' },
    state: { mine: 'à toi', running: 'en cours', waiting: 'en attente', done: 'terminée', canceled: 'annulée' },
    empty: 'Aucune tâche pour l’instant.', more: (n: number) => `Voir les ${n} terminées`, noText: 'Rien de plus sur cette tâche.'
  },
  agents: { empty: 'Aucun agent sur cette mission pour l’instant.', noSession: 'Pas de session visible sur ce PC', open: (who: string) => `Ouvrir la session ${de(who)}` },
  outs: {
    empty: 'Rien dans les livrables pour l’instant.',
    kind: { branch: 'Branche', pr: 'Pull request', ci: 'CI', review: 'Revue', evidence: 'Preuve' } as Record<string, string>,
    state: { open: 'Ouverte', merged: 'Fusionnée', closed: 'Fermée sans fusion', passed: 'Passée', failed: 'Échouée', unverified: 'Non vérifié' } as Record<string, string>,
    mockups: (n: number) => (n === 1 ? '1 maquette' : `${n} maquettes`), mockupsWhere: 'À ouvrir sur le PC.'
  },
  need: {
    count: (kind: string, i: number, n: number) => `${kind} ${i} sur ${n}`,
    many: (i: number, n: number) => `Demande ${i} sur ${n}`, prev: 'Demande précédente', next: 'Demande suivante',
    recommended: 'conseillé', allowOnce: 'Autoriser une fois', refuse: 'Refuser',
    unknown: 'La commande exacte n’est pas connue en entier ici.', runner: 'L’agent ne donne pas la commande exacte : tu peux refuser ici, ou répondre sur le PC.',
    written: (who: string) => `${who} décrit l’action en ses propres mots : il n’y a pas de commande exacte.`,
    whole: 'Lire la demande entière', maybe: (t: string) => `Peut-être déjà réglée : OpenRig n’a pas pu tout relire depuis ${t}.`,
    answer: 'Ta réponse', loading: 'La question arrive…', inSession: 'La réponse se donne dans sa session.',
    denied: 'Le mode auto a refusé', reason: (r: string) => `Raison : ${r}`, noAsk: (who: string) => `${who} ne t’a rien demandé : son tour s’est arrêté sur ce refus.`,
    openSession: (who: string) => `Ouvrir la session ${de(who)}`, writeBelow: (who: string) => `Écris à ${who} ci-dessous pour lui dire quoi faire.`,
    sentTo: (who: string) => `Réponse envoyée à ${who}.`, active: 'Les boutons sont actifs.'
  },
  write: {
    to: (who: string) => `Écrire à ${who}`, recipient: 'Destinataire', send: 'Envoyer', offline: 'Le PC ne répond pas',
    sending: 'Envoi…', told: (who: string) => `Envoyé à ${who}.`, failed: (why: string) => `Pas envoyé : ${why}.`, unsent: 'Pas envoyé : le PC ne répond pas.',
    uncertain: 'Peut-être envoyé : vérifie avant de renvoyer.',
    stuck: (who: string) => `${who} attend une autorisation : réponds-y avant de lui écrire.`,
    again: 'Renvoyer quand même', relaunch: 'Relancer la mission', relaunchField: 'Une nouvelle demande liée à celle-ci…', relaunchSend: 'Relancer', relaunched: 'Mission relancée.', cancel: 'Annuler'
  },
  request: {
    open: 'Nouvelle demande', title: 'Nouvelle demande', sub: 'Ledge choisit l’agent qui s’en occupe', close: 'Fermer',
    field: 'Ta demande', placeholder: 'Décris ce que tu veux obtenir', send: 'Envoyer la demande', sent: 'Demande envoyée. Sa carte arrive sur le tableau.'
  },
  /** The PC's word for a failure, after « Pas envoyé : ». */
  errors: {
    untypable: 'l’agent attend une réponse dans son terminal, ou son invite ne prend pas de texte', not_found: 'la mission ou l’agent n’est plus là', unreachable: 'OpenRig ne répond pas',
    conflict: 'ces mots ont déjà servi, renvoie-les', unavailable: 'ce PC ne peut pas le faire maintenant', openrig_stopped: 'OpenRig est arrêté', refused: 'OpenRig a refusé',
    seat_stopped: 'cet agent est arrêté', no_coordinator: 'aucun coordinateur pour recevoir la demande', no_lead: 'cette mission n’a pas de tête d’équipe', invalid: 'le texte n’est pas accepté'
  } as Record<string, string>,
  teams: {
    count: (n: number) => (n === 1 ? '1 agent' : `${n} agents`), coordinator: 'Coordinateur',
    handling: (n: number) => (n === 1 ? 'Répartit 1 demande' : `Répartit ${n} demandes`),
    upkeep: 'Entretien du rig', upkeepOf: (rig: string) => `Entretien du rig ${rig}`, permissions: 'Permissions', snapshot: 'Dernière sauvegarde', none: 'aucune',
    restart: 'Redémarrer', stop: 'Arrêter le rig', start: 'Démarrer', whole: 'Topologie, file et sièges', infra: 'OpenRig sur ce PC', talk: (who: string) => `Parler à ${who}`,
    empty: 'Aucune équipe pour l’instant.', loading: 'Lecture des équipes…', failed: 'Les équipes n’ont pas pu être lues.'
  }
};
export type MissionsCopy = typeof missionsFr;
