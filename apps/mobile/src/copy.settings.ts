// Réglages' own words (rework of 2027-01-01), kept apart from copy.ts, which spreads them under `settings`. English: copy.settings.en.ts.

export const settingsFr = {
  /** The six sections, as their rows and their pages are titled. */
  sections: { usage: 'Usage', notifications: 'Notifications', appearance: 'Apparence', projects: 'Projets', routines: 'Routines', link: 'Connexion et sécurité' },
  /** What a section's row says it is set to. */
  value: {
    usage: (harness: string, window: string, pct: number) => `${harness}, ${window} à ${pct} %`,
    windows: { five_hour: '5 h', seven_day: 'semaine', month: 'mois' } as Partial<Record<string, string>>,
    push: { on: 'Activées', off: 'Désactivées', stale: 'À réactiver', unavailable: 'Indisponibles', paused: 'En pause' },
    theme: { system: 'Thème de l’appareil', light: 'Thème clair', dark: 'Thème sombre' },
    /** The projects with an agent; with none, how many projects. */
    projects: (active: number, all: number) => (active > 0 ? `${active} avec des agents` : all === 0 ? 'Aucun' : all === 1 ? '1 projet' : `${all} projets`),
    pcBehind: 'PC à mettre à jour',
    /** Read after the number of routines. */
    flagged: (n: number) => (n === 1 ? '1 routine demande ton attention' : `${n} routines demandent ton attention`),
    usageAlert: 'Limite proche ou atteinte'
  },
  /** When a limit's window starts again, whole: a time today, else a day and its time. */
  resetsAt: (time: string) => `reprend à ${time}`,
  resetsDay: (day: string, time: string) => `reprend ${day} à ${time}`,
  resetsOn: (date: string, time: string) => `reprend le ${date} à ${time}`,
  /** A page opened before the PC said anything, while it has not sent that part, and on a PC that has none. */
  noAnswer: 'Ton PC n’a pas encore répondu. Cette page s’affichera dès qu’il sera connecté.',
  notSent: 'Ton PC n’a pas encore envoyé ces réglages.',
  tooOld: 'Cette version de Ledge sur ton PC ne fournit pas ces réglages. Mets-la à jour.',
  here: 'Sur cet appareil',
  projectOrder: 'Changer l’ordre', projectOrderDone: 'Terminé',
  tech: 'Détails techniques',
  protect: 'Protéger les accords', protectHint: 'Face ID ou le code est demandé avant une commande à impact élevé.', isProtected: 'Protégés',
  pcVersionOk: (v: string) => `${v}, à jour`,
  leave: {
    title: 'Se déconnecter ?',
    body: (pc: string) => `Cet appareil oublie ${pc} et son compte. Pour revenir, il faudra te connecter avec GitHub, puis relier de nouveau l’appareil au PC.`,
    go: 'Se déconnecter', going: 'Déconnexion…', cancel: 'Annuler'
  }
};

export type SettingsCopy = typeof settingsFr;
