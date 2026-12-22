/* The new words of Desktop's native mode (Windows without WSL), French and English; docs/mockups/ledge-windows-native.md. */

const FR = {
  start: {
    title: 'Ledge démarre sur ce PC',
    body: 'Au premier lancement, Ledge Desktop prépare Ledge, Node et Git dans ton dossier utilisateur. Cela peut prendre une minute.'
  },
  down: {
    title: 'Ledge s’est arrêté sur ce PC',
    body: (s: number) => `Ledge Desktop le relance dans ${s} s. Tes sessions continuent : elles ne dépendent pas de lui.`,
    now: 'Relancer maintenant',
    log: 'Le détail est dans le journal :'
  },
  restarted: 'Ledge a redémarré sur ce PC. Tes sessions ont continué.',
  noWsl: {
    title: 'Ce PC n’a pas WSL',
    body: 'Cette version de Ledge Desktop a besoin de WSL. Sans WSL, installe la version sans WSL : elle apporte Ledge, Node et Git.',
    download: 'Télécharger la version sans WSL'
  },
  agents: {
    title: 'Agents',
    hint: 'Claude Code et Codex sur ce PC, installés dans ton compte, sans droits administrateur.',
    found: (v: string) => `Installé · ${v}`,
    notInstalled: 'Non installé',
    install: 'Installer',
    installing: 'Installation…',
    installed: (n: string) => `${n} est installé. Au premier lancement, connecte-toi dans le terminal de la session.`,
    failed: (n: string, code: number) => `L’installation de ${n} a échoué (code ${code}).`,
    manual: 'Pour l’installer toi-même, lance dans PowerShell :',
    retry: 'Réessayer',
    npmTag: 'Version npm',
    npm: (n: string) => `Ledge ne peut pas lancer le ${n} installé avec npm. « Installer » ajoute la version officielle, sans toucher à celle de npm.`
  },
  launch: {
    missing: (n: string) => `${n} n’est pas installé sur ce PC.`,
    goInstall: 'L’installer',
    npm: (n: string) => `Ledge ne peut pas lancer le ${n} installé avec npm.`
  },
  machine: 'Ce PC'
};

const EN: typeof FR = {
  start: {
    title: 'Ledge is starting on this PC',
    body: 'On first launch, Ledge Desktop sets up Ledge, Node and Git in your user folder. This can take a minute.'
  },
  down: {
    title: 'Ledge stopped on this PC',
    body: (s: number) => `Ledge Desktop restarts it in ${s} s. Your sessions keep running: they do not depend on it.`,
    now: 'Restart now',
    log: 'The details are in the log:'
  },
  restarted: 'Ledge restarted on this PC. Your sessions kept running.',
  noWsl: {
    title: 'This PC has no WSL',
    body: 'This version of Ledge Desktop needs WSL. Without WSL, install the version without WSL: it brings Ledge, Node and Git.',
    download: 'Download the version without WSL'
  },
  agents: {
    title: 'Agents',
    hint: 'Claude Code and Codex on this PC, installed in your account, without admin rights.',
    found: (v: string) => `Installed · ${v}`,
    notInstalled: 'Not installed',
    install: 'Install',
    installing: 'Installing…',
    installed: (n: string) => `${n} is installed. On first launch, sign in from the session’s terminal.`,
    failed: (n: string, code: number) => `Installing ${n} failed (code ${code}).`,
    manual: 'To install it yourself, run in PowerShell:',
    retry: 'Try again',
    npmTag: 'npm version',
    npm: (n: string) => `Ledge cannot launch the ${n} installed with npm. « Install » adds the official version, leaving npm’s in place.`
  },
  launch: {
    missing: (n: string) => `${n} is not installed on this PC.`,
    goInstall: 'Install it',
    npm: (n: string) => `Ledge cannot launch the ${n} installed with npm.`
  },
  machine: 'This PC'
};

export const words = new URLSearchParams(location.search).get('lang') === 'en' ? EN : FR;
