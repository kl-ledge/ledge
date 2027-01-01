import type { SetupCopy, SetupGroup, SetupId } from '../data/setups.ts';

// The French copy of the setup page, the text of the approved mockup (`mockup/Installer.html`) plus the guide to
// GitHub issues the owner asked for afterwards. Each guide
// was written from `README.md`, `docs/guides/` and `apps/relay/README.md`: when one of them changes, so does its guide here.
export const setupFr: {
  lead: string;
  which: string;
  contents: string;
  groups: Record<SetupGroup, string>;
  needs: string;
  works: string;
  preview: string;
  copy: string;
  copied: string;
  guides: Record<SetupId, SetupCopy>;
} = {
  lead: 'Choisissez votre cas. Chaque guide dit ce qu’il vous faut, quoi taper, et comment savoir que ça marche.',
  which: 'Quel est votre cas ?',
  contents: 'Sommaire',
  groups: { start: 'Commencer', further: 'Aller plus loin', help: 'Besoin d’aide' },
  needs: 'Ce qu’il vous faut',
  works: 'Ça marche si',
  preview: 'Aperçu',
  copy: 'Copier',
  copied: 'Copié',
  guides: {
    windows: {
      title: 'Un PC Windows avec WSL',
      card: 'Le cas courant. Commencez ici.',
      gives: 'Le cas courant. Vos agents tournent dans WSL ; la fenêtre de Ledge et l’île sont sur Windows.',
      needs: ['Windows 10 ou 11, avec Windows Terminal et une distribution WSL2.', 'Dans WSL : Node 22.13 ou plus récent, Git et tmux.', 'Au moins un agent déjà installé dans WSL : Claude Code, Codex, Cursor Agent, Antigravity CLI ou OMP.'],
      steps: [
        { title: 'Activez systemd dans WSL', blocks: ['Il garde Ledge en marche dès que WSL démarre. Ouvrez `/etc/wsl.conf` avec `sudo` et ajoutez ces lignes si elles n’y sont pas :', { command: 'systemd', where: '/etc/wsl.conf' }, 'Puis redémarrez WSL. Cette commande ferme tout ce qui y tourne :', { command: 'wslShutdown', where: 'PowerShell' }] },
        { title: 'Installez le démon', blocks: ['Dans votre distribution WSL par défaut, avec votre utilisateur et non root.', { command: 'install', where: 'WSL' }, 'La commande branche vos agents en gardant les hooks que vous avez déjà, puis démarre le service. Sa dernière ligne dit si Ledge Desktop le trouvera.'] },
        { title: 'Installez Ledge Desktop', blocks: [{ download: 'desktop', label: 'Télécharger pour Windows' }, 'Sans droits administrateur. L’installateur n’est pas signé : si Windows affiche un avertissement, choisissez « Informations complémentaires », puis « Exécuter quand même ».'] },
        { title: 'Lancez votre première session', blocks: [{ command: 'claude', where: 'WSL' }, 'Ou `ledge codex`, `ledge cursor`, `ledge agy`. Vous pouvez aussi appuyer sur Ctrl+Alt+N, de n’importe où dans Windows. À son prochain démarrage, Codex vous demande de relire les nouveaux hooks : acceptez-les.'] }
      ],
      check: ['La session apparaît dans Ledge Desktop, et « Local » est connectée dans Réglages › Machines. Dans WSL, cette commande liste vos sessions :', { command: 'status', where: 'WSL' }],
      note: 'Derrière un proxy d’entreprise, lancez `ledge setup` depuis un terminal où le proxy fonctionne : le démon le reprend. Relancez-le quand le proxy change.'
    },
    terminal: {
      title: 'Linux, sans Windows',
      card: 'Un serveur ou un poste, sans fenêtre.',
      gives: 'Vos agents tournent sur un serveur ou un poste Linux, dans des sessions que vous retrouvez depuis n’importe quel terminal.',
      needs: ['Node 22.13 ou plus récent, Git et tmux.', 'systemd, pour que Ledge démarre avec la machine.', 'Au moins un agent installé.'],
      steps: [
        { title: 'Installez Ledge', blocks: [{ command: 'install', where: 'Linux' }] },
        { title: 'Lancez un agent', blocks: [{ command: 'claude', where: 'Linux' }] },
        { title: 'Retrouvez vos sessions', blocks: [{ command: 'status', where: 'Linux' }, 'La liste dit ce que chacune attend. `ledge attach`, suivi de son identifiant, vous remet dans son terminal pour lui répondre.'] }
      ],
      check: ['Votre session est dans la liste, et son état change quand l’agent travaille.'],
      note: 'Pour suivre ces agents dans une fenêtre, ajoutez la machine à un PC qui a Ledge Desktop : voyez [Un serveur, par SSH](#server). Un téléphone se relie depuis Ledge Desktop, pas depuis cette machine seule.'
    },
    noWsl: {
      title: 'Windows sans WSL',
      card: 'Quand WSL est interdit sur votre PC.',
      gives: 'Un second installateur, pour les PC où WSL est interdit. Il apporte Ledge, Node et Git, et fait tourner Claude Code et Codex directement sur Windows.',
      needs: ['Windows 10 ou 11.', 'Un compte Claude ou Codex.', 'Si vous avez WSL, prenez plutôt [l’installateur habituel](#windows).'],
      steps: [
        { title: 'Installez la version sans WSL', blocks: [{ download: 'noWsl', label: 'Télécharger la version sans WSL' }, 'Au premier lancement, Ledge se prépare dans votre dossier utilisateur. Cela peut prendre une minute.'] },
        { title: 'Installez un agent', blocks: ['Dans Réglages › Général, la carte « Agents » installe Claude Code et Codex dans votre compte, sans droits administrateur.'] },
        { title: 'Lancez une session', blocks: ['« Nouvelle session », puis connectez-vous à votre compte dans le terminal de la session.'] }
      ],
      check: ['La session apparaît dans Ledge Desktop et répond à votre premier message.'],
      note: 'C’est un aperçu : cette version n’a pas encore été validée sur un vrai PC sans WSL. Elle ne lance que Claude Code et Codex, et n’a pas la vue MR et PR.'
    },
    phone: {
      title: 'Un téléphone ou une tablette',
      card: 'Répondre à vos agents de n’importe où.',
      gives: 'Vos agents, leurs questions et leurs maquettes dans la poche, chiffrés de bout en bout.',
      needs: ['Ledge Desktop sur votre PC.', 'Un compte GitHub, le même des deux côtés.', 'Un relais. Celui de Ledge, `app.kl-ledge.dev`, est sur invitation : sans invitation, [hébergez le vôtre](#relay).'],
      steps: [
        { title: 'Activez l’accès sur le PC', blocks: ['Dans Réglages › Accès mobile, activez l’accès, saisissez l’adresse du serveur relais, puis « Se connecter avec GitHub ».'] },
        { title: 'Ouvrez la même adresse sur le téléphone', blocks: ['Connectez-vous avec le même compte GitHub.'] },
        { title: 'Comparez le code', blocks: ['Le même code à six chiffres doit s’afficher sur les deux écrans. S’il est identique, « Approuver » sur le PC, puis confirmez sur le téléphone. S’il diffère, refusez.', { shot: 'phone', alt: 'Réglages › Accès mobile, avec le code à comparer' }] },
        { title: 'Posez Ledge sur l’écran d’accueil', blocks: ['Depuis le menu de partage ou le menu du navigateur. Activez ensuite les notifications dans les Réglages de l’application.'] }
      ],
      check: ['L’application liste vos agents, et Réglages › Connexion et sécurité indique « Connecté ».'],
      note: 'Le téléphone agit sur le PC auquel il est lié, pas sur vos autres machines. Un compte GitHub relie un seul PC. Un appareil lié peut tout faire : s’il est perdu, révoquez-le dans Réglages › Accès mobile.'
    },
    server: {
      title: 'Un serveur, par SSH',
      card: 'Suivre ses agents depuis votre PC.',
      gives: 'Les agents d’un serveur à côté de ceux de votre PC, sans ouvrir de port. Jusqu’à 20 machines, la vôtre comprise.',
      needs: ['Sur le serveur : Node 22.13 ou plus récent, Git, tmux et un agent.', 'Une clé SSH qui se connecte depuis WSL sans rien demander.'],
      steps: [
        { title: 'Installez Ledge sur le serveur', blocks: [{ command: 'install', where: 'Serveur' }] },
        { title: 'Donnez-lui un alias SSH', blocks: ['Dans WSL, avec vos propres valeurs :', { command: 'sshConfig', where: '~/.ssh/config' }] },
        { title: 'Connectez-vous une première fois', blocks: ['Acceptez la clé du serveur quand SSH la montre. La commande doit afficher le chemin de `ledge`, sans demander de mot de passe.', { command: 'sshTest', where: 'WSL' }] },
        { title: 'Ajoutez la machine', blocks: ['Dans Réglages › Machines, « Ajouter une machine » : un nom et l’alias. « Tester la connexion » dit ce qui manque.', { shot: 'machines', alt: 'Réglages › Machines, avec un serveur connecté' }] }
      ],
      check: ['La machine est « Connectée » dans Réglages › Machines, et « Nouvelle session » la propose.']
    },
    relay: {
      title: 'Votre propre relais',
      card: 'Pour le téléphone, sans invitation.',
      gives: 'Le relais transmet les messages entre votre PC et votre téléphone, sans pouvoir les lire. Il tient sur un petit serveur, sans base de données à installer.',
      needs: ['Un serveur Linux joignable depuis internet, avec Node 22 ou plus récent.', 'Un nom de domaine qui pointe vers ce serveur, et un proxy HTTPS, Caddy par exemple.', 'Un compte GitHub, pour créer une OAuth App.'],
      steps: [
        { title: 'Installez le relais', blocks: ['Le relais tournera sous son propre compte : installez Node pour tout le système, et non avec nvm.', { command: 'relayInstall', where: 'Serveur du relais' }] },
        { title: 'Mettez HTTPS devant', blocks: ['Avec Caddy, qui obtient le certificat tout seul si les ports 80 et 443 sont ouverts :', { command: 'caddy', where: 'Caddyfile' }] },
        { title: 'Créez l’OAuth App sur GitHub', blocks: ['Dans GitHub, Settings › Developer settings › OAuth Apps. « Homepage URL » est l’adresse de votre relais. L’adresse de retour est celle de votre relais suivie de `/auth/github/callback`. Cochez « Enable Device Flow ».'] },
        { title: 'Répondez aux questions, une seule fois', blocks: ['Le relais demande son adresse publique, les identifiants de l’OAuth App, le compte GitHub autorisé et un contact.', { command: 'relayLaunch', where: 'Serveur du relais' }, 'Quand il tourne, arrêtez-le avec Ctrl+C.'] },
        { title: 'Faites-en un service', blocks: [{ summary: 'Voir le fichier du service', blocks: [{ command: 'relayUnit', where: '/etc/systemd/system/ledge-relay.service' }, 'Mettez dans `ExecStart` le chemin que donne `command -v ledge-relay`.'] }, { command: 'relayEnable', where: 'Serveur du relais' }] },
        { title: 'Reliez votre téléphone', blocks: ['Reprenez les étapes du [téléphone](#phone), avec l’adresse de votre relais.'] }
      ],
      check: ['L’adresse de santé répond « ok » :', { command: 'relayHealth' }],
      note: 'Pour inviter quelqu’un, ajoutez son identifiant GitHub numérique, entre guillemets, dans `/var/lib/ledge-relay/config.json` : `"allowedGithubIds": ["123", "456"]`. C’est le champ `id` de `https://api.github.com/users/son-compte`. Puis redémarrez le relais. Ce fichier contient des secrets : gardez-le privé.'
    },
    openrig: {
      title: 'Une équipe, avec OpenRig',
      card: 'Plusieurs agents, un seul tableau.',
      gives: 'Plusieurs agents qui travaillent ensemble, et un tableau pour suivre ce que vous leur demandez.',
      needs: ['Ledge installé sur la machine où l’équipe tournera, avec WSL ou Linux.', 'Ledge Desktop, relié à la machine : la suite se passe dans son écran OpenRig.', 'OpenRig 0.8.1 ou plus récent, qui s’installe à part.'],
      steps: [
        { title: 'Installez OpenRig', blocks: ['Suivez son guide sur [openrig.dev](openrig).'] },
        { title: 'Relancez le setup de Ledge', blocks: ['Il donne à OpenRig son propre service, pour qu’une mise à jour de Ledge ne l’arrête pas.', { command: 'setup', where: 'WSL ou serveur' }] },
        { title: 'Démarrez-le depuis Ledge', blocks: ['Ouvrez OpenRig dans la barre latérale, puis « Démarrer ». « Infrastructure » dit si tout va bien.'] },
        { title: 'Branchez Ledge', blocks: ['Dans Missions, « Connecter Ledge à OpenRig », puis « Redémarrer OpenRig ». Ses questions et ses autorisations arrivent alors dans « À toi », sur l’île et sur le téléphone.'] },
        { title: 'Choisissez qui répartit le travail', blocks: ['Facultatif : « Remplacer le kernel » met un seul coordinateur, Ledge, à la place de ceux d’OpenRig. « Revenir au kernel » défait tout.'] },
        { title: 'Faites une demande', blocks: ['« + Nouvelle demande » : décrivez ce que vous voulez en citant le projet.'] }
      ],
      check: ['Votre demande devient une carte dans Missions, puis passe dans « En cours ».'],
      note: 'L’équipe peut aussi recevoir les nouvelles issues d’un dépôt : voyez [Vos issues GitHub](#issues).'
    },
    issues: {
      title: 'Vos issues GitHub',
      card: 'Une issue s’ouvre, votre équipe s’en charge.',
      gives: 'Ledge surveille un dépôt et confie chaque nouvelle issue, une seule fois, à votre équipe OpenRig. Vous réglez qui peut en envoyer, quand elles partent et ce que l’équipe doit en faire.',
      needs: ['Une équipe qui tourne avec OpenRig : voyez [Une équipe, avec OpenRig](#openrig).', 'Un dépôt sur github.com, et `gh` connecté à votre compte.', 'WSL, Linux ou macOS. Faites-le sur une seule machine, celle de l’équipe : sur deux, chaque issue partirait deux fois.'],
      steps: [
        { title: 'Surveillez un dépôt', blocks: ['Indiquez votre dépôt et l’agent qui reçoit, sous la forme `membre@équipe` :', { command: 'issues', where: 'WSL ou serveur' }, 'Les issues déjà ouvertes ne partent pas : seules comptent celles qui s’ouvrent ensuite. Pour en confier une ancienne : `ledge issues give`, le dépôt, puis son numéro.'] },
        { title: 'Ce qui arrive à une nouvelle issue', blocks: ['Ledge regarde le dépôt toutes les 2 minutes et attend 15 minutes avant d’agir. Ensuite :', { terms: [
          { term: 'Un bug, une tâche', text: 'L’issue part à l’équipe, avec vos consignes et le travail qui existe déjà : PR, branches, worktrees.' },
          { term: 'Une demande de fonctionnalité', text: 'Ledge vous demande d’abord, sur le PC, l’île et le téléphone : « Faire » ou « Plus tard ».' },
          { term: 'Un inconnu', text: 'L’issue est laissée de côté et vous êtes prévenu. À vous de la donner ou non.' }
        ] }, 'Ledge lui-même n’écrit rien sur GitHub : ni commentaire, ni étiquette, ni fermeture.'] },
        { title: 'Changez un réglage', blocks: ['Les réglages sont gardés dans `~/.ledge/issues.json`. Ne modifiez pas ce fichier à la main : Ledge le réécrit. Passez par `edit`, avec seulement ce qui change :', { command: 'issuesEdit', where: 'WSL ou serveur' }, 'Ici, une issue attend 30 minutes, et une seule part à la fois. C’est pris en compte au passage suivant, sans redémarrer Ledge.', { settings: {
          to: { usual: 'aucun, à donner', what: 'L’agent qui reçoit les issues.', change: 'les prochaines issues vont au nouvel agent. Celles déjà données restent chez l’ancien.' },
          authors: { what: 'Qui peut envoyer une issue à vos agents. `collaborators` : vous, les membres et les collaborateurs du dépôt.', change: 'avec `all`, n’importe qui sur GitHub peut donner du travail à vos agents. À éviter sur un dépôt public.' },
          features: { what: 'Les étiquettes GitHub qui font d’une issue une demande de fonctionnalité, reconnues par leur début.', change: 'une issue avec une de ces étiquettes attend votre accord. Avec `""`, plus aucune ne l’attend : toutes partent directement.' },
          grace: { usual: '15 minutes', what: 'Le temps d’attente après l’ouverture d’une issue, pour laisser son auteur la corriger, la fermer ou ouvrir sa PR.', change: 'plus court, l’équipe commence plus tôt. Avec `0`, l’issue part au passage suivant.' },
          perPass: { usual: '3 issues', what: 'Le nombre d’issues données à chaque passage, au plus.', change: 'plus bas, l’équipe n’est pas submergée. Les autres attendent les passages suivants, aucune n’est perdue.' },
          stale: { usual: '2 heures', what: 'Le délai après lequel Ledge vous prévient qu’une issue donnée n’a été prise par personne.', change: 'plus court, vous le savez plus tôt. L’issue, elle, reste chez l’équipe.' },
          wake: { what: 'Que faire si l’équipe est arrêtée quand une issue est prête. `coordinator` : le coordinateur Ledge la relance. S’il ne tourne pas, vous êtes prévenu.', change: 'avec `no`, Ledge garde l’issue et vous prévient. À choisir si vous arrêtez parfois l’équipe exprès.' },
          checkout: { usual: 'le dossier du projet', what: 'Votre copie locale du dépôt, où Ledge cherche les branches et worktrees qui parlent déjà de l’issue.', change: 'à indiquer si le dépôt n’est dans aucun projet de Ledge. Sans dossier, ce travail local n’est pas signalé à l’équipe.' },
          paused: { usual: 'active', what: 'Met la surveillance en pause.', change: 'plus rien ne part. `ledge issues resume`, suivi du dépôt, reprend aussi ce qui s’est ouvert entre-temps.' }
        }, usual: 'Par défaut :', change: 'Si vous le changez :' }, 'Un changement ne vaut que pour la suite. Une issue déjà laissée de côté ou proposée le reste : donnez-la avec `ledge issues give`.'] },
        { title: 'Écrivez vos consignes', blocks: ['Trois fichiers texte disent à l’équipe comment travailler. Créez seulement ceux que vous voulez changer. Cette commande donne leur emplacement et vos réglages actuels :', { command: 'issuesShow', where: 'WSL ou serveur' }, { terms: [
          { term: '`bug.md`', text: 'Pour un bug ou une tâche.' },
          { term: '`feature.md`', text: 'Pour une fonctionnalité que vous avez acceptée.' },
          { term: '`review.md`', text: 'Quand une PR existe déjà pour l’issue.' }
        ] }, { summary: 'Voir un exemple de `bug.md`', blocks: [{ command: 'issuesBug', where: 'bug.md' }, 'Ledge remplace `{number}` par le numéro, `{url}` par le lien et `{prs}` par les PR à relire.'] }, 'Sans fichier, l’équipe vérifie, vous fait un rapport et ne change rien avant votre accord. Si vous retirez cette dernière ligne de vos consignes, elle peut agir sans vous attendre. Les règles de sécurité de Ledge restent, quoi que vous écriviez.'] }
      ],
      check: ['Cette commande montre ce que l’équipe recevrait pour l’issue 42, sans rien envoyer :', { command: 'issuesPreview', where: 'WSL ou serveur' }],
      note: '`ledge issues list` montre vos surveillances, ce qui attend et les problèmes. `ledge issues pause`, suivi du dépôt, suspend tout ; `ledge issues rm` retire la surveillance.'
    },
    dictation: {
      title: 'La dictée',
      card: 'Parler à vos agents, sur votre PC.',
      gives: 'Parlez au lieu de taper. Whisper transcrit sur votre PC : aucun son n’est enregistré ni envoyé.',
      needs: ['Ledge Desktop sur Windows, et un micro.', 'Un processeur avec AVX2. Une carte graphique compatible Vulkan rend la transcription plus rapide.', '1,6 Go libres pour le modèle « Précis », ou 490 Mo pour « Léger ».'],
      steps: [
        { title: 'Activez-la', blocks: ['Dans Réglages › Dictée, choisissez le modèle, puis activez la dictée. Il se télécharge une seule fois.', { shot: 'dictation', alt: 'Réglages › Dictée, avant de l’activer' }] },
        { title: 'Parlez', blocks: ['Dans le champ de réponse ou de lancement, maintenez Ctrl+Espace, ou cliquez sur le micro. Échap annule.'] }
      ],
      check: ['Votre phrase s’écrit dans le champ pendant que vous parlez.'],
      note: 'Dans Réglages › Dictée, vous choisissez aussi le micro, la langue, le raccourci et les mots à bien écrire.'
    },
    update: {
      title: 'Mettre à jour, désinstaller',
      card: 'D’un clic, ou à la main.',
      gives: 'Ledge ne se met jamais à jour sans votre clic, et vos sessions continuent pendant ce temps.',
      steps: [
        { title: 'Depuis Ledge Desktop', blocks: ['Un point sur le bouton des réglages signale une nouvelle version. « Installer », dans Réglages › Général, met à jour l’application et les démons connectés, serveurs compris.'] },
        { title: 'À la main', blocks: ['Pour une machine sans Ledge Desktop :', { command: 'update', where: 'WSL ou serveur' }] },
        { title: 'Désinstaller', blocks: ['Sur chaque machine, cette commande retire les hooks de Ledge et son service, sans toucher aux vôtres :', { command: 'uninstall', where: 'WSL ou serveur' }, 'Ajoutez `--purge` pour effacer aussi `~/.ledge`, ses projets et son journal. Retirez ensuite le paquet avec `npm rm -g @paradow/ledge`. Si vous aviez branché OpenRig, son service reste : `systemctl --user disable openrig-daemon.service` l’empêche de redémarrer tout seul. Sur Windows, désinstallez Ledge Desktop depuis Paramètres › Applications.'] }
      ]
    },
    help: {
      title: 'Ça ne marche pas',
      card: 'Les blocages connus, et quoi faire.',
      gives: 'Commencez par relancer `ledge setup` : sa dernière ligne dit souvent quoi changer.',
      steps: [
        { title: 'Ledge Desktop ne trouve pas le démon', blocks: ['Il le cherche dans votre distribution WSL par défaut, avec son utilisateur par défaut. Vérifiez les deux :', { command: 'wslWhich', where: 'PowerShell' }, 'L’étoile doit être sur la distribution où vous avez installé Ledge. Sinon, changez-la, puis relancez Ledge Desktop :', { command: 'wslDefault', where: 'PowerShell' }] },
        { title: 'WSL s’ouvre en root', blocks: ['Si `whoami` répond `root`, indiquez votre utilisateur, puis relancez la distribution avec `wsl --terminate`. Cela ferme tout ce qui y tourne.', { command: 'wslUser', where: '/etc/wsl.conf' }] },
        { title: 'Le port est bloqué', blocks: ['`TcpTestSucceeded` doit valoir `True`. Sinon, regardez `localhostForwarding` et `networkingMode` dans `%USERPROFILE%\\.wslconfig`, puis votre VPN ou votre pare-feu.', { command: 'port', where: 'PowerShell' }] },
        { title: 'Un serveur reste hors ligne', blocks: ['Dans Réglages › Machines, « Tester » donne la cause : alias introuvable, clé refusée, clé du serveur pas encore approuvée, Ledge absent ou arrêté.'] },
        { title: 'Une session est en lecture seule', blocks: ['Elle a été lancée sans Ledge. « Rattacher à Ledge » vous permet d’y répondre, pour Claude Code et Codex.'] },
        { title: 'Autre chose', blocks: ['Le journal du démon est dans `~/.ledge/daemon.log`. Relisez-le avant de le partager, puis ouvrez un ticket sur [GitHub](issues).'] }
      ]
    }
  }
};

export type SetupCatalogue = typeof setupFr;
