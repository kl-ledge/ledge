import { setupFr } from './setup.fr.ts';

// The French copy, word for word the text of the approved mockup (`mockup/Accueil.html`, `mockup/Installer.html`).
// A `{name}` hole is filled by the component with a piece of markup (a command in `<code>`, a coloured word) or a value.
export const fr = {
  meta: {
    home: {
      title: 'Ledge, l\'atelier de vos agents de code',
      description: 'Un atelier pour tous vos agents de code, sur votre PC et vos serveurs. Vous voyez ce que fait chacun, et vous répondez à ses demandes sans ouvrir son terminal.'
    },
    install: {
      title: 'Installer Ledge, pas à pas',
      description: 'Installer Ledge sur Windows, WSL ou Linux, relier un téléphone, ajouter un serveur, héberger son relais, brancher OpenRig : quoi taper, et comment savoir que ça marche.'
    },
    imageAlt: 'L\'atelier de Ledge Desktop : les agents dans leur zone, par projet'
  },
  nav: {
    label: 'Navigation principale',
    inLedge: 'Dans Ledge',
    openrig: 'OpenRig',
    everywhere: 'Partout',
    install: 'Installer',
    language: 'Langue'
  },
  hero: {
    titleLines: ['Vos agents travaillent.', 'Ledge vous dit quand', 'c\'est à vous.'],
    lead: 'Un atelier pour tous vos agents de code, sur votre PC et vos serveurs. Vous voyez ce que fait chacun, et vous répondez à ses demandes sans ouvrir son terminal.',
    setups: 'Tous les setups',
    agentsLabel: 'Agents pris en charge',
    notchLabel: 'L\'île de Ledge : elle sort quand Otto attend votre accord et montre sa demande, puis une carte annonce qu\'une session a fini',
    desktopVideoLabel: 'L\'atelier de Ledge Desktop en vidéo : les agents travaillent, Otto demande un accord et passe au rouge, il écrit à Nova, Bix termine, puis Otto repart',
    phoneVideoLabel: 'Ledge sur le téléphone, en vidéo : une question reçoit sa réponse, une commande est autorisée, puis la demande d\'un rig se règle dans l\'onglet Rigs'
  },
  states: {
    label: 'Les états d\'un agent',
    title: 'Un coup d\'œil suffit : la lumière d\'un agent dit ce qu\'il attend.',
    approval: { title: 'Votre accord', text: 'Il veut lancer une commande ou appliquer un plan.' },
    question: { title: 'Une question', text: 'Il a besoin que vous choisissiez pour continuer.' },
    working: { title: 'Au travail', text: 'Il avance. Rien à faire, sinon suivre son fil.' },
    idle: { title: 'Disponible', text: 'Il a fini son tour et attend votre consigne.' }
  },
  showcase: {
    title: 'Une journée dans Ledge',
    tabsLabel: 'Moments de la journée',
    scrollHint: 'Faites glisser pour voir tout l\'écran.',
    launch: {
      tab: 'Lancer',
      text: 'Un premier message, écrit ou dicté, puis l’agent, son modèle, le projet et la machine. La session rejoint son projet.',
      media: 'Nouvelle session : le projet, l\'agent, le modèle et le premier message'
    },
    decide: {
      tab: 'Décider',
      text: 'Quand un agent demande un accord, autorisez, refusez, ou refusez en expliquant quoi faire à la place. Votre décision reste dans le fil, et vous changez le mode de Claude Code sous le champ de réponse.',
      media: 'Une session en vidéo : le fil d\'Otto avance, la demande d\'accord arrive, on clique Autoriser, la commande tourne et les tests passent'
    },
    review: {
      tab: 'Relire',
      text: 'Le fil d’un agent d’un côté, ses modifications de l’autre, fichier par fichier. Divisez l’écran comme dans un éditeur de code.',
      media: 'Le fil d\'Otto à gauche, ses modifications à droite avec le diff d\'un fichier'
    },
    browser: {
      tab: 'Prendre la main',
      text: 'L’agent bute sur une page de connexion ? Prenez la main dans son navigateur, connectez-vous, rendez-la-lui. Il continue, et ce que vous tapez ne va ni dans le fil ni dans un journal. Pour les agents de ce PC, quand le direct du navigateur est activé.',
      media: 'Le navigateur d\'un agent en vidéo : la page demande une connexion, on clique Prendre la main, on se connecte, on rend la main et l\'agent continue'
    },
    packs: {
      tab: 'Personnaliser',
      text: 'Un pack change les couleurs, les mascottes et le décor de l’Atelier. Installez-en un depuis la galerie, ou partagez le vôtre : des images et des couleurs, jamais de code.',
      media: 'Les packs en vidéo : la galerie s\'ouvre, un pack s\'installe et l\'Atelier change de décor'
    }
  },
  openrig: {
    title: 'Une équipe entière, avec OpenRig.',
    lead: 'OpenRig fait travailler plusieurs agents comme une équipe. Dites ce que vous voulez : Ledge confie la demande à la bonne équipe, et une seule carte la suit jusqu\'au résultat. Quand un agent a besoin de vous, vous répondez depuis la carte.',
    videoLabel: 'Missions en vidéo : une demande devient une carte, plusieurs agents y travaillent, l\'un d\'eux pose une question, la réponse part depuis la carte, puis la carte passe dans Livré',
    phoneAlt: 'Le même rig sur le téléphone : ses cinq sièges, ses permissions, sa topologie et sa file',
    missions: { term: 'Missions', text: 'Une demande, une carte, de « À toi » à « Livré ». Questions, autorisations et compte rendu s’y trouvent.' },
    topology: { term: 'Topologie', text: 'Qui dirige qui, et les tâches en vol. Un clic sur un agent pour le réveiller, lui écrire ou changer son modèle.' },
    specs: { term: 'Spécifications', text: 'Les recettes de vos équipes. Lancez-en une, copiez-la, ou ramenez une équipe à sa recette.' },
    infrastructure: { term: 'Infrastructure', text: 'L’état d’OpenRig en un écran : le démarrer, le réparer, le sauvegarder, le mettre à jour.' },
    note: 'OpenRig s\'installe à part. Ledge le pilote, il ne le remplace pas.',
    link: 'Brancher OpenRig',
    issues: {
      title: 'Vos issues GitHub arrivent toutes seules.',
      text: 'Ledge surveille un dépôt et confie chaque nouvelle issue à votre équipe. Vous choisissez qui peut en envoyer, le délai et les consignes.',
      steps: [
        { term: 'Une issue s’ouvre', text: 'Ledge la voit, et laisse à son auteur le temps de la corriger.' },
        { term: 'Une fonctionnalité ? Vous décidez', text: '« Faire » ou « Plus tard », sur le PC, l’île ou le téléphone.' },
        { term: 'L’équipe s’en charge', text: 'Avec vos consignes, et le travail qui existe déjà.' }
      ],
      alt: 'Missions : quatre issues GitHub, une par colonne, de « À toi » à « Livré »',
      link: 'Régler la surveillance'
    }
  },
  talk: {
    title: 'Vos agents se parlent.',
    lead: 'Un agent en trouve un autre avec {who} et lui écrit avec {send}, même sur une autre machine : {remote}. Ledge remet le message au prochain moment libre du destinataire, sans l\'interrompre.',
    left: {
      testsPass: '● Les tests de l’overlay passent.',
      tellNova: '● Je préviens Nova, qui attend ça pour rebaser.',
      send: '● Bash(ledge send nova "Les tests passent, tu peux rebaser")',
      waiting: '  ⎿ En attente : Nova travaille.',
      delivered: '  ⎿ Remis à Nova.'
    },
    right: {
      fixing: '• Je corrige la reconnexion ssh du fleet.',
      running: '  ◦ pnpm vitest run fleet/reconnect',
      passed: '  ✓ 12 tests passent',
      fixed: '• Reconnexion corrigée.',
      message: '✉ Otto\nLes tests passent, tu peux rebaser',
      ack: '• Bien reçu. Je rebase sur main.'
    },
    captions: {
      apart: 'Otto et Nova travaillent chacun de leur côté.',
      writes: 'Otto écrit à Nova.',
      waits: 'Nova est occupée : le message attend.',
      turnEnds: 'Nova termine son tour.',
      delivers: 'Ledge remet le message à Nova.',
      carriesOn: 'Nova enchaîne.'
    },
    pause: 'Pause',
    play: 'Lecture',
    replay: 'Rejouer',
    legend: '{amber}, les commandes de Ledge.',
    legendAmber: 'En ambre'
  },
  also: {
    title: 'Et pendant ce temps, Ledge s\'occupe du reste.',
    groups: [
      {
        title: 'Vos sessions',
        items: [
          { term: 'Archiver, reprendre', text: 'Une session archivée reprend plus tard sur la même conversation, avec un autre modèle si vous voulez.' },
          { term: 'Le relais de contexte', text: 'Contexte presque plein ? La session rédige un brief, une neuve reprend là où elle s’arrête.' },
          { term: 'La dictée', text: 'Maintenez Ctrl+Espace et parlez. La voix est transcrite sur votre PC, rien n’est envoyé.' },
          { term: 'Les sous-agents', text: 'Ceux qui travaillent restent au-dessus du champ de réponse. Un clic ouvre leur fil.' },
          { term: 'Plusieurs fenêtres', text: 'Divisez à droite ou en bas, ou détachez des onglets sur un autre écran.' },
          { term: 'Des terminaux lisibles', text: 'Chaque commande de vos shells est marquée : réussie, échouée, sa durée, et un clic pour la relancer.' }
        ]
      },
      {
        title: 'Le travail',
        items: [
          { term: 'MR et PR', text: 'GitHub et GitLab : le pipeline, le job qui échoue, « demander à l’agent de corriger », fusionner.' },
          { term: 'Les maquettes', text: 'Celles d’une session ou d’une mission s’ouvrent dans Ledge, avec leurs captures.' },
          { term: 'Les tâches et décisions', text: 'Un agent confie une tâche à un autre, ou vous pose une décision qui attend votre réponse.' },
          { term: 'Les issues GitHub', text: 'Ledge surveille un dépôt et confie les nouvelles issues à votre équipe OpenRig. Une demande de fonctionnalité attend d’abord votre accord.' },
          { term: 'Les routines', text: 'Une consigne tapée dans une session à heures fixes : un briefing à 8 h, un bilan le vendredi.' },
          { term: 'Vos notes', text: 'Des notes Markdown que les agents lisent, et qu’ils peuvent proposer de corriger.' }
        ]
      },
      {
        title: 'Vos machines',
        items: [
          { term: 'Vos serveurs aussi', text: 'Jusqu’à 20 machines, WSL comprise, par leur alias SSH et sans ouvrir un seul port.' },
          { term: 'Un dépôt, un projet', text: 'Le même dépôt sur deux machines se range dans un seul projet.' },
          { term: 'Les quotas', text: 'Les limites de vos comptes Claude Code, Codex, Cursor et Antigravity CLI, avec une alerte avant le mur.' }
        ]
      },
      {
        title: 'À votre goût',
        items: [
          { term: 'Les packs', text: 'Une galerie publique, un .zip à donner, et un guide pour créer le vôtre.' },
          { term: 'Thèmes et langues', text: 'Clair ou sombre, en français ou en anglais.' },
          { term: 'Le silence', text: 'Les sons se règlent par catégorie, et « Ne pas déranger » garde l’île fermée.' }
        ]
      }
    ]
  },
  everywhere: {
    title: 'La demande arrive là où vous êtes.',
    terminal: {
      title: 'Dans un terminal',
      text: '{tui} ouvre le même Ledge dans un onglet WSL, sur un serveur en SSH ou dans un volet tmux. Une touche suffit pour répondre.',
      spriteAlt: 'Ledge dans un terminal, en onze images : la vue d\'ensemble avec deux demandes, « y » autorise Otto, un chiffre répond à la question de Luna, le terminal d\'Iris avance, son fil s\'ouvre, puis Nouvelle session',
      play: 'Lire la démonstration',
      pause: 'Mettre la démonstration en pause',
      frames: {
        overview: 'Deux sessions vous attendent.',
        approve: '« y » autorise Otto : il repart au travail.',
        next: 'Tab passe à la suivante : Luna pose une question.',
        answer: 'Un chiffre répond. Plus personne n’attend.',
        down: '« j » descend sur Iris : son terminal en direct.',
        progress: 'Iris avance : elle corrige l’image d’en-tête.',
        green: 'Lighthouse repasse au vert.',
        thread: 'Entrée ouvre le fil de la session.',
        back: 'Retour à la vue d’ensemble.',
        newSession: 'Nouvelle session : une consigne, un agent, un projet.',
        allWorking: 'Tout le monde travaille.'
      }
    },
    notch: {
      title: 'En haut de l\'écran',
      text: 'L\'île, sur Windows. Une demande d\'accord y arrive tout de suite, avec ses deux réponses. Le reste y passe une carte à la fois : un avis se ferme seul, une question attend votre réponse. Vous continuez à taper là où vous étiez.',
      videoLabel: 'L\'île en vidéo : une demande d\'accord arrive tout de suite et on clique Autoriser, puis une carte annonce que Bix a fini son tour, puis la question urgente d\'un rig reçoit sa réponse sur place'
    },
    phone: {
      title: 'Dans la poche',
      text: 'Une application à poser sur l\'écran d\'accueil, chiffrée de bout en bout. Décidez, suivez une session, lancez-en une, fusionnez une PR, menez vos rigs. Ce qui engage demande Face ID ou votre empreinte.',
      sessionsAlt: 'L\'onglet Sessions : la liste par projet, les filtres et le bouton Nouvelle',
      videoLabel: 'L\'application en vidéo : Sessions, une question répondue dans son fil, une commande autorisée, le fil de Bix, puis la demande d\'un rig réglée dans Rigs',
      forgeAlt: 'L\'onglet MR et PR : trois demandes ouvertes avec l\'état de leur pipeline'
    }
  },
  security: {
    title: 'Rien sans votre clic.',
    lead: 'Ledge propose, vous décidez. Et personne d\'autre ne peut décider à votre place.',
    local: { term: 'Tout reste chez vous', text: 'Le démon n\'écoute que sur {ip}. Vos serveurs sont joints par votre SSH, et votre voix est transcrite sur votre PC.' },
    relay: { term: 'Le relais ne lit rien', text: 'Entre le PC et le téléphone ne passent que des messages chiffrés. Vous pouvez héberger le relais.' },
    pairing: { term: 'Un code à comparer', text: 'Un appareil n\'accède à rien avant que vous ayez vérifié le même code à six chiffres sur les deux écrans.' },
    hooks: { term: 'Vos agents restent libres', text: 'Ledge s\'ajoute à leurs hooks et rend toujours la main. Sans lui, vos sessions continuent comme avant.' }
  },
  install: {
    title: 'Installez-vous.',
    requirements: 'Le cas courant : Windows 10 ou 11 avec WSL2, Node 22.13 ou plus récent, Git et tmux, et au moins un agent déjà installé.',
    daemon: { title: 'Le démon, dans WSL', text: 'Branche vos agents et démarre le service.' },
    desktop: { title: 'Ledge Desktop, sur Windows', download: 'Télécharger pour Windows', text: 'L\'île et la fenêtre, une seule application.' },
    session: { title: 'Votre première session', text: 'Ou « Nouvelle session » dans Ledge Desktop.' },
    more: 'Un autre cas, ou la suite ?',
    links: {
      phone: 'Relier un téléphone',
      server: 'Ajouter un serveur',
      relay: 'Héberger son relais',
      terminal: 'Linux, sans Windows',
      openrig: 'Une équipe avec OpenRig',
      issues: 'Confier ses issues GitHub',
      dictation: 'Activer la dictée',
      update: 'Mettre à jour, désinstaller',
      help: 'Ça ne marche pas'
    }
  },
  setup: setupFr,
  footer: {
    tagline: 'Ledge {version}. Une nouvelle façon de travailler avec vos agents.',
    tour: 'Visite guidée',
    news: 'Nouveautés',
    github: 'GitHub'
  }
};

/** The shape every language follows: the same keys as the French copy, each a string (or a list of strings). */
export type Catalogue = typeof fr;
