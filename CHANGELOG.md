# Changelog

Newest first. `pnpm version:set <x.y.z>` adds a section from the Conventional Commit subjects since the last final tag; edit it in the `chore: release` pull request if a line needs it. The release's notes and Ledge Desktop's « Quoi de neuf » come from this file.

Releases up to 0.80.0: see https://github.com/kl-ledge/ledge/releases.

## 0.99.4 - 2027-01-02

### Corrections

- **Claude et Codex ralentissent beaucoup moins l'ordinateur quand de nombreux agents travaillent en même temps** (Linux et WSL, processeur x64). À chaque outil utilisé, l'agent prévient Ledge avec un petit programme bien plus rapide. `ledge setup`, que la mise à jour lance, le met en place.
- **À faire une fois si tu utilises Codex :** à son prochain démarrage, il te demande d'approuver les hooks de Ledge, qui ont changé. D'ici là, Ledge ne voit plus en direct les outils qu'il utilise.

## 0.99.3 - 2027-01-02

### Nouveautés

- **Réponds aux demandes d'un agent dans son chat, sur l'ordinateur.** Une question, une note à valider ou un compte rendu s'affiche au-dessus du champ du message. « Plus tard » replie la demande sur une ligne. Dans Projets comme dans l'Atelier, « t'attend » montre quelle session attend ta réponse. La vue Tâches, devenue inutile, est retirée.

### Corrections

- **Sur un téléphone Android, le clavier ne cache plus le bas du champ du message.** Le bouton d'envoi, le modèle et le contexte restent visibles, et l'en-tête ne sort plus de l'écran.

## 0.99.2 - 2027-01-01

### Nouveautés

- **Le champ du message dit le modèle de l'agent et le contexte qui lui reste**, sur téléphone et tablette. Touche le modèle pour le changer, le contexte pour en voir le détail. Les suggestions au-dessus du champ sont retirées.

### Corrections

- Le terminal du téléphone a le même en-tête que le chat, et « Fil » y ramène.
- Dans une équipe OpenRig, les noms des agents ne sont plus coupés sur téléphone, et leur contexte ne passe en orange qu'au-delà du seuil.
- Une mission qui pose une question laisse plus de place à son contenu.
- Écrire dans un chat ne fait plus zoomer la page sur iPhone.

## 0.99.1 - 2027-01-01

### Corrections

- **Le téléphone range bien tes agents par projet.** Ceux qui travaillent dans un dossier à part (un worktree) avaient chacun leur groupe, sur l'accueil comme dans l'Atelier. Ils sont réunis sous le nom de leur projet, et « Écrire au groupe » écrit à tout le projet.
- **La branche de chaque agent est de retour** sur l'accueil du téléphone et de la tablette.

## 0.99.0 - 2027-01-01

### Nouveautés

- **Ledge sur téléphone et tablette est refait.** Tes agents sont rangés par projet, ceux qui t'attendent en premier. Trois onglets suffisent : Agents, Atelier et OpenRig. Sur tablette, le chat s'ouvre à côté de la liste ou de la carte.
- **Le chat du téléphone se lit en entier.** La réponse de l'agent est complète, son travail est replié, et tu réponds à sa question d'un appui ou avec tes mots.
- **Ouvre les maquettes de tes agents sur ton téléphone.** Depuis le chat ou une mission, essaie la page, puis réponds sans la quitter. Elle arrive chiffrée de ton PC et n'a pas accès à Internet.
- **L'Atelier du téléphone montre qui parle à qui.** Touche un agent pour ouvrir son chat, ou un lien pour lire leurs messages et leurs tâches.
- **OpenRig commence par tes missions sur le téléphone.** Tu y vois ce qui t'attend, les tâches, les agents et les livrables, et tu réponds sur place.
- **Dans le chat, ce qui arrive devient lisible, sur l'ordinateur comme sur le téléphone.** Messages entre agents, tâches, décisions et commandes de fond s'affichent en bulles, en cartes ou en une ligne. Plus de texte brut avec des balises, même dans le nom d'une session.

### Corrections

- **Autorisations sur le téléphone :** pour une demande d'OpenRig, c'est la même règle que sur l'ordinateur, une fois ou refuser. Si Ledge ne connaît pas toute la commande, il faut répondre sur le PC.
- **« Oui » envoyé plusieurs fois** ne s'affiche plus en double sur le téléphone.
- **Ledge sollicite moins le processeur quand OpenRig tourne.**
- **Une machine distante prend moins de mémoire.** Chaque liaison occupe environ 15 Mo au lieu de 55 à 70.

### Autres

- Les MR et PR quittent le téléphone : elles se lisent dans Ledge Desktop. Leurs notifications arrivent encore et ouvrent l'accueil.
- Mets aussi le démon à jour : sans lui, le téléphone garde l'ancien onglet OpenRig et n'ouvre pas les maquettes.

## 0.98.4 - 2027-01-01

### Corrections

- **Un mot envoyé plusieurs fois, comme « Oui », ne s'affiche plus en double sur le téléphone.** Il n'était envoyé qu'une fois : seul l'affichage se trompait.
- **Ledge sollicite moins le processeur quand OpenRig tourne.** Il ne relit plus tout l'état d'OpenRig toutes les 5 secondes.

## 0.98.3 - 2027-01-01

### Corrections

- **Le téléphone ne devient plus noir en ouvrant une PR.** Cela arrivait avec une demande prête à fusionner que personne n'avait approuvée, quand aucune approbation n'était demandée.
- **Ledge charge moins de choses au démarrage.** Le fil d'une session archivée reste sur le disque jusqu'à ce que tu l'ouvres.

## 0.98.2 - 2027-01-01

### Corrections

- **Lancer une session depuis l'Atelier t'y laisse.** Son onglet ne s'ouvre plus par-dessus : la vue va au nouvel agent, et un clic sur lui ouvre son chat. La flèche à côté de « Lancer » permet toujours d'ouvrir un onglet.

## 0.98.1 - 2027-01-01

### Corrections

- **« Nouvelle session » s'ouvre au milieu de la fenêtre**, et non plus collée en haut.
- **« Dernier choix pour ce projet retenu »** a sa propre ligne, sous l'effort. Avant, ce texte recouvrait « limite 5 h » dans le menu de l'agent.

## 0.98.0 - 2026-12-31

### Nouveautés

- **La vue « MR et PR » est refaite.** Un tableau dit où en est chaque demande GitLab ou GitHub : approbations, commentaires, pipeline, et ce qu'il reste à faire. Tes demandes, celles à relire et celles fusionnées récemment sont séparées, avec un filtre par dépôt et une recherche.
- **Une demande s'ouvre dans Ledge, en page entière.** Tu y lis la description, les fichiers modifiés, le pipeline et les commits. Tu réponds aux commentaires, tu les marques résolus et tu fusionnes quand tout est réuni ; sinon, Ledge dit ce qui manque.
- **Relis une MR sans quitter Ledge.** Commente les lignes, écris un message, puis publie le tout en une fois : simple commentaire, demande de changements ou approbation. Personne ne voit rien avant. Tu peux aussi demander un relecteur.
- **Confie une MR à un agent.** Il corrige les remarques, pousse le code et prépare les réponses ; ou il relit la MR d'un collègue et te propose ses commentaires. Il travaille dans une copie à part, même si le dépôt n'est pas encore sur ton PC. Tu relis, modifies, gardes ou jettes chaque texte : Ledge n'envoie que ceux que tu gardes.
- **« Fusionner ensuite » attend que tout soit réuni.** Ledge fusionne une seule fois, et annule si un collègue écrit, si le pipeline échoue ou si un autre commit arrive. L'île et le téléphone te le disent.

### Corrections

- **Raccourcis :** quand une fenêtre est ouverte, une touche ne déclenche plus une commande derrière elle.
- **Claude Code :** quand il demande si tu fais confiance à un dépôt, la session dit qu'elle t'attend. Avant, elle restait sur « démarre ».

### Autres

- La vue « MR et PR » demande aussi la mise à jour du démon.
- Elle utilise les outils `glab` et `gh` déjà connectés sur ton PC.
- La consigne interdit à l'agent de publier, d'approuver ou de fusionner lui-même. Mais s'il peut se servir de `glab` ou `gh` dans son terminal, Ledge ne peut pas l'en empêcher : garde des autorisations prudentes pour ces commandes.

## 0.97.0 - 2026-12-31

### Nouveautés

- **Donne un rôle à tes agents.** Dans Réglages › Rôles, écris une fois les consignes d'un relecteur ou d'un testeur, puis lance une session avec ce rôle : tu n'as plus qu'à dicter sa mission. Un rôle vaut partout, ou se complète pour un seul projet. Il peut fixer les agents possibles, leur modèle et leur autonomie.
- **Tes agents peuvent proposer de changer un rôle.** Tu vois leur raison et les lignes changées, sur Ledge Desktop comme sur le téléphone, et rien ne s'écrit sans ton accord. L'ancienne version est gardée.
- **« Nouvelle session » est plus compacte, et s'ouvre avec Ctrl+N.** Le premier message est devenu facultatif : l'agent peut attendre le tien.
- **Les réglages sont rangés par familles**, avec une recherche.
- **La liste des projets est plus claire.** Chaque session montre son état, sa branche et son sujet, et rien ne les cache au survol. Un clic replie un projet. Une demande hors de vue est signalée en bas de la liste.
- **Dans Tâches, les tâches terminées sont masquées au départ.** Trois filtres, avec leur nombre, les montrent ou les cachent.
- **Dans l'Atelier, le petit chat d'un agent laisse plus de place à la conversation.** Une ligne compte ses sous-agents et ses commandes en cours ; un clic sur un nombre ouvre la liste.

### Corrections

- **Fenêtre détachée :** Ctrl+` fait de nouveau passer une session du fil au terminal, et retour.
- **Dictée :** si rien n'a été entendu dans « Nouvelle session », Ledge le dit au lieu de lancer.

### Autres

- Les rôles demandent aussi la mise à jour du démon.
- Le petit chat d'un agent n'a plus d'onglet « Tâches » : elles s'ouvrent depuis le trait entre deux agents, ou dans la vue Tâches.
- « Ajouter un projet » n'est plus dans la barre latérale : un projet s'ajoute depuis « Nouvelle session » ou les réglages.

## 0.96.0 - 2026-12-31

### Nouveautés

- **Les commandes en arrière-plan, sous tes yeux.** Au-dessus du champ de réponse, « Commandes » liste ce que ton agent laisse tourner en arrière-plan, et depuis quand. Au bas du fil, la commande en cours porte sa description plutôt que sa ligne de commande. Cela marche pour Claude Code.
- **Dans l'Atelier, un agent dont une commande tourne encore reste au travail.** Son tour est fini, mais son cercle le dit, avec la durée. Avant, il passait pour disponible.
- **L'Atelier montre les tâches entre tes agents.** Un trait porte le nombre de tâches en cours et en attente, à la place du nombre de messages. Un clic les ouvre dans l'onglet « Tâches », à côté des messages. Le chat d'un agent a aussi son onglet « Tâches ».

### Corrections

- **Atelier :** la zone d'un projet s'agrandit et se resserre avec son nombre d'agents. Avant, elle restait trop grande après un départ.
- **Atelier :** sous un agent, tu lis ce qu'il fait maintenant, et plus sa première demande. Le coin de Ledge et les boutons « Détacher » et « Ramener » n'y sont plus : le menu de l'onglet détache et ramène l'Atelier.
- **Missions :** une question que tu écris depuis une carte « En cours » arrive signée à l'agent, et reste sur la carte avec sa réponse. Avant, l'agent ne savait pas qui lui écrivait ni comment répondre.
- **Téléphone :** l'image d'une question ouverte trop tôt finit par s'afficher. Ouverte avant que l'app soit reconnectée à ton PC, elle affichait « Image indisponible » et ne réessayait jamais.
- **Ligne de commande :** la sortie d'une commande `ledge` envoyée à un autre programme n'est plus coupée à 64 Ko, par exemple avec `ledge status --json`.

### Autres

- **`ledge tui` n'existe plus.** Ledge Desktop et le téléphone le remplacent. La mise à jour retire aussi le profil « Ledge » qu'il avait ajouté à Windows Terminal. Un téléphone se lie et se retire maintenant depuis Ledge Desktop seulement.
- Les commandes en arrière-plan demandent aussi la mise à jour du démon.
- L'Atelier ne montre pas encore les tâches des agents d'une autre machine.
- L'accueil du site montre les issues GitHub dans Missions.

## 0.95.0 - 2026-12-31

### Nouveautés

- **Suis tes issues GitHub dans Missions.** Chaque issue que Ledge confie à ton équipe a sa carte, avec une pastille « GitHub #43 ». Son panneau montre le lien, l'auteur et le texte de l'issue. Une issue gardée parce que l'équipe est arrêtée a aussi la sienne.
- **Une question de l'équipe arrive sur la carte de son issue**, qui passe dans « À toi ».
- **Les captures citées dans une question s'affichent**, sur Ledge Desktop et sur le téléphone. Un clic les agrandit. Avant, tu ne voyais que le chemin du fichier.

### Corrections

- **Notifications du téléphone et de l'iPad :** Ledge envoyait parfois un identifiant mal formé, que le service de notification pouvait refuser. Si un problème de la surveillance des issues n'a pu être envoyé à aucun appareil, Ledge réessaie pendant une dizaine de minutes.

### Autres

- Le site a un guide de la surveillance des issues GitHub, avec tous ses réglages.
- Les cartes et les captures demandent aussi la mise à jour du démon.

## 0.94.0 - 2026-12-31

### Nouveautés

- **Un nouvel Atelier dans Ledge Desktop : vois tes agents travailler et se parler.** Les tables laissent la place à un tableau. Chaque projet y a sa zone, chaque agent est un cercle avec le logo de son outil, sa tâche et son état. Un trait relie ceux qui se sont écrit aujourd'hui, avec le nombre d'échanges quand il est récent.
- **Le chat s'ouvre à côté de l'agent.** Un clic sur un agent ouvre sa session près de lui, en Fil ou en Terminal : tu lis, tu réponds et tu donnes ton accord sans quitter le tableau. Un clic sur un nombre montre l'échange entre les deux agents.
- **Qui a besoin de toi, d'un coup d'œil.** La barre compte les agents au travail, ceux qui t'attendent et les disponibles ; un clic sur un compte les met en avant. Un agent dont la réponse finit par une question porte maintenant l'étiquette « Une question ».
- **Les arrivées, les départs, les relèves et les premiers échanges s'animent.** La pause de l'Atelier et le réglage « réduire les animations » les arrêtent.
- **Un pack peut décrire ses propres animations.** Le guide des packs explique comment. Les packs existants marchent toujours.

### Autres

- Les images de table, de fiches et de chaises d'un pack ne servent plus dans Ledge Desktop : l'Atelier n'a plus de tables.
- Les échanges du jour sont comptés par le démon : mets-le aussi à jour pour les voir tous.
- L'Atelier de l'iPad et l'application du téléphone ne changent pas.

## 0.93.1 - 2026-12-30

### Autres

- **Le clip « What's up ? » de la surveillance des issues**, qui manquait à la 0.93.0. Au premier démarrage après la mise à jour, Ledge Desktop montre comment une demande de fonctionnalité te parvient, et comment ton équipe revient vers toi sur un bug.
- **Le site de Ledge est à jour.** Sa page d'accueil présente tout ce que fait Ledge aujourd'hui, et une nouvelle page explique l'installation, une section par configuration.

Rien d'autre ne change dans Ledge Desktop, sur le téléphone ni dans le démon.

## 0.93.0 - 2026-12-30

### Nouveautés

- **Ledge surveille les issues GitHub d'un dépôt et les confie à ton équipe.** `ledge issues add <hôte/propriétaire/nom> --to <siège>` : toutes les 2 minutes, Ledge lit les issues ouvertes et donne chaque nouvelle, une seule fois, au siège OpenRig choisi. Celles qui étaient déjà ouvertes au moment de l'ajout ne partent pas seules : `ledge issues give` en confie une à la main.
- **Une demande de fonctionnalité attend ta réponse.** Ledge te demande « Faire » ou « Plus tard » avant de la confier.
- **Une équipe arrêtée est relancée.** Quand une issue attend et que le rig est arrêté, Ledge demande au coordinateur de le relancer, et te prévient si l'équipe n'est pas revenue après 30 minutes. `--wake no` l'en empêche, `ledge issues pause` suspend la surveillance.

Rien n'est surveillé tant que tu n'as pas ajouté un dépôt. Tout se règle dans le terminal, et un agent ne peut pas changer ces réglages.

## 0.92.1 - 2026-12-30

Rien ne change à l'écran : cette version ne touche ni Ledge Desktop, ni le téléphone, ni le démon.

### Autres

- **Des versions publiées plus vite.** Les installeurs sont construits et testés avant la publication, qui n'a plus qu'à les signer et à vérifier leur signature. Un installeur qui ne se construit pas bloque la version avant qu'elle soit annoncée.

## 0.92.0 - 2026-12-29

### Nouveautés

- **Prends la main dans le navigateur d'un agent.** Quand une page demande une connexion, « Prendre la main », dans l'onglet Navigateur de Ledge Desktop, te laisse cliquer, taper et coller dans la page de l'agent, sans ouvrir une autre fenêtre. « Rendre la main » (ou Maj Échap) lui rend la page et propose de le prévenir : il continue, connecté. Ce que tu tapes ne va ni dans le fil, ni dans un journal. Pour les agents de cette machine, quand le direct est actif.
- **Claude sait qu'il peut te le demander.** Au début de sa session, Ledge lui dit qu'il peut laisser une page de connexion ouverte et te proposer de prendre la main.
- **Les boîtes de dialogue de la page s'affichent dans Ledge** tant que tu as la main : tu y réponds directement.

## 0.91.0 - 2026-12-28

### Nouveautés

- **Consommation Antigravity CLI.** Ledge lit désormais les limites 5 h et semaine d'Antigravity CLI (`agy usage --json`) et les affiche partout comme Claude Code, Codex et Cursor : puce à l'étincelle Gemini dans la barre d'état, détail au clic avec les deux groupes (**Modèles Gemini** et **Modèles Claude et GPT**), limite 5 h dans **Nouvelle session**, **Comptes lus** dans Réglages › Général, ligne d'usage du TUI (`✦`) et écran **Réglages › Usage** sur téléphone.
- **Plusieurs demandes sur une mission.** Dans la vue Missions d'OpenRig, chaque carte indique combien de demandes t'attendent : tu y réponds l'une après l'autre depuis son panneau, y compris aux autorisations écrites par l'agent avec ses propres choix, et la carte indique la fraîcheur de sa lecture.

### Corrections

- **Détail d'une carte Missions et OpenRig lent.** Un OpenRig qui répond lentement n'apparaît plus comme inconnu, le détail d'une carte ne tourne plus indéfiniment et remonte ses erreurs proprement.
- **Hooks Claude Code plus rapides.** Un chemin court évite de recharger tout le schéma du protocole à chaque appel d'outil.

## 0.90.1 - 2026-12-27

### Corrections

- **Sur le téléphone, « Réception non confirmée » ne bloque plus une session.** Quand la connexion se coupait pendant un envoi et que Ledge redémarrait, le champ du fil restait fermé pour de bon et le message restait collé en bas, sous les réponses plus récentes. Le champ se rouvre, l'avertissement reste, et le message garde sa place dans le fil. « Interrompre » avait le même blocage.
- **Antigravity CLI 1.6.4 : Ledge voit des demandes qu'il manquait**, celles d'un outil MCP, d'un fichier à créer, d'une longue commande ou d'un sous-agent.
- **Ledge n'approuve plus une commande d'Antigravity dont des lignes sont cachées.** Il lit la commande entière quand il le peut ; sinon il refuse de l'accepter, et tu réponds dans le terminal.

## 0.90.0 - 2026-12-26

### Nouveautés

- **Une galerie de packs.** Dans Réglages › Apparence, « Découvrir des packs » ouvre la galerie publique de Ledge : chaque pack montre l'Atelier qui le porte, son auteur, ses thèmes et son poids. Un clic l'installe, vérifié comme un .zip reçu, et Ledge le porte aussitôt.
- **Les mises à jour ne sont jamais automatiques.** À l'ouverture de Réglages › Apparence, un pack de la galerie qui a une version plus récente dit « Nouvelle version », et son menu propose « Mettre à jour ». Si tu as déjà un pack du même nom, le tien n'est pas touché.
- **« Signaler ce pack »**, sur la page d'un pack de la galerie, ouvre une demande GitHub préremplie.
- **Partage tes packs dans la galerie.** « Partager dans la galerie… », dans le menu ⋯ d'un pack, vérifie le pack, te fait accepter les règles de la galerie et la licence CC BY 4.0, crée le .zip dans Téléchargements et ouvre sur GitHub une demande déjà remplie dans la langue de Ledge. Il reste à y déposer le fichier ; le responsable de la galerie accepte le pack, ou explique pourquoi non.

## 0.89.0 - 2026-12-26

### Nouveautés

- **Des packs à donner et à recevoir.** Dans Réglages › Apparence, dépose un pack reçu en .zip, ou choisis-le, pour l'installer. Ledge le montre avant de l'installer et dit tout ce qui ne va pas s'il le refuse. Un .zip qui contient autre chose que des images et un `pack.json` est refusé.
- **Si un pack du même nom est déjà là**, Ledge dit s'il est identique, et te laisse le remplacer ou garder les deux.
- **Le menu ⋯ d'un pack l'exporte en .zip** dans ton dossier Téléchargements, celui de Windows quand Ledge tourne dans WSL. Le même menu retire un pack.

## 0.88.4 - 2026-12-26

### Corrections

- **Sur le téléphone, la flèche retour mène toujours à l'écran parent.** Un chat revient à la liste des sessions, un rig à la liste des rigs, une MR ou une PR à sa liste, même si tu es passé par un autre onglet entre-temps. Avant, elle rouvrait la dernière page vue. Réglages revient à l'écran d'où tu l'as ouvert.

## 0.88.3 - 2026-12-26

### Corrections

- **Sur le téléphone, tu peux écrire pendant que l'agent travaille**, comme sur Ledge Desktop. Le champ du fil était fermé jusqu'à la fin du tour ; il reste ouvert, et l'agent lit ton message à la suite.
- **Un message envoyé pendant un long tour reste dans le fil.** Il pouvait en disparaître au bout de quelques secondes, jusqu'à ce que l'agent le lise.

## 0.88.2 - 2026-12-25

### Sécurité

- **Mise à jour conseillée si tu as la 0.88.0 ou la 0.88.1.** Un dépôt piégé, ou un chemin écrit dans une carte, pouvait détourner l'ouverture des maquettes.
- **Citer une maquette ne lance plus rien dans son dépôt.** Ledge ne lit l'historique git que des dépôts où une session travaille. Ailleurs, la date affichée est celle du fichier.
- **Un dossier `docs/mockups` qui est un lien ne donne plus accès à ce qu'il contient.** La page demandée s'ouvre seule, sans les images et styles voisins.
- **Sur Windows, un chemin réseau cité dans une carte est toujours refusé**, quelle que soit la façon dont il est écrit.
- **Un lien vers un type de fichier que Ledge ne sert pas répond « introuvable »**, au lieu de pouvoir arrêter le service.

### Nouveautés

- **Des packs pour changer l'apparence de Ledge.** Dépose le dossier d'un pack dans `~/.ledge/packs`, puis choisis-le dans Réglages › Apparence : couleurs, mascottes, icônes des outils, fonds et décor de l'Atelier. Un pack ne contient que des images et un `pack.json`, jamais de code. Un pack inutilisable dit pourquoi. L'assistant Ledge, l'île et le téléphone gardent leur apparence. Pour en créer un : `docs/guides/packs.md`.

## 0.88.1 - 2026-12-24

### Corrections

- **Les maquettes d'une mission sont là dès la première demande.** Livrables liste aussi les maquettes, ou le dossier de maquettes, dont le chemin est écrit dans le texte d'une tâche, et celles des demandes qui te sont adressées. Avant, seules les preuves déclarées des tâches entre agents comptaient.
- **Une maquette HTML rangée dans le dossier de sa mission s'affiche avec ses images.** Elles manquaient.
- **« ▣ n » quitte les cartes du tableau Missions.** Le nombre de maquettes se lit dans le détail de la carte, sur l'onglet Livrables.
- **« Ouvrir dans Ledge » remplace « Navigateur » sur une maquette de la carte.** Elle s'ouvre dans l'aperçu de Ledge, qui garde « Ouvrir dans le navigateur ».
- **« Copier le chemin » donne le chemin absolu de Windows** (`\\wsl.localhost\…`), à coller dans l'Explorateur ou un navigateur. Le fichier d'une autre machine garde son chemin.
- **Sur Windows sans WSL, Ledge ne lance plus `reg.exe`.** Des antivirus le signalaient, parfois chaque minute. Ledge Desktop lit lui-même l'environnement dans le registre.

## 0.88.0 - 2026-12-23

### Nouveautés

- **Ouvrir les maquettes depuis Ledge.** Une session qui a des maquettes a un onglet « ▣ Maquettes » : d'abord celles qu'elle a écrites, puis les plus récentes de `docs/mockups/` du projet, avec « Voir toutes ». Dans l'IDE, la pastille « ▣ n » de la barre de la session ouvre cette liste à côté.
- **« ▣ n » sur une carte de mission**, quand ses lignes donnent des maquettes en preuve. Un clic ouvre Livrables, où les maquettes viennent en tête.
- **L'aperçu dans Ledge.** Une maquette s'ouvre dans un onglet, avec ‹ › pour passer à la suivante, ses captures, « Copier le chemin » et « Ouvrir dans le navigateur ». Une toile `.dc.html` est signalée « ne s'ouvre pas seule » et propose son export, ses captures ou son dossier.
- **« Diviser en bas ».** Un groupe d'éditeurs se divise aussi vers le bas, d'un niveau : par le bouton de sa barre, le menu d'un onglet ou la palette. Ctrl Alt ↑ / ↓ déplace l'onglet dans la colonne, et un onglet lâché sur le bas d'un groupe ouvre un groupe dessous.

### Corrections

- **Une mise à jour ne se dit plus « échouée » pendant que le service redémarre.** L'arrêt de `systemctl restart` par le redémarrage lui-même était lu comme un échec.
- **Une version publiée juste après une mise à jour s'installe.** La mise à jour interroge le registre npm au lieu de sa liste de versions en cache, qui répondait « No matching version found ».

## 0.87.0 - 2026-12-23

### Nouveautés

- **OpenRig › Missions : tout ce qui revient pour ta demande.** Les nouvelles de Ledge arrivent en tête de l'onglet « Activité », en entier. La dernière s'affiche sur la carte, avec un point bleu tant que tu ne l'as pas lue. Une demande livrée met son résultat en vert en tête du panneau.
- **Ouvrir une carte vaut « Vu ».** Les nouvelles montrées sont fermées dans OpenRig, ce qui arrête leur rappel, et l'historique le dit.
- **L'île te montre une fois le résultat d'une demande livrée**, jusqu'à « Voir le résultat » ou « Plus tard ». Les nouvelles, elles, restent hors de l'île.
- **Une demande que personne n'a prise depuis plus de 5 min** passe en ambre, dit depuis quand, et « Réveiller Ledge » vient en tête du panneau.
- **Une demande dont le travail avance chez une équipe** passe dans « En cours », au nom du siège qui la tient.
- **Réglages › OpenRig dit comment tes nouvelles te parviennent.** Si elles n'arrivent qu'en résumé, un lien « Recevoir tout de suite (B) » change ce réglage.

## 0.86.2 - 2026-12-23

### Corrections

- **OpenRig › Missions : une mission terminée après de nombreux allers-retours passe en « Livré ».** Au-delà de 8 passages de main, elle restait « En attente » pour de bon, alors que tout était clos.

## 0.86.1 - 2026-12-23

### Améliorations

- **Ledge, le coordinateur, prend ta demande dès qu'elle arrive.** Il la réclame avant tout le reste, puis, s'il la confie à une équipe, la met en attente sur le travail de cette équipe.
- **OpenRig › Missions : le nombre de nouveautés d'une carte compte aussi les nouvelles qu'OpenRig n'a pas fait passer par le relais.** Avant, il restait à 0 pour une nouvelle qui n'avait pas été publiée.

### Corrections

- L'hôte des volets de terminal se ferme quand il n'a plus de volet, que le daemon soit connecté ou non.

## 0.86.0 - 2026-12-23

### Nouveautés

- **OpenRig › Missions : une demande, une seule carte.** Toutes ses tâches y sont, même quand plusieurs agents travaillent en même temps. La carte passe dans « À toi » dès que l'un d'eux t'attend.
- **Réponds sans quitter le tableau.** Ce dont la mission a besoin s'affiche en haut du panneau : une question avec ses choix, une autorisation avec sa commande exacte (« Autoriser une fois » ou « Refuser »), un agent à réveiller. Si Ledge ne connaît pas la commande entière, il ne te propose pas de l'autoriser.
- **Trois onglets : « Activité », « Livrables », « Demande ».** Qui travaille et l'historique ; le compte rendu en entier, la pull request et les vérifications ; ta demande et tes réponses.
- **« Sans mission » se règle depuis la carte.** Rattache la tâche à une mission en cours ou à une nouvelle. C'est définitif : OpenRig ne permet pas de la retirer.
- **Écris à l'agent de ton choix** en bas du panneau. Le menu ⋯ d'une tâche permet de la réassigner ou de l'annuler.

### Améliorations

- **Ce que tu as autorisé ou refusé depuis Missions reste écrit** dans « Historique » et « Demande », avec la commande.
- Une carte en cours ou livrée dit où en est le travail, avec la dernière note de l'agent ou la tâche en cours.
- Après ta réponse, la carte reste dans « En attente » jusqu'à ce que l'agent reprenne vraiment.
- Dans Topologie, un clic sur la mission d'une tâche ouvre sa carte.
- Un agent qui ne donne plus signe est « Sans activité » partout : Topologie et le téléphone disaient « Lâché ».
- Les missions que les équipes lancent d'elles-mêmes ne te notifient pas ; celles que tu demandes, si.

### Corrections

- **OpenRig arrêté : Missions le dit**, au lieu de « OpenRig ne répond pas ».

## 0.85.0 - 2026-12-23

### Nouveautés

- **OpenRig › Topologie : tes équipes sur une carte.** Elle montre qui dirige qui (« Équipes ») ou les tâches en vol (« Flux »), et « Toi » rassemble ce que les équipes te demandent. Elle remplace « Rigs ».
- **Un clic sur un agent, et tu agis** : le réveiller, lui écrire, voir son terminal, changer son modèle, le relancer à neuf ou l'arrêter. Avant un arrêt, tu vois les tâches qu'il tient et tu choisis à qui elles vont.
- **OpenRig › Spécifications : les recettes de tes équipes.** Celles de tes dépôts, les tiennes, celles de Ledge et celles d'OpenRig, avec la composition, le YAML et ce que fait chaque rôle. Cette section remplace « Rôles ».
- **Lance une équipe depuis sa spec**, avec un nom, un dossier et un modèle par rôle. Tu peux aussi dupliquer une spec pour l'adapter.
- **Une équipe qui s'est écartée de sa spec le dit, et « Aligner… » la ramène.** Ledge montre d'abord qui rejoint, qui part et quel modèle change. Si l'équipe a changé entre-temps, il ne fait rien et te remontre les écarts.
- **Mets OpenRig à jour depuis Ledge.** Un point ambre signale une nouvelle version. Ledge l'essaie à part, arrête OpenRig, sauvegarde ses données, installe et redémarre. Les agents restent ouverts pendant ce temps. Rien ne démarre sans ton accord.
- **Si la nouvelle version ne démarre pas, tu choisis** : « Réessayer », ou revenir à l'ancienne version avec les données sauvegardées.
- **« Sauvegardes… »**, dans OpenRig › Infrastructure, garde une copie des données d'OpenRig quand tu le demandes et avant chaque mise à jour. Ledge n'en supprime jamais une de lui-même.

### Améliorations

- Réglages › OpenRig gagne deux choix : l'annonce des mises à jour d'OpenRig, et la recherche des specs dans tes dépôts.

### Corrections

- **Une mission dont le travail a été délégué plusieurs fois de suite ne paraît plus « bloquée »** : Ledge suit la chaîne jusqu'à l'agent qui travaille vraiment.

## 0.84.0 - 2026-12-22

### Nouveautés

- **OpenRig › Infrastructure dit si OpenRig va bien, et quoi faire sinon.** Une carte par sujet : Supervision, Daemon, Coordinateur, Passerelle, tmux, Machines, Santé et « Usage, 24 heures ». Celles qui ont un point à régler passent devant, et un point rouge ou ambre le signale dans le menu OpenRig.
- **Démarre, redémarre, arrête ou répare OpenRig depuis cet écran.** La confirmation dit ce qui s'interrompt. Une remarque de Santé mène à l'agent concerné.
- **Le journal d'OpenRig se lit dans Ledge**, avec les commandes `rig` lancées depuis Ledge. « Copier le rapport » montre, puis copie, un résumé pour demander de l'aide, sans jeton, sans contenu de message et sans chemin personnel.
- **« Réglages OpenRig »**, en bas du menu OpenRig, mène à Réglages › OpenRig, qui réunit ses préférences.
- **Quand le mode auto refuse une action à un agent d'OpenRig, sa carte passe dans « À toi »**, en « Autorisation », avec l'action refusée et la raison. Tu réponds depuis la carte ou tu ouvres la session de l'agent.
- **Aperçu : Ledge sur un PC Windows sans WSL.** Un second installateur, `Ledge.Desktop_0.84.0_x64-no-wsl-setup.exe`, apporte tout ce qu'il faut pour lancer Claude Code et Codex. Il n'a pas encore été essayé sur un vrai PC sans WSL. Si tu utilises WSL, garde l'installateur habituel : rien ne change pour toi.

### Améliorations

- La section Machines du menu OpenRig fait maintenant partie d'Infrastructure.
- Les vidéos de « Quoi de neuf » suivent l'action de plus près, dans une image plus lisible.

## 0.83.1 - 2026-12-22

### À lire avant de mettre à jour depuis la 0.82.2 ou avant

- **Si tu as démarré OpenRig depuis Ledge, cette mise à jour arrête son daemon une dernière fois.** Il tournait dans le service de Ledge, et c'est la version déjà installée qui fait la mise à jour. Tes agents restent ouverts dans leurs terminaux, mais les équipes ne reçoivent plus ni messages ni tâches tant qu'OpenRig est arrêté.
- **Pour le relancer, démarre OpenRig depuis Ledge** (le bouton de démarrage d'OpenRig), ou lance `systemctl --user start openrig-daemon.service`. Il tourne alors dans son propre service, et les mises à jour suivantes ne l'arrêtent plus. Pour choisir le moment de la coupure, arrête OpenRig avant la mise à jour et redémarre-le depuis Ledge juste après.

### Corrections

- **Démarrer OpenRig depuis Ledge ne bute plus sur un daemon déjà lancé.** C'est le cas juste après la mise à jour qui l'installe dans son propre service : Ledge le laisse tourner au lieu d'échouer.
- **Une seule restauration des équipes au démarrage**, au lieu de deux lancées en même temps.
- **Le daemon OpenRig garde ton proxy.** Seules les adresses locales passent sans lui.

## 0.83.0 - 2026-12-22

### Nouveautés

- **« Nouvelle demande » sans connaître OpenRig.** Décris ce que tu veux en citant le projet : plus de projet ni de branche à choisir. « Mission » propose par défaut « Ledge choisit : une mission existante ou une nouvelle ». « Confier à » envoie la demande à Ledge, à l'équipe de la mission ou à un agent démarré que tu choisis dans une liste. « Résultat attendu » remplace « Fini quand ».
- **Un seul menu OpenRig, dans la barre latérale.** L'état du daemon, ses boutons, les sections avec leurs compteurs et « Lancer un rig… » sont dans la barre latérale ; un clic ouvre la fenêtre OpenRig à la bonne section, qui garde toute sa largeur. La section Machines montre les demandes en attente de chaque machine.
- **OpenRig › Missions garde le tableau court : les tâches livrées partent aux archives.** Cette nouveauté est arrivée dans la 0.82.2 sans y être annoncée ; la voici.
- **« Masquer les livrées » retire toute la colonne Livré**, et les autres colonnes prennent sa place. Une mission dont toutes les tâches sont livrées ou annulées disparaît du tableau au lieu de laisser une bande vide. Ce choix est gardé pour chaque machine.
- **Après un jour par défaut, une tâche livrée quitte la colonne Livré.** Le bouton « Archives », dans la barre du tableau, les range par jour (« Hier », « Dimanche 20 décembre »…), 50 à la fois avec « Plus anciennes ». Une ligne ouvre le tiroir de la carte, avec « Commenter » et « Relancer ».
- **Le délai se règle en tête des archives** : 12 heures, 1 jour, 3 jours ou 1 semaine. Rien n'est effacé dans OpenRig, et une tâche archivée ne compte plus nulle part.

### Améliorations

- Le travail en arrière-plan des agents reste visible : un compteur sur la carte du rig dans OpenRig › Rigs, et un cercle bleu sur l'agent dans l'onglet du rig.
- L'agent qui reçoit une demande sait si la mission reste à choisir, et ne voit plus de lignes « Projet » ou « Branche » vides.

## 0.82.3 - 2026-12-22

### Corrections

- **Ledge Desktop ne plante plus en boucle quand la dictée est activée.** Le moteur de dictée de la 0.82 était compilé pour des processeurs avec AVX-512 : sur les autres, Ledge se fermait quelques secondes après chaque démarrage. Il fonctionne maintenant sur tout processeur avec AVX2. Si Ledge se ferme avant de se mettre à jour, installe cette version à la main.
- **Sur un processeur trop ancien pour la dictée, Ledge ne lance plus le moteur.** La dictée est indisponible, le reste marche, et `%LOCALAPPDATA%\Ledge\voice.log` dit ce qui manque au processeur.
- **Le daemon d'OpenRig ne s'arrête plus avec Ledge.** Il a son propre service : une mise à jour ou un redémarrage de Ledge ne coupe plus tes équipes, et elles reviennent après un redémarrage de WSL.

## 0.82.2 - 2026-12-22

### Corrections

- **La dictée ouvre ton micro au lieu de dire « Aucun micro trouvé ».** Un micro présent mais qui refusait le format attendu (un casque, par exemple) n'était pas ouvert : Ledge essaie maintenant tous les formats qu'il propose. Si le micro choisi a disparu, Ledge prend celui par défaut.
- **Réglages › Dictée suit le micro que tu choisis.** Changer de micro relance le test et la jauge ; un message d'erreur ne reste plus affiché pour un micro qui marche. « Aucun micro trouvé » ne s'affiche plus que s'il n'y en a vraiment aucun.
- **Quand un micro ne s'ouvre pas, la raison est notée** dans `%LOCALAPPDATA%\Ledge\voice.log`, avec la liste de tes micros.

## 0.82.1 - 2026-12-22

### Corrections

- **Les projets d'une autre machine marchent par SSH.** Depuis le PC, tu vois les projets d'une machine reliée en SSH, tu les modifies (la modification est écrite sur cette machine) et tu les rapproches des projets du PC (« Réunir », « Garder les deux », « Reprendre », « Masquer »). Il faut cette version sur les deux machines. Tant que l'une est plus ancienne, Ledge dit laquelle.
- **Deux éditeurs ouverts en même temps ne s'écrasent plus.** Si une machine a changé ses projets entre-temps, ton enregistrement est refait sur la liste à jour, sans effacer l'autre modification.
- **L'éditeur d'un projet d'une autre machine reste ouvert quand cette machine se déconnecte.** Ta modification est gardée, Ledge dit que la machine est hors ligne et que rien n'a changé, et l'enregistrement remarche quand elle revient. Quand une erreur s'affiche en bas de la fenêtre d'un projet, l'aperçu passe sur sa propre ligne au lieu d'être écrasé.
- **Ajouter une machine en SSH ne bute plus sur le message d'accueil de son shell** (par exemple « Now using Node… »).
- **OpenRig › Missions suit le travail délégué.** Une demande confiée d'un siège à l'autre reste une seule carte, dans la colonne de ce qui se passe vraiment, avec le siège qui a le travail. Un siège qui travaille en arrière-plan compte comme « En cours ». « Annuler » arrête toute la demande, et une même tâche ne te prévient plus deux fois qu'elle est « Lâchée ».

## 0.82.0 - 2026-12-22

### Nouveautés

- **Dicte tes messages aux agents, sur ton PC.** Active la dictée dans Réglages › Dictée, puis maintiens Ctrl+Espace dans le champ de réponse ou de lancement, ou clique sur le micro. Le texte s'écrit pendant que tu parles. Whisper tourne sur ta carte graphique, ou sur le processeur sans elle ; aucun son n'est enregistré ni envoyé.
- **Le modèle se télécharge une seule fois** : « Précis » (1,6 Go) ou « Léger » (490 Mo), avec pause, reprise et vérification du fichier. Tu choisis aussi le micro, la langue, le raccourci et les mots que Whisper doit bien écrire.
- **OpenRig › Missions : un tableau de tout ce que font tes équipes.** Une carte par demande, rangée dans « À toi », « En attente », « En cours » ou « Livré ». Le tiroir d'une carte montre son fil, ses preuves et son historique ; tu y réponds, commentes ou relances.
- **« + Nouvelle demande » confie un travail au coordinateur**, qui choisit l'équipe. Il te demande avant d'en lancer une, sauf si tu décoches la case.
- **Ledge peut devenir la passerelle d'OpenRig.** « Connecter Ledge à OpenRig », dans Missions, fait arriver ses questions et ses autorisations dans « À toi », sur l'île et sur le téléphone. Rien ne change tant que tu ne cliques pas.

### Améliorations

- Les questions courantes des agents OpenRig préviennent maintenant l'île et le téléphone, plus seulement les urgentes.
- La dictée remplace la saisie vocale de Windows (Win+H), que le micro de Ledge ouvrait jusqu'ici.

## 0.81.1 - 2026-12-21

La 0.81.0 n'a jamais été publiée (sa publication a échoué) : ses nouveautés arrivent avec cette version.

### Nouveautés

- **Chaque décision devient une carte dans le fil.** Elle dit ce qui a été autorisé ou refusé, s'il s'agit d'une commande ou d'une modification, d'où vient la réponse (ce PC ou ton téléphone) et jusqu'où elle vaut. Un refus garde ta note, et « Voir le résultat » te mène à l'action qui a tourné. Une demande à laquelle tu as répondu dans le terminal a sa carte grise.
- **Le mode de l'agent s'affiche au pied du champ de réponse** : Manuel, Modifications auto, Plan ou Auto. « Sans contrôle » et « Sans demande » s'affichent aussi, en lecture seule.
- **Change le mode d'une session Claude Code depuis Ledge.** Clique le mode et choisis : le terminal suit, et le fil garde une ligne datée. Le mode Auto demande d'abord ta confirmation. Si le changement s'arrête en route, Ledge dit où et pourquoi.
- **Les projets d'une autre machine apparaissent sur le PC.** Les projets créés dans le Ledge de ta VM s'affichent dans l'arbre, marqués de leur machine. D'un clic droit, tu les modifies, les reprends sur ce PC ou les masques.
- **Un même dépôt sur deux machines, un seul projet.** Ledge reconnaît les copies d'un dépôt à leur origine Git et range leurs sessions ensemble ; « Réunir » rassemble le projet de la VM et celui du PC quand ils suivent le même dépôt.
- **Les sous-agents actifs restent au-dessus du champ de saisie.** Un clic sur une ligne ouvre son fil dans le volet latéral, sans quitter la session.
- **OpenRig : Ledge peut remplacer le kernel.** Depuis OpenRig › Rigs, « Remplacer le kernel » met un seul coordinateur, Ledge, à la place de Max et de ses sièges. Tu le règles et tu lui écris depuis Ledge ; « Revenir au kernel » défait tout. Le TUI et le téléphone l'affichent sous le nom « Coordination ».

### Améliorations

- **Mise à jour de Ledge Desktop** : la nouvelle version est téléchargée et vérifiée en arrière-plan, et « Installer » n'apparaît qu'une fois qu'elle est prête. Rien ne s'installe sans ton clic.

### Corrections

- L'île prend le thème de Desktop, et Ctrl Alt T change les deux.

## 0.81.0 - 2026-12-21

Jamais publiée : sa publication a échoué. Ses nouveautés sont dans la 0.81.1.
