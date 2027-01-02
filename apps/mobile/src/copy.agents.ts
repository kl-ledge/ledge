// « Agents », the home by project, and what an agent's state is called wherever it shows (rework of 2027-01-01).
export const agentsFr = {
  title: 'Agents',
  waiting: (n: number) => (n === 1 ? '1 agent t’attend' : `${n} agents t’attendent`),
  /** What a tab's badge says to a screen reader, after the tab's name. */
  badge: { agents: (n: string) => `${n} en attente de toi`, rigs: (n: string) => `${n} en attente de toi` },
  state: { waiting: 'T’attend', working: 'Au travail', free: 'Disponible', error: 'Erreur', ended: 'Terminé' },
  /** An agent whose turn is over while a script it launched still runs. */
  scripts: { running: 'Script en cours', map: (age: string) => `Script, ${age}`, title: 'Scripts en cours', others: (n: number) => (n === 1 ? ', et 1 autre' : `, et ${n} autres`) },
  permission: 'Autorisation demandée',
  permissionFor: (what: string) => `Autorisation demandée : ${what}`,
  question: 'Une question t’attend',
  ended: (when: string) => `Terminée ${when}`, endedPlain: 'Terminée',
  thinking: 'Réfléchit',
  now: 'à l’instant',
  verb: { command: 'Commande', edit: 'Modification', create: 'Création', read: 'Lecture', search: 'Recherche', message: 'Message', agent: 'Sous-agent' },
  /** A permission on a file, its verb then its name. */
  on: (verb: string, file: string) => `${verb} de ${file}`,
  woken: 'Réveillé par une routine',
  newSession: 'Nouvelle session',
  count: (n: number) => (n === 1 ? '1 agent' : `${n} agents`),
  /** Why Réglages carries a dot. */
  settings: { passkey: 'clé d’accès à mettre à jour', routineWaits: 'une routine t’attend', routineFailed: 'une routine a échoué', label: (name: string, why: readonly string[]) => `${name} · ${why.join(', ')}` }
};
export type AgentsCopy = typeof agentsFr;
