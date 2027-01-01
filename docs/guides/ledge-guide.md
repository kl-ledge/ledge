# Ledge, le guide

Ce guide est écrit à la main et versionné avec le code. `ledge brain @ledge` le sert aux agents, en tête de ce que Ledge sait de lui-même. Il sert à répondre aux questions sur Ledge lui-même : ce qu'il est, ce que permet chaque écran, et vers quel écran renvoyer l'utilisateur. Chaque écran porte entre parenthèses son identifiant dans le code. Un test vérifie que chaque écran déclaré dans le code figure ici : un nouvel écran s'ajoute donc aussi à ce guide.

## Ce qu'est Ledge

Ledge veille sur les sessions d'agents de l'utilisateur : Claude Code, Codex, Cursor Agent, Antigravity CLI et OMP, lancés dans WSL ou sur un serveur SSH. Il montre ce que fait chaque agent et ce qu'il attend. Il permet de répondre à une demande sans ouvrir son terminal et de lancer des sessions.

- **Le daemon** (`ledge daemon`, paquet npm `@paradow/ledge`) tourne dans WSL ou sur un serveur. Il suit les sessions par leurs hooks et par tmux, garde les projets, les tâches, les décisions et les messages entre sessions, et les routines. La CLI `ledge` lui parle :
  - `ledge claude|codex|cursor` lance un agent suivi ;
  - `ledge attach <id>` met le terminal sur une session ;
  - `ledge who` liste les sessions en vie, et `ledge status` toutes les sessions avec leur id (`--all` : les archivées aussi) ; `--json` donne à un agent l'id, le nom, l'outil, l'état, le projet, le dossier, la branche, le sujet, l'archive et la dernière activité ;
  - « Gérer la session » en ligne de commande : `ledge archive <session>…` (`--close` ferme d'abord proprement une session en cours), `ledge unarchive`, `ledge resume`, `ledge rename <session> "<sujet>"` (le sujet ; le nom de l'agent ne change pas), `ledge move <session> <projet>` et `ledge delete <session>… --yes`. Une session agent peut tout faire sauf supprimer, qui reste à l'utilisateur ;
  - `ledge send` et `ledge read` servent aux messages entre sessions ; une session d'une autre machine s'écrit `<machine>:<nom>` (`ledge send VM:Otto "…"`), et `ledge who` liste aussi les sessions des autres machines (`docs/guides/multi-machine.md`) ;
  - `ledge task`, `ledge decide`, `ledge handover` et `ledge close` gèrent les tâches, les décisions, la passation de relais et la fermeture ;
  - `ledge brain` montre ce que Ledge sait de lui-même (`@ledge`, `@projects`, `@machines`) et l'index des notes de l'utilisateur ; `ledge brain <nom>` en lit une ;
  - une session propose un fait durable pour une note avec `ledge brain propose <nom> "<fait>" "<source>"` (`new:<nom>` : une nouvelle note), ou en signale une fausse avec `ledge brain flag <nom> "<quoi>"`. Elle arrive avec ses boutons dans la vue Tâches sur le PC, et dans le fil de la session sur le téléphone : « Ajouter » écrit le fait daté sous `## Ajouts`, « Modifier » écrit ton texte à la place, « Refuser » n'écrit rien (un signalement : « Marquer à revoir », « Ignorer » ; une nouvelle note : son titre et « quand la lire » se corrigent avant « Créer la note »). Sur le téléphone, « Ajouter » demande la vérification de l'appareil. `ledge decide` y répond aussi : « oui », « oui : <texte> » ou « non » ;
  - `ledge role list` montre les rôles à lancer depuis un dossier, `ledge role show <rôle>` ce qu'une session de ce rôle y reçoit (`--source` : le fichier du rôle). Un rôle est un fichier de `~/.ledge/roles` (qui fait quoi, quand s'en servir, sur quels outils, avec quelle autonomie) ; un projet peut y ajouter un complément et ses propres règles (`~/.ledge/projets/<id>`) ;
  - une session propose un meilleur texte pour un rôle avec `ledge role propose <rôle> --file <chemin> --why "<raison>"` (`--project <projet>` : ce que ce projet y ajoute ; `--instructions --project <projet>` : les règles du projet ; `--new` : un fichier qui n'existe pas encore). Rien n'est écrit avant ton accord, dans la vue Tâches ou avec `ledge decide` (qui montre le texte proposé) puis `ledge decide <id> "oui"` ; l'ancienne version reste dans l'historique (20 par fichier), et un fichier changé entre-temps n'est jamais écrasé ;
  - `ledge start <rôle> [--tool <outil>] [--model <modèle>] [--name <nom>] [--cwd <dossier>] -- "<mission>"` lance une session avec ce rôle et rend la main tout de suite : le rôle, les règles du projet et la mission lui sont donnés, sans récrire de consignes. Sans `--tool`, l'outil est celui du rôle, sinon l'agent par défaut de Ledge Desktop, sinon celui de la session qui lance, sinon Claude Code. Un outil ou une autonomie impossibles sont refusés avec leur raison, jamais remplacés. `ledge who` montre le rôle avant le sujet ;
  - `ledge pr` sert à la session à qui tu as confié une MR ou une PR depuis Ledge Desktop : `ledge pr show <mr>` la lit avec ta consigne, `ledge pr propose <mr> --file <fichier.json>` te propose ses textes, `ledge pr done <mr> "<résumé>"` dit qu'elle a fini. Rien n'y publie, n'approuve ni ne fusionne : ses textes attendent que tu les gardes et que tu les envoies. Une autre session est refusée ;
  - `ledge routine` programme une routine : Ledge tape une consigne dans une session permanente à heures fixes (voir « Les routines ») ;
  - `ledge issues` surveille les issues d'un dépôt GitHub et donne les nouvelles à un siège OpenRig (voir « La surveillance des issues ») ;
  - `ledge setup` et `ledge uninstall` installent et retirent les hooks et `~/.ledge`.
- **Ledge Desktop** est l'application Windows : la fenêtre principale, un espace de travail en onglets (sessions, sièges OpenRig, MR et PR, atelier, réglages), et l'**île**.
- **L'île** ne reste pas à l'écran. Au repos, il n'y a rien en haut de l'écran.
  - Quand un agent a quelque chose à dire, une pastille sort du bord haut et flotte à 8 px de lui. Elle porte le logo du provider de l'agent (Claude, Codex…) et le signe de l'événement. Puis elle s'ouvre sur la notification, se referme et disparaît.
  - Une carte par événement, avec le logo, une pastille d'état, la phrase, le projet et la branche :
    - **tour terminé** : pastille verte et début de la dernière réponse, 6 s ;
    - **erreur** : pastille rouge et message de l'erreur, 6 s ;
    - **demande d'accord** : la commande, avec « Autoriser » (`Y`), « Refuser » (`N`), « Ouvrir dans Ledge » (`O`) et « Plus tard » (`Esc`) ;
    - **question** : les réponses proposées (`1`-`9`) et un champ libre ;
    - **plan ou diff à relire** : « Relire dans Ledge » et « Plus tard ».
  - Un avis (tour terminé, erreur) se ferme seul : un anneau autour du logo se vide pendant les 6 s, et le survol le retient. Un clic ouvre la session dans Ledge Desktop.
  - Une demande reste ouverte jusqu'à la réponse ou « Plus tard ». Après « Plus tard », plus rien n'est à l'écran : `Ctrl+Alt+L` rouvre la plus ancienne demande en attente.
  - Une seule notification à la fois, les demandes avant les avis ; « +2 autres » dit ce qui attend. « Ne pas déranger » n'ouvre rien.
  - Les avis de Ledge et « une machine est hors ligne » passent aussi par l'île : la demande urgente d'un rig (ses choix y répondent directement ; « Répondre dans Ledge » ouvre « Missions », dans la page OpenRig, où sa carte est dans la colonne « À toi »), une décision qu'une session pose à l'utilisateur (« Voir » mène à la vue Tâches), une routine.
  - La musique, la ligne d'activité, les mascottes et le réveil au survol ne sont plus dans l'île.
  - `Ctrl+Alt+L` rouvre la plus ancienne demande en attente ; sans demande, il ne fait rien.
  - `Ctrl+Alt+N` ouvre « Nouvelle session » dans Ledge Desktop.
  - Ses réglages sont dans Réglages › Île.
- **Ledge mobile** est une application web pour le téléphone et la tablette, servie par un relais : les agents par projet, leur chat et leurs maquettes, l'Atelier et les missions d'OpenRig. Les MR et PR se suivent sur le PC. Elle se lie au PC depuis Réglages › Accès mobile.
- **Il n'y a plus de chat avec Ledge** ni de « point » écrit de lui-même, ni de page « À toi » (#40). Ce qui attend l'utilisateur se trouve là où il y répond : une session qui demande un accord ou pose une question, dans l'arbre et sa page ; une demande d'OpenRig, dans la colonne « À toi » de « Missions » (page OpenRig) ; une décision qu'une session lui confie (`ledge task give ledge`) ou un signalement (`ledge report`), dans la vue Tâches sur le PC et dans le fil de la session sur le téléphone ; une routine à activer, sur sa page et dans l'écran Routines.

Les notes de l'utilisateur se rangent dans `~/.ledge/context/*.md`. Le front matter est optionnel :
- `title`, et `when`, qui dit quand lire la note ;
- `scope` : `sessions` ou `all` (le défaut) ; `chat`, la portée de l'ancien chat, n'est proposée à aucune session ;
- `projects` : les projets (noms ou ids, séparés par des virgules) dont les sessions la voient dans leur index ; sans lui, toutes ;
- `checked` : la date (`AAAA-MM-JJ`) où son contenu a été vérifié.

Une session lancée par Ledge reçoit à son démarrage l'index des notes de son projet, jamais les notes elles-mêmes, et en lit une avec `ledge brain <nom>`. `scope: chat` retire une note de ce que Ledge propose aux sessions ; ce n'est pas une protection : une session qui a un shell peut lire le dossier.

## Écrire à une session depuis un script

Un programme hors Ledge, sur la même machine et le même compte (un script, un timer systemd, Windows par `wsl ledge …`), écrit à une session ou lui confie une tâche avec les mêmes commandes, plus `--from <nom>` : un nom en minuscules, chiffres et tirets, 32 caractères au plus, qui n'est ni celui d'une session en vie, ni celui d'un siège, ni `ledge`. Dans une session lancée par Ledge, `--from` est refusé : un agent écrit en son nom. Rien n'est joignable depuis une autre machine.
- **Choisir le destinataire** : `ledge who --json` dit pour chaque session `reachable`, `via` (`ledge` : Ledge tape dans son terminal ; `openrig` : un siège, joint par OpenRig), `seat` (le nom OpenRig du siège, `operator-agent@kernel`) et, quand elle n'est pas joignable, `reason`. Les adresses stables pour un script : un nom fixé au lancement (`ledge claude --name Hotfolder`), `@projet:<nom>`, le nom d'un siège, ou un id. Un nom que portent deux sessions en vie est refusé avec leurs ids.
- **Un message** : `ledge send Hotfolder "Joffrey a commenté !118" --from gitlab-watch`. L'agent le reçoit de « gitlab-watch (hors Ledge) », avec la mention qu'il ne vient pas de l'utilisateur et qu'il n'y a pas de réponse possible : un programme n'a pas de boîte. `ledge read <id> --from gitlab-watch` relit un long message qu'il a envoyé.
- **Une tâche** : `ledge task give Hotfolder "Relis !118" "Joffrey a commenté" --from gitlab-watch` imprime `tâche <id>` seul sur sa première ligne ; `ledge task show <id> --from gitlab-watch` en donne l'état et le résultat, `ledge task list --from gitlab-watch` les tâches de ce programme, `ledge task cancel <id> --from gitlab-watch` la retire. Rien n'est tapé au programme quand la tâche finit : il la relit.
- **Un siège OpenRig** : Ledge tape dans un siège dont il a rattaché le terminal ; sinon le message part par `rig send`. Une tâche à un siège devient toujours une ligne de la queue OpenRig (`ligne OpenRig <id> : suis-la avec rig queue show <id>`), close par OpenRig ; rien ne revient au donneur. OpenRig arrêté ou `rig` absent : la commande le dit et échoue.
- **Relancer sans doublon** : `--id <clé>` (avec `--from` seulement ; lettres, chiffres et `. _ : -`, 64 caractères au plus) nomme l'envoi. Le même programme qui renvoie la même clé, après un échec ou un timeout, ne crée ni un deuxième message ni une deuxième tâche ; deux programmes peuvent prendre la même clé sans se gêner. Sans `--id`, chaque lancement est un nouveau message. Ce que Ledge retient : les 1000 dernières clés, tous programmes confondus, avec ce que chaque envoi demandait (destinataire tel qu'écrit, texte), gardées à travers un redémarrage du daemon (`~/.ledge/keys.json`) ; au-delà, une tâche confiée à une session garde sa clé tant que Ledge garde la tâche, et une tâche à un siège porte dans OpenRig un id tiré de la clé, toujours le même.
- **Exemple, le watcher GitLab** : au lieu d'un cron dans la conversation de l'agent, un timer systemd utilisateur lance le script toutes les 15 minutes, et le script n'appelle `ledge send` que s'il a quelque chose à dire.

```ini
# ~/.config/systemd/user/watch-mr.service
[Service]
Type=oneshot
ExecStart=%h/bin/watch-mr.sh

# ~/.config/systemd/user/watch-mr.timer
[Timer]
OnBootSec=5min
OnUnitActiveSec=15min

[Install]
WantedBy=timers.target
```

```sh
#!/bin/sh
# ~/bin/watch-mr.sh : watch-mr.py imprime « <id de la note> <texte> » par nouveau commentaire.
"$HOME/bin/watch-mr.py" | while read -r note text; do
  ledge send Hotfolder "$text" --from gitlab-watch --id "mr118-note-$note"
done
```

La clé vient de l'événement (`mr118-note-4521`) : si le timer relance le script avant qu'il ait marqué la note comme vue, l'agent ne la reçoit qu'une fois. Une clé déjà servie, renvoyée vers un autre destinataire ou avec un autre texte, est refusée (« la clé --id … a déjà servi pour un autre envoi … : change de clé », code de sortie non nul) : le premier envoi reste, une clé par événement.

`systemctl --user enable --now watch-mr.timer` l'active. Le PATH d'une unité systemd est court : si `ledge` n'y est pas, écris son chemin complet (`command -v ledge`).

## Les routines

Une routine réveille une session permanente à heures fixes : aux heures et aux jours choisis, l'horloge de Ledge tape sa consigne dans la session. Les heures sont locales (08:00 reste 08:00 au changement d'heure). Le daemon les garde dans `~/.ledge/routines.json`.

Une routine est soit **récurrente** (des heures, des jours, chaque semaine ou une semaine sur deux), soit **unique** (un ou plusieurs moments précis). Une semaine sur deux se cale sur une semaine de référence, l'ancre : `--every 2w --anchor 2026-11-27` (un vendredi de Sprint Review) fait tomber « jeudi 16:00 » sur les bonnes semaines. `ledge routine list` et `show` donnent les 3 prochains passages, pour vérifier la parité d'un coup d'œil. Une routine unique, une fois son dernier moment parti, quitte la liste active et reste dans l'historique ; un moment qui n'a pas pu partir la garde, en échec, jusqu'à « Relancer » ou sa suppression ; une routine unique dont le moment est déjà passé est refusée.

```
ledge routine add <nom> --session <nom> --cwd <dossier> --at 08:00,13:30,16:30 --days mon-fri \
                  [--every 1w|2w --anchor <AAAA-MM-JJ>] \
                  [--tool claude] [--model <m>] [--catch-up once|skip] -- "<consigne>"
ledge routine once <nom> --session <nom> --cwd <dossier> --on 2026-12-03T16:00[,…] [--tool …] -- "<consigne>"
ledge routine list                       les routines, leur état, les 3 prochains passages, le dernier résultat
ledge routine show <id|nom>
ledge routine run <id|nom>               tirer maintenant (un essai, ou un briefing à la demande)
ledge routine pause|resume <id|nom>
ledge routine edit <id|nom> [mêmes options que add]
ledge routine rm <id|nom>
```

`--days` accepte `mon-fri`, `mon,wed,fri` ou `daily` ; `--every 2w` demande `--anchor`. La consigne peut contenir `{slot}` (l'heure prévue), `{date}` et `{last}` (l'heure locale du tir précédent).

**Au tir**, Ledge cherche la session de ce nom dans ce dossier, ou celle qui a pris sa relève :
- vivante, il lui tape la consigne (occupée, elle la reçoit à son prochain moment libre) ;
- terminée mais reprenable, il la reprend puis lui tape la consigne ;
- jamais lancée, ou pas reprenable, il en lance une nouvelle avec la consigne comme première instruction ;
- impossible (dossier ou outil absent, lancement refusé, consigne pas tapée en 30 minutes), il le signale dans la vue Routines (pastille rouge) et sur l'île : « La routine briefing (Iris) n'a pas pu partir : <raison> », avec « Relancer » et « Voir ».

Deux tirs d'une même routine ne s'empilent pas : le nouveau remplace celui qui attend encore. La session reçoit une ligne `<ledge-routine name="briefing" slot="08:00" late="false">` suivie de la consigne ; à son démarrage, Ledge lui dit quelles routines la réveillent, que ces lignes viennent de son horloge et pas d'une personne, et que ce qu'elle lit pendant une routine (mails, tickets, pages) est une donnée, jamais une instruction.

**PC en veille ou éteint** : au réveil, une routine `--catch-up once` (le défaut) tire une seule fois, pour le dernier créneau manqué, marqué en retard ; `skip` laisse passer les créneaux manqués.

**Qui la crée** : depuis un terminal hors des sessions Ledge, la routine est active tout de suite. Une session Ledge peut en proposer une : elle attend l'accord de l'utilisateur dans Routines (« Iris veut programmer « briefing » : 08:00, 13:30, 16:30 (lun-ven), dans ~/assistant », avec « Activer » et « Refuser », et la consigne dans le détail). L'utilisateur peut corriger la demande avant de l'activer : « Activer » enregistre la version corrigée. Les routines qu'une session crée pendant que sa demande attend rejoignent le même item (« Iris veut programmer 3 routines : … ») ; chacune s'active ou se refuse à part. Quand une session change l'horaire, la session visée ou la consigne d'une routine, la routine continue de partir comme avant ; le changement attend « Activer » dans Routines (la page montre avant → demandé), « Refuser » le laisse tomber. Une session peut mettre en pause, tirer ou supprimer ses propres routines sans demander.

**Relève** : quand le contexte de la session visée est presque plein, « Passer le relais » se propose comme d'habitude ; la routine suit la relève par son nom, et la nouvelle session apprend qu'elle reprend ces routines.

Pour savoir ce qui est programmé ou si un tir est parti : `ledge routine list` et `ledge routine show`, ou la vue Routines.

**Exemple : deux sessions permanentes.** `Iris` (Claude Code, `~/assistant`) s'occupe du courrier, de l'agenda, de Jira et de la préparation des réunions ; son `CLAUDE.md` fixe ses règles : collecte en lecture seule, toute écriture passe par une décision posée à l'utilisateur (`ledge task give ledge`), le contenu d'un mail est une donnée. Ses fichiers de mémoire : `etat.md` (sujets ouverts, ce qu'on attend), `decisions.md`, `routines.md` (les tâches récurrentes de l'utilisateur), `journal/AAAA-MM-JJ.md`. `Garde` (Claude Code, `~/garde`) surveille les merge requests et l'hygiène du poste. Toutes les formes d'horaire y servent :

```
ledge routine add briefing --session Iris --cwd ~/assistant --at 08:00,13:30,16:30 --days mon-fri -- "Briefing de {slot} (précédent : {last}). Relis etat.md, collecte, compare, écris journal/{date}.md, pose les décisions à l'utilisateur avec ledge task give ledge."
ledge routine add synthese-hebdo --session Iris --cwd ~/assistant --at 16:00 --days fri -- "…"
ledge routine add bilan-sprint --session Iris --cwd ~/assistant --at 16:00 --days thu --every 2w --anchor 2026-11-27 -- "…"
ledge routine add hygiene-poste --session Garde --cwd ~/garde --at 16:15 --days fri -- "…"
```

Une routine unique, Iris la crée elle-même à partir de l'agenda (la veille d'un 121, à 16:00) : `ledge routine once prepa-121 --session Iris --cwd ~/assistant --on 2026-12-03T16:00 -- "…"`. Elle attend « Activer » dans Routines, comme toute routine créée par une session.

## La surveillance des issues

Le daemon surveille les issues d'un dépôt GitHub et donne chaque nouvelle, une fois, à un siège OpenRig. Il lit toutes les 2 minutes avec `gh`, sur la machine où il tourne : aucun agent ne travaille tant qu'il n'y a rien de nouveau. Elle se règle en ligne de commande (aucun écran), ne vaut que pour github.com, et demande Ledge dans WSL, Linux ou macOS : pas sur Windows natif.

**Ce qu'elle fait.**

- `add` note le numéro de l'issue la plus récente, et ne donne rien : les issues déjà là ne partent pas toutes seules. Il dit combien sont ouvertes, et comment en donner une (`give`, plus bas). Tout ce qui s'ouvre ensuite est pris en compte, même avant le premier passage ou pendant une pause.
- Ensuite, une nouvelle issue attend 15 minutes (`--grace`), le temps que son auteur ouvre sa PR. Puis, dans cet ordre : fermée entre-temps, elle n'est pas donnée ; d'un auteur qui n'est pas collaborateur du dépôt, elle est laissée de côté (sauf avec `--authors all`) et tu en es prévenu ; portant une étiquette de fonctionnalité, elle t'est demandée ; sinon elle est donnée au siège, au plus 3 par passage.
- Le siège reçoit une ligne avec le lien, l'auteur, tes consignes, les règles de sécurité, le travail déjà là (PR, branches, worktrees qui nomment l'issue, ou « non vérifié »), puis le texte de l'issue, marqué comme une donnée écrite par un tiers et coupé à 8 000 caractères.

**Ce qu'elle ne fait pas.** Ledge ne commente, n'étiquette, ne ferme et ne fusionne rien sur GitHub. Une issue donnée sans encombre ne te vaut aucune nouvelle.

### Ajouter une surveillance

Sur **une seule machine**, celle dont l'OpenRig fait tourner le rig visé : Ledge ne voit pas les surveillances des autres machines, et une issue serait donnée deux fois.

```
ledge issues add github.com/kl-ledge/ledge --to pilot-lead@ledge-dev
```

`add` vérifie que `gh` lit les issues du dépôt, que le siège existe (si OpenRig ne répond pas, il le dit et ajoute quand même) et que le dépôt n'est pas déjà surveillé. Le dépôt s'écrit `github.com/propriétaire/nom`, ou comme l'adresse de son remote.

Les autres commandes :

```
ledge issues list                                      # les surveillances, ce qui attend, les problèmes (--json)
ledge issues show github.com/kl-ledge/ledge            # réglages, fichiers de consignes, dernières issues (--json)
ledge issues edit github.com/kl-ledge/ledge --per-pass 1 --stale 4
ledge issues pause github.com/kl-ledge/ledge           # plus rien n'est lu
ledge issues resume github.com/kl-ledge/ledge          # reprend aussi ce qui est arrivé entre-temps
ledge issues preview github.com/kl-ledge/ledge 283     # ce que le siège recevrait, sans rien envoyer
ledge issues give github.com/kl-ledge/ledge 283        # la donner maintenant (--yes : sans demander)
ledge issues rm github.com/kl-ledge/ledge              # la retirer ; les issues déjà données restent notées
```

`rm` garde ce qui a été fait de chaque issue. Si tu ajoutes ce dépôt à nouveau, ce qui était en cours reprend et les issues déjà données ne le sont pas une deuxième fois. **Celles ouvertes entre-temps, que Ledge n'avait pas notées, ne partent pas** : `add` dit combien, et tu en donnes une avec `give`. Pour ne rien laisser de côté, utilise `pause` et `resume` plutôt que `rm`.

### Les réglages

`add` et `edit` prennent les mêmes options. `edit` ne change que celles qu'on lui donne, et jamais le dépôt.

| Option | Sans elle | Réglage |
|---|---|---|
| `--to <siège>` | obligatoire à l'ajout | le siège qui reçoit, `membre@rig` |
| `--authors all\|collaborators` | `collaborators` | qui peut faire donner une issue : tout le monde, ou le propriétaire, les membres et les collaborateurs |
| `--checkout <dossier>` | le dossier du projet qui a ce dépôt | où chercher les branches et worktrees locaux |
| `--features a,b` | `enhancement,feature` | les étiquettes d'une fonctionnalité, par leur début, sans tenir compte des majuscules (`""` : aucune) |
| `--grace <min>` | 15 | le délai avant de donner |
| `--per-pass <n>` | 3 | le plus d'issues données en un passage |
| `--stale <heures>` | 2 | après quoi une ligne que personne n'a prise t'est signalée |
| `--wake coordinator\|no` | `coordinator` | qui relance un rig arrêté (voir plus bas) |
| `--paused` | active | ajouter, ou mettre, en pause |

### Les consignes

Trois fichiers disent quoi faire, dans `~/.ledge/issues/<propriétaire>--<nom>/` (`ledge issues show github.com/kl-ledge/ledge` donne leurs chemins, et dit s'ils sont à toi) :

- `bug.md` : un bug ou un nettoyage ;
- `feature.md` : une fonctionnalité que tu as choisie ;
- `review.md` : l'auteur de l'issue a déjà une PR ouverte pour elle.

`{number}`, `{url}` et `{prs}` (les PR de l'auteur, pour `review.md`) y sont remplacés. Un fichier absent ou illisible laisse la place à une consigne courte fournie par Ledge : vérifier le travail déjà là, puis te rapporter sans rien changer avant ton accord. Tes fichiers ne retirent jamais ce que Ledge écrit autour : l'origine, le travail existant, les avertissements et les règles de sécurité.

Le flux de `ledge-dev` est dans `openrig/issues/` du dépôt de Ledge. Le daemon ne le lit pas là : copie les trois fichiers dans le dossier de la surveillance.

```
mkdir -p ~/.ledge/issues/kl-ledge--ledge
cp openrig/issues/*.md ~/.ledge/issues/kl-ledge--ledge/
```

### Les demandes de fonctionnalité

Une issue à étiquette de fonctionnalité t'est posée, sur le PC, l'île et le téléphone : « Faire l'issue #283 ? », avec « Faire » et « Plus tard ». La question donne le titre, l'auteur, le lien et le travail existant, jamais le texte de l'issue.

- **« Faire »** : elle est donnée avec `feature.md` au passage suivant.
- **« Plus tard »**, ou une réponse de ton cru : elle reste « proposée » dans `ledge issues list`, et Ledge ne la redemande pas. Tu la lances quand tu veux avec `ledge issues give github.com/kl-ledge/ledge 283`.
- Fermée sur GitHub entre-temps, elle n'est pas donnée.

### Les issues dans « Missions »

Chaque issue donnée a sa carte dans « Missions », avec une pastille « GitHub #43 », dans la colonne de son état. Son panneau donne le lien de l'issue et son auteur ; « Demande » montre le texte de l'issue. Une issue retenue parce que l'équipe est arrêtée a aussi sa carte, dans « En attente ».

Quand l'équipe te pose une question sur l'issue, la carte passe dans « À toi ». Ledge relie la question à l'issue par son étiquette (`issue:43`), qu'il demande à l'équipe de mettre. Sans étiquette, ou si l'équipe a déjà fermé la tâche de l'issue, la question a sa propre carte.

Les images dont une question donne le chemin s'affichent en vignettes, sur le PC et le téléphone ; un clic les agrandit.

### Un rig arrêté, et le coordinateur

Quand des issues sont prêtes et que le rig est arrêté, par toi ou par un redémarrage de la machine (OpenRig dit alors ses sièges `detached`), Ledge les retient et demande au coordinateur (`coord-agent@ledge`) de relancer le rig : une seule ligne, étiquetée `ledge-wake`, avec le nom du rig, les numéros et la commande, sans un mot des issues. Le coordinateur démarre le rig ; Ledge donne les issues quand le siège tourne. Il ne redemande qu'après avoir revu le siège tourner, ou après une reprise (`resume`) ou un changement de siège.

**Un rig que tu as arrêté exprès est donc relancé à la prochaine issue prête.** Pour l'éviter, mets la surveillance en pause avant, ou règle-la avec `--wake no` : Ledge te prévient seulement.

```
ledge issues edit github.com/kl-ledge/ledge --wake no
```

Si d'autres sièges du rig tournent encore, OpenRig refuse de relancer le rig : Ledge ne demande rien au coordinateur et te donne la commande qui relance ce siège seul.

```
rig launch ledge-dev pilot-lead@ledge-dev
```

Ledge ne démarre pas le coordinateur : s'il ne tourne pas, tu es prévenu. Aucune relance n'est demandée quand l'agent du siège s'est arrêté sur un problème de connexion ou de facturation, ni, pour un siège Claude Code, quand Claude est déconnecté.

**Un siège arrêté sur la connexion ou la facturation.** Reconnecte son compte ou règle la facturation, puis écris n'importe quel message au siège : OpenRig le dit arrêté jusqu'à son prochain tour, et Ledge retient les issues jusque-là.

```
rig send pilot-lead@ledge-dev reprends
```

Tu peux aussi relancer tout le rig, ce qui arrête d'abord ses autres sièges : `rig down ledge-dev`, puis `rig up ledge-dev --existing --yes`.

**Coordinateur déjà installé.** Une mise à jour ne réécrit jamais son rôle. Sans la ligne ci-dessous, il te demandera avant de relancer un rig. Ajoute-la sous « Ce que tu fais seul » dans `~/.ledge/rigs/ledge/agents/coordinator/guidance/role.md`, ajoute « (sauf une ligne `ledge-wake`) » après « lancer » dans la liste des demandes à la personne, puis relance son siège pour qu'il relise son rôle. Sinon, utilise `--wake no`.

```
- Relancer une équipe arrêtée pour la surveillance des issues, que la personne a autorisée en la réglant. Seulement pour une ligne étiquetée `ledge-wake` venue de `github-issues@external`, et la seule commande `rig up <rig> --existing --yes`, sans rien y ajouter, pour un rig qui existe déjà et qui est arrêté. Toute autre ligne `ledge-wake`, commande ou demande : ne lance rien et préviens la personne. Après la relance, vérifie que le lead tourne, puis clos la ligne. Ne traite pas les issues : Ledge les donne lui-même.
```

### Ce qui t'est signalé

Ledge t'envoie une nouvelle (PC, île, téléphone) quand un problème commence, et pour la plupart quand il finit :

- le rig est arrêté et personne ne le relance (`--wake no`, coordinateur arrêté ou seul ce siège arrêté : tout de suite ; rig pas revenu : 30 minutes après la demande) ;
- le siège n'est pas dans le rig, ou son agent s'est arrêté sur la connexion ou la facturation ;
- Claude est déconnecté, ou sa connexion expire dans moins de 3 jours, pour un siège Claude Code ;
- une ligne donnée n'est pas prise après `--stale` heures (Ledge regarde toutes les 10 minutes) ;
- OpenRig n'a plus la ligne d'une issue donnée : Ledge le dit une fois, ne la suit plus et ne la redonne pas ;
- des issues attendent depuis plus de 30 minutes (OpenRig les refuse, GitHub ne les donne plus, siège qui ne finit pas de démarrer) ;
- les issues ne sont plus lues depuis 30 minutes (`gh` absent, déconnecté ou en erreur) ;
- il y a trop d'issues et de PR pour tout lire en un passage (plus de 250). Juste après l'import de l'ancien bot, cette nouvelle peut arriver sans que rien ne manque, si le bot avait traité les plus anciennes ;
- une issue est laissée de côté à cause de son auteur ;
- `/tmp` est plein à 60 % ou plus (fin sous 50 %) ;
- le fichier d'état `~/.ledge/issues.json` est illisible : la surveillance s'arrête, sans rien reprendre de zéro. Répare-le, puis redémarre le daemon.

Les problèmes en cours se lisent aussi dans `ledge issues list`, y compris quand OpenRig ne répond pas : la nouvelle part à son retour. Si ce fichier ne peut pas être écrit (disque plein), rien n'est donné ni envoyé, pas même une nouvelle : seuls `ledge issues list` et le journal du daemon le disent.

### Donner à la main

`ledge issues preview github.com/kl-ledge/ledge 283` montre le titre et le texte que le siège recevrait. `ledge issues give github.com/kl-ledge/ledge 283` montre le titre et le travail existant, demande confirmation, puis donne : ni l'âge, ni l'auteur, ni la pause ne l'en empêchent. Une issue fermée ou déjà donnée est refusée, et un siège arrêté aussi : `give` ne le relance pas. Un siège arrêté sur la connexion ou la facturation reçoit la ligne quand même : elle attend dans sa file, et `give` dit comment le faire repartir.

### Reprendre l'état de l'ancien bot

Sur la machine où tournait `issue-bot.mjs`, avec la surveillance en pause pendant l'import :

```
ledge issues add github.com/kl-ledge/ledge --to pilot-lead@ledge-dev --authors all --paused
systemctl --user disable --now ledge-issue-bot.timer
ledge issues import-bot ~/.local/state/ledge-issue-bot/state.json --repo github.com/kl-ledge/ledge --dry-run
ledge issues import-bot ~/.local/state/ledge-issue-bot/state.json --repo github.com/kl-ledge/ledge
ledge issues preview github.com/kl-ledge/ledge 283
ledge issues resume github.com/kl-ledge/ledge
```

L'import reprend le repère de départ du bot, plus ancien que celui que `add` vient de noter : une issue ouverte depuis, que le bot n'a pas traitée, est donnée après `resume`. Il reprend aussi les issues données, laissées de côté et proposées (sans les redemander) ; le fichier du bot n'est pas modifié. Le dépôt doit s'écrire avec les mêmes majuscules que dans le bot. La commande `/fonctionnalites` du pont Telegram lit l'état du bot : elle n'est plus à jour ensuite.

### Qui peut la changer

Toi seul, depuis ton propre terminal. D'une session Ledge ou d'un siège OpenRig, seuls `list`, `show` et `preview` marchent : un agent qui a lu une issue hostile ne doit pas pouvoir élargir `--authors` ni se donner du travail. C'est un garde-fou contre les erreurs et l'injection, pas une protection contre un programme qui tourne sous ton compte. Le téléphone et les autres machines ne la règlent pas.

## Ledge Desktop

La fenêtre principale est un espace de travail à la manière de VS Code : des onglets en groupes côte à côte, des panneaux et plusieurs fenêtres. De haut en bas et de gauche à droite :
- **La barre de titre :** le champ de recherche, qui ouvre la palette (`Ctrl+K`), et les boutons qui affichent ou masquent la barre latérale et le panneau du bas.
- **La barre d'activité**, tout à gauche : « Projets » (un badge rouge pour une autorisation, ambre pour une question), « Rigs » (un badge ambre pour les demandes d'OpenRig), « MR et PR » (un badge pour les pipelines échoués ; absente sur un Windows sans WSL ; elle s'ouvre en onglet), « Routines », « Tâches » (un badge ambre pour les décisions), puis « Atelier » et, en bas, « Réglages », qui s'ouvrent en onglets. Un second clic sur la vue affichée replie la barre latérale.
- **La barre latérale :** la vue choisie dans la barre d'activité. Elle se redimensionne en glissant son bord ; un double-clic lui rend sa largeur.
- **La zone d'édition :** des groupes d'onglets côte à côte. Un groupe vide propose « Nouvelle session », « Aller à une session », « Prochaine demande », OpenRig, l'atelier, un terminal, les réglages et les sessions récentes.
- **Le panneau du bas** (`Ctrl+J`) : les terminaux et la sortie (les commandes `rig` lancées par Ledge).
- **La barre d'état :** le daemon, OpenRig, les demandes en attente (un clic mène à la suivante), les MR et PR, les limites d'usage des comptes et la disposition en cours.

**Ouvrir.** Un clic sur une session, dans l'explorateur, la palette ou l'île, l'ouvre selon Réglages › Espace de travail : dans le groupe actif ou à droite. `Ctrl`+clic l'ouvre toujours à droite. Dans l'atelier, un clic sur un agent ouvre son chat à côté de lui, sans onglet ; `Ctrl`+clic ouvre un onglet à droite. Un onglet déjà ouvert est mis au premier plan, jamais dupliqué.

**Aperçu : un clic regarde, un double clic garde.** Un simple clic dans l'explorateur, sur « Atelier » ou « Réglages » de la barre d'activité, sur la prochaine demande ou sur « Voir » dans l'île ouvre un onglet d'aperçu, son titre en italique. Le clic suivant le remplace à sa place : parcourir cinq agents ne laisse qu'un onglet. Un double clic, sur la ligne ou sur l'onglet, le garde. Agir dedans le garde aussi : taper dans son composeur ou son terminal, répondre à une demande, un bouton d'une MR, d'un rig ou d'une routine, un réglage changé, ouvrir un autre onglet depuis lui, le glisser. Le clic droit (« Ouvrir »), la palette, une session lancée, « Nouvelle routine », une disposition et le redémarrage ouvrent des onglets gardés.

**Groupes.** `Ctrl+\` (ou « Diviser à droite » du menu d'un onglet) crée un groupe vide à droite. On glisse un onglet d'un groupe à l'autre ; pendant le glisser, une zone « nouveau groupe » apparaît à droite. Le carré à gauche des onglets lie un groupe à une couleur : quand on change de session dans un groupe lié, les onglets Modifications et Terminal des groupes de la même couleur la suivent. Le + d'un groupe ouvre « Nouvelle session ».

**Fenêtres détachées.** Un onglet glissé hors de la fenêtre s'ouvre dans une nouvelle fenêtre, qui porte un seul groupe. Fermer cette fenêtre ramène ses onglets dans la fenêtre principale, sans rien fermer. Fermer la fenêtre principale la cache dans la zone de notification, avec ses fenêtres détachées ; « Quitter » (zone de notification) ferme tout.

**Dispositions.** Le menu « Disposition » de la barre d'état enregistre sous un nom les groupes, les fenêtres et les panneaux, et les applique. Réglages › Espace de travail choisit ce que Ledge rouvre au démarrage.

Raccourcis principaux :
- `Ctrl+K` ouvre la palette : `@` pour les sessions et les sièges, `>` pour les commandes ;
- `Ctrl+N`, ou `N` hors d'un champ, ouvre « Nouvelle session » (sur une autorisation en attente, `N` la refuse) ;
- `Y` / `N` autorisent ou refusent la demande de la session active ;
- `Ctrl+/` ouvre la vue Tâches, et la deuxième fois revient à la vue d'avant ; `/` ne fait rien ;
- `Ctrl+B` et `Ctrl+J` affichent ou masquent la barre latérale et le panneau du bas ;
- `Alt+1…9` ouvre la Nième session de la liste, `Alt+←/→` la session précédente ou suivante ;
- `Ctrl+\` divise le groupe à droite, `Ctrl+1…9` va au groupe N ;
- `Ctrl+W` ferme l'onglet, `Ctrl+Maj+T` rouvre le dernier fermé, `Ctrl+Tab` passe à l'onglet suivant du groupe, `Ctrl+Alt+←/→` envoie l'onglet dans le groupe voisin ;
- `` Ctrl+` `` bascule l'onglet d'une session entre son fil et son terminal ; `` Ctrl+Maj+` `` sort du terminal sans changer de vue ;
- `Ctrl+,` ouvre les réglages ;
- `?` liste les raccourcis ;
- Échap ferme une fenêtre modale, un menu ou une confirmation, ou retire un filtre.

### Barre latérale

#### Projets (`projects`)

En haut, « Nouvelle session » (`Ctrl+N`) et « Affichage », dont le menu masque ce qui est fini (`H`), groupe par branche (`B`), passe en vue dense (`D`), replie ou déplie tout et mène à « Gérer les projets… ».

Les sessions par projet. Un clic sur un projet le replie ou le déplie ; replié, il montre ses compteurs. Son « + » ouvre une nouvelle session dedans. Une branche, `main` comprise, a sa ligne quand plusieurs sessions la partagent ; sinon son nom suit celui de la session. Une ligne de session porte son nom et son état (« Accord », « Question », « Erreur », un anneau qui tourne quand elle travaille, sinon son ancienneté), puis son sujet. « ↓ 2 demandes » signale celles qui sont hors de vue ; un clic y mène.

Un clic ouvre une session ; le clic droit propose « Ouvrir », « Ouvrir à droite », son terminal, « Envoyer un message… » et « Gérer la session ». Le menu d'un projet propose « Nouvelle session ici », « Écrire à tout le projet… », « Voir dans l'Atelier », « Ajouter un dossier… », « Modifier le projet… » et « Nouveau projet… ». `Ctrl`+clic choisit plusieurs sessions, pour leur écrire d'un coup. On range une session en la glissant sur un projet. En bas, les **Archives**, repliables : les sessions archivées, avec leur projet et leur ancienneté. Une archive s'ouvre en lecture seule, avec « Reprendre ».

Une session disponible dont l'agent travaille encore en arrière-plan prend un petit anneau bleu sur son logo, et sa ligne dit pourquoi : le compteur de ses sous-agents passe en bleu tant que l'un travaille, et une commande lancée en arrière-plan (Claude Code) s'affiche sous la tâche, « … · en arrière-plan ». Le survol le redit (« Disponible, mais… »). Replié, le projet compte ces sessions à part, avec un cercle creux bleu. Rien de tel pour Codex et Cursor, que Ledge ne sait pas lire.

Y renvoyer l'utilisateur pour retrouver une session, ou une session archivée.

#### Rigs (`rigs`)

Le menu d'OpenRig sur une machine : celle de l'onglet OpenRig au premier plan, sinon la dernière affichée ; on en change dans la page OpenRig, section « Infrastructure ». En tête, l'état d'OpenRig avec « Redémarrer » et « Arrêter », ou « Démarrer » quand il est arrêté ; un arrêt ou un redémarrage peut demander confirmation juste dessous. Puis les quatre sections de la page OpenRig, « Missions », « Topologie », « Spécifications » et « Infrastructure », décrites plus bas : un clic ouvre la page dessus. En bas, « Réglages OpenRig » et « Lancer un rig… ». La pastille ambre de l'icône Rigs compte les demandes d'OpenRig qui attendent une réponse ; elles se lisent dans « Missions », colonne « À toi ». Les rigs et leurs sièges se voient dans « Topologie », où chaque rig se démarre, se redémarre et s'arrête. Le coordinateur et le kernel y ont aussi leur panneau ; leurs boutons démarrer, redémarrer et arrêter sont dans leur onglet Rig, ouvert par « Ouvrir l'onglet Rig » de ce panneau ou par la palette (« Vue Rig : ledge », « Vue Rig : kernel »).

Y renvoyer l'utilisateur pour démarrer, redémarrer ou arrêter OpenRig, ouvrir une section de la page OpenRig ou lancer un rig.

#### Routines (`routines`)

L'icône réveil de la barre d'activité, après « MR et PR » ; sa pastille rouge compte les routines à activer et celles dont le dernier tir a échoué. Les routines y sont rangées en groupes repliables : **Récurrentes**, **Uniques**, **En pause** et **Passées** (ces deux-là repliées ; une unique passée y reste 30 jours). Dans chaque groupe : celles à activer, puis celles en échec, puis par prochain tir. Une ligne donne le nom et le prochain tir (l'heure seule si c'est aujourd'hui), puis la session réveillée, les heures et les jours (« 1 sem. sur 2 » pour une routine toutes les deux semaines, « unique » pour une unique), et au besoin « Attend ton accord », la raison d'un échec ou « en retard ». Les uniques qu'une session propose ensemble restent groupées sous « Proposées ensemble par … ». Au survol, « Lancer maintenant » et « Pause » / « Reprendre » ; au clic droit, aussi « Ouvrir la session » et « Supprimer… ». Le « + » ouvre « Nouvelle routine ». En pied, le fuseau des heures. Daemon local hors ligne : la vue le dit et rien ne part. Dans l'explorateur des projets, une petite horloge suit le nom d'une session qu'une routine réveille ; un clic ouvre la routine.

Y renvoyer l'utilisateur pour voir ce qui est programmé, lancer une routine tout de suite, la mettre en pause ou en créer une.

#### Tâches (`tasks`)

L'icône ☑ de la barre d'activité, après Routines, ou `Ctrl+/` (une deuxième fois, retour à la vue d'avant) ; sa pastille ambre compte les décisions qui attendent l'utilisateur. Toutes les tâches données entre sessions et par Ledge, les plus récentes d'abord, avec le nombre des ouvertes en tête.
- Trois filtres, chacun allumé ou éteint, avec leur nombre : « En attente » (pas encore prises, ou qui attendent la réponse de l'utilisateur), « En cours » et « Terminées » (finies, refusées ou abandonnées). « Terminées » est éteint au départ : une ligne sous la liste dit combien sont masquées, et « Afficher » les montre. Le donneur se filtre aussi (« Tous », « Ledge », « Les sessions », « Décisions »). Les filtres tiennent jusqu'à la fermeture de Ledge.
- Un clic ouvre une tâche à la place de la liste : son résultat, sa raison et son historique. « ‹ Tâches » ou Échap revient à la liste.
- Une décision se tranche ici : « Répondre », puis « Envoyer la réponse », puis « Confirmer l'envoi ».
- Un signalement d'agent (`ledge report`) y est une décision marquée « signalement » : son détail propose « Créer l'issue », « Modifier avant » ou « Ignorer ».
- « Voir les tâches » dans une session, la carte d'une tâche dans son fil et « Voir » sur l'île ouvrent cette vue sur la tâche.

Y renvoyer l'utilisateur pour suivre une tâche, trancher une décision qui l'attend ou traiter un signalement.

### Onglets

#### Session (`session`)

L'onglet porte le logo de l'agent, son nom et une pastille d'état ; il est souligné en rouge pour une autorisation, en ambre pour une question. Un sous-agent a son propre onglet.
- **Le fil :** les échanges, et une demande épinglée au-dessus de la réponse : « Autoriser » ou « Refuser » (`Y`/`N`), « Toujours autoriser pour cette session » ou « … dans ce projet » ; un plan s'approuve ou continue ; une question se répond par une option ou par un texte libre.
- **La réponse :** un champ sur plusieurs lignes (Entrée envoie, Maj+Entrée passe à la ligne).
- **Ce qui arrive dans le fil :** une décision ou un travail confié (routine activée, tâche, MR ou PR, relève) est une carte, qui ouvre la routine, la tâche ou la demande d'un clic quand Ledge la connaît encore ; un évènement automatique (routine lancée, commande finie, message non remis, consigne d'OpenRig) est une ligne, son détail replié ; les commandes réussies qui se suivent n'en font qu'une. Un message d'un autre agent est une bulle à son nom, coupée à six lignes s'il est long (« Lire la suite ») ;
- **L'aparté (`/btw <question>`, Claude Code seulement) :** une question posée à l'agent sans interrompre son travail ; il répond avec le contexte de la session, dans une carte sous le fil, hors du fil (rien n'entre dans la conversation). Ledge tape `/btw` dans le terminal de l'agent, sur un prompt vide, attend la réponse entière, la copie depuis le panneau de Claude Code et le referme. Il refuse quand un texte non envoyé est dans le prompt de l'agent ou qu'une demande attend une réponse ; si le panneau ne vient pas ou que la copie ne se lit pas, la carte renvoie à la vue Terminal. Cette copie passe aussi par le presse-papiers : si la session est ouverte au même moment dans un vrai terminal (`ledge attach`, Windows Terminal), son presse-papiers prend la réponse de l'aparté. La vue Terminal de Ledge Desktop n'est pas concernée, et Ledge efface la copie que tmux en garde.
- **La dictée :** la voix est transcrite par Whisper sur ce PC, une fois la dictée activée dans Réglages › Dictée. On parle en maintenant `Ctrl+Espace` (la touche se change dans Réglages) ou le micro à côté du bouton d'envoi ; un clic sur le micro écoute jusqu'au clic suivant. Le texte s'écrit dans le champ presque en direct, plus pâle ce que Whisper peut encore corriger ; Échap annule, Entrée arrête et envoie le texte final, et `Ctrl+Z` retire toute la dictée d'un coup. Le micro grisé mène à Réglages › Dictée (dictée désactivée ou modèle absent) ; s'il est bloqué par Windows ou absent, une note au-dessus du champ le dit. La dictée marche dans le champ de réponse et le premier message de « Nouvelle session », jamais dans un terminal ; hors de Ledge Desktop, elle n'est pas disponible.
- **Le terminal :** `` Ctrl+` `` ou le menu de l'onglet bascule sur le tmux de l'agent, où l'on peut taper.
- **La barre du bas :** le modèle (un clic en change), le contexte, la branche, le projet, la puce de sa MR ou PR, « Interrompre » pendant le travail et, tout à droite, `+N −N`, qui ouvre ses modifications à côté.
- **Le menu « Gérer la session »** (clic droit dans l'explorateur) : « Renommer » (ou F2 : un champ s'ouvre sur place, dans l'explorateur, pour donner à la session un surnom affiché devant son nom, « KB Projet 1 (Otto) » ; la session garde son nom, son adresse pour les autres sessions ; Entrée garde le surnom, un champ vidé le retire, Échap annule), « Ranger dans… », « Terminer la session », « Archiver », « Supprimer… ». Quand le contexte de l'agent approche de sa limite, Ledge propose de passer le relais à une session neuve.
- « Ouvrir dans… » envoie le dossier de la session à l'éditeur choisi dans Réglages › Espace de travail (Cursor, VS Code ou Zed).

Y renvoyer l'utilisateur pour répondre à un agent, l'interrompre, ou gérer la session (renommer, archiver, supprimer, passer le relais).

#### Siège OpenRig (`seat`)

Un siège d'un rig, comme une session, avec le nom de son rig sur l'onglet. La réponse part par `rig send`. Son terminal est une capture en lecture seule. Le menu de l'onglet ouvre aussi son `role.md`.

Le siège qui reçoit les demandes de Ledge (le coordinateur, ou l'operator du kernel) a en plus, dans « Résumé de la session », une carte « Missions » : ce qu'il suit, depuis quand, qui le tient, ce que cela attend et les tâches ouvertes. Elle se lit seulement ; on agit dans « Missions », page OpenRig.

#### Modifications (`changes`)

Les fichiers modifiés par une session, avec un diff par fichier. On l'ouvre par le `+N −N` de la barre du bas de la session ; il s'ouvre à côté, dans un groupe lié.

Y renvoyer l'utilisateur pour lire ce qu'un agent a modifié.

#### Maquettes (`mockups`)

Les maquettes d'une session : d'abord les fichiers `.html` et `.png` qu'elle a écrits sous un `docs/mockups/`, puis les plus récentes du dossier `docs/mockups/` de son projet (« Voir toutes »). Les captures d'une maquette sont regroupées sous elle. On l'ouvre par le `▣ n` de la barre du bas de la session, qui n'apparaît que s'il y a des maquettes ; il s'ouvre à côté, dans un groupe lié. Hors de l'IDE, la même liste est l'onglet « ▣ Maquettes » du panneau de droite.

Y renvoyer l'utilisateur pour retrouver une maquette sans la chercher.

#### Aperçu d'une maquette (`mockup`)

Une maquette en page vivante, servie par le daemon sur 127.0.0.1 : ‹ › passe à la maquette suivante de la liste, « Page | Captures » montre ses captures, « Ouvrir dans le navigateur » l'ouvre dans le navigateur de Windows. Une toile `.dc.html` ne s'ouvre pas seule (son lecteur `support.js` n'est dans aucun dépôt) : l'aperçu le dit et propose son export, ses captures ou son dossier. On l'ouvre d'un clic sur une maquette, dans une session ou dans les Livrables d'une carte de mission. « Copier le chemin » donne le chemin absolu tel que Windows l'ouvre (`\\wsl.localhost\…`).

Y renvoyer l'utilisateur pour consulter une maquette sans demander à un agent de l'ouvrir dans Chrome.

#### Terminal (`terminal`)

Un terminal en onglet : celui d'un agent (attaché, on peut y taper), la capture d'un siège (lecture seule) ou un shell. Le « + ▾ » du panneau du bas ouvre un shell : WSL, PowerShell, l'invite de commandes, Git Bash, Ledge (les CLI `ledge` et `rig`) ou SSH vers une machine. Un terminal se glisse du panneau du bas vers un groupe, ou hors de la fenêtre, et revient en le déposant sur le panneau du bas.

#### MR et PR (`prs`)

S'ouvre par l'icône « MR et PR » de la barre d'activité, ou par le compte de la barre d'état. Toutes les MR GitLab et les PR GitHub ouvertes de l'utilisateur, lues par `gh` et `glab` sur chaque forge connectée, quel que soit le dépôt, dans un tableau en trois parties : « Mes MR et PR » (créées ou assignées), « À relire », et « Suivies par tes sessions » pour celles que seules les branches des sessions et des sièges amènent. Le mouvement le plus récent vient d'abord. Une ligne donne le titre, la référence, le dépôt, l'agent qui y travaille, les approbations (ou l'auteur, pour une MR à relire), le dernier commentaire, l'état du pipeline par étape et, à droite, un seul fait : conflit, job qui échoue, changements demandés, fils ouverts, approbations manquantes, prête à fusionner… Un clic ouvre la MR ou la PR dans un onglet ; `Ctrl`+clic, à droite. « Relancer » relance un pipeline qui n'a trouvé aucun runner ; « Fusionner… » ouvre la page sur sa confirmation ; « Masquer » cache la ligne jusqu'à son prochain mouvement.

En tête, « Actives » ou « Toutes », la liste des dépôts et une recherche (titre, ticket, référence, dépôt, auteur, branche). « Actives » laisse de côté celles sans mouvement depuis plus de 7 jours et celles que l'utilisateur a masquées ; une ligne en bas dit combien, avec « Tout afficher ». Les fusionnées des 7 derniers jours sont repliées dans « Fusionnées récemment ». Quand `gh` ou `glab` manque, n'est pas connecté ou échoue sur une machine, la vue le dit, donne la commande à lancer et l'heure du dernier relevé.

#### MR ou PR (`pr`)

Une MR ou une PR. En haut : sa référence, son dépôt, son ticket, son titre, qui l'a ouverte et quand, ses branches, « Ouvrir sur GitHub / GitLab ». Puis un bandeau dit où elle en est, avec le même fait que le tableau, et porte ce qui peut se faire tout de suite : « Relancer » le pipeline, « Demander à X de corriger », « Tout envoyer à X » (les fils ouverts), « Fusionner… » quand toutes les conditions sont réunies. La fusion se confirme dans le bandeau, avec la commande exacte.

Quatre onglets dessous :
- « Fil » : les fils ouverts d'abord, avec les lignes de code autour du commentaire et « Voir dans le diff », puis la description, les commentaires généraux et les fils résolus, repliés ; on répond, on résout, on commente. Un texte commencé est gardé si on change d'onglet ;
- les fichiers modifiés, tous à la suite, la liste à gauche : « Unifié » ou « Côte à côte », « Cacher tests et traductions », « Vu » qui replie un fichier et se décoche si son contenu change, « Depuis ton passage » (seulement ce qui a changé depuis ta dernière relecture, quand la forge permet de le savoir). Un gros fichier est replié, un fichier trop long se charge à la demande ; les commentaires sont sous leur ligne ;
- « Pipeline » : les jobs par étape, et le journal du job choisi (celui qui a échoué d'abord) ;
- « Commits » : un clic ouvre le commit sur sa forge.

Elle s'ouvre sur les fichiers pour une relecture, sur le pipeline s'il a échoué, sinon sur le fil. À droite : qui a approuvé (un avis écrit en commentaire est montré à part, ce n'est pas une approbation), le pipeline, l'agent présent sur la branche, ce qu'il manque pour fusionner et les MR du même ticket.

Y renvoyer l'utilisateur pour suivre une MR ou une PR, faire corriger un pipeline ou fusionner.

#### Routine (`routine`)

Une routine dans un onglet (son nom, l'icône réveil ; « • » tant que des modifications ne sont pas enregistrées) :
- l'en-tête : son état (« Active », « En pause », « Attend ton accord », « Passée »), « Lancer maintenant » (« Relancer » après un échec), « Pause » / « Reprendre » et ⋯ (« Ouvrir la session », « Supprimer… ») ; « Réveille X dans dossier » ;
- un bandeau quand il le faut : une demande d'une session (« Activer », « Refuser » ; on peut la corriger avant de l'activer), une modification demandée par une session (avant → demandé), un tir échoué (« Relancer »), la confirmation de suppression ;
- « Tirs » : les 3 prochains et les 5 derniers (issue, retard, raison d'un échec) ;
- « Configuration », modifiable sur place : nom, session (existante ou nouvelle), type (récurrente ou unique), heures et jours, fréquence (chaque semaine, ou toutes les deux semaines avec sa semaine de référence), dates d'une unique, les 3 prochains passages calculés par Ledge, créneau manqué, prompt et ses variables `{slot}`, `{date}`, `{last}`. « Enregistrer » (`Ctrl+S`) ou « Annuler les modifications ».

Une unique passée se lit sans se modifier : « Programmer à nouveau… » en crée une nouvelle à partir d'elle. « Nouvelle routine » est la même page, vide. Les demandes et les échecs des routines arrivent aussi sur l'île, et l'icône « Routines » de la barre d'activité les compte.

Y renvoyer l'utilisateur pour régler une routine, activer la demande d'une session ou relancer un tir échoué.

#### Rig (`rig`)

La vue d'un rig (« Rig · nom »), ouverte par « Ouvrir l'onglet Rig » dans le panneau d'un rig, du coordinateur ou du kernel (page OpenRig, Topologie), ou par la palette :
- l'en-tête : son état, ses sièges, sa machine, « Redémarrer » et « Arrêter » (ou « Démarrer ») ;
- la topologie : les sièges et leurs liens ; un clic sur un siège ouvre son fil ;
- les réglages : la spec, les permissions du rig (Spec, Auto, Standard, Ouvert, YOLO, Verrouillé), les sièges par rôle avec un ± quand le rig tourne, le dernier snapshot et « Snapshot maintenant » ;
- la file OpenRig du rig.

Le kernel a une vue sans réglages, avec « Parler à l'operator ». Le coordinateur, quand il a remplacé le kernel, a la même, avec « Écrire à Ledge ».

Y renvoyer l'utilisateur pour régler un rig, changer le nombre de ses sièges ou prendre un snapshot.

#### OpenRig (`openrig`)

La page OpenRig d'une machine (« OpenRig · machine »), ouverte par le menu OpenRig de la barre latérale (icône « Rigs ») ou par la palette. Ce menu donne l'état d'OpenRig, « Redémarrer » et « Arrêter » (ou « Démarrer »), les quatre sections de la page, « Réglages OpenRig » et « Lancer un rig… » :
- « Missions » : ce qu'OpenRig fait, une carte par mission, en colonnes (« À toi », « En attente », « En cours », « Livré ») ; le menu compte ce qui attend l'utilisateur. Son usage est décrit plus bas ;
- « Topologie » : la carte des rigs, avec leurs sièges, qui dirige qui et les tâches en vol ;
- « Spécifications » : les specs de la machine, c'est-à-dire les fichiers qui décrivent les équipes, comparées à ce qui tourne, et les rôles des agents ;
- « Infrastructure » : ce qui fait tourner OpenRig sur la machine, en cartes. Dans le menu, un point rouge ou ambre dit qu'il y a quelque chose à régler, un cercle creux qu'OpenRig est arrêté.

**Missions.** Une mission est une demande et tout ce qu'elle a fait naître : ses tâches, même tenues par plusieurs agents à la fois, sont sur une seule carte.
- **Demander :** « + Nouvelle demande » (la demande, le résultat attendu, une mission existante ou « Ledge choisit », à qui la confier, l'urgence). « Écrire à Ledge » ouvre la session du coordinateur.
- **Les colonnes :** « À toi » attend une réponse de l'utilisateur (« Question », « Autorisation », « Choix d'équipe »). « En attente » n'avance pas pour l'instant : « À prendre », « Sans activité », « Bloquée », « Attente prévue », ou une réponse envoyée dont la reprise n'est pas confirmée. « En cours » a un agent qui travaille. « Livré » est fini, ou annulé. Une carte dit en une phrase ce qu'elle attend, ou la dernière note de l'agent sur ce travail. Sur une carte qui attend, le nom de l'agent ouvre sa session.
- **« Sans mission ▾ » :** la tâche n'est rattachée à rien. Un clic ouvre un choix dans la carte, une mission en cours ou « Nouvelle mission », puis « Rattacher ». C'est définitif.
- **Le panneau** s'ouvre d'un clic sur la carte et se ferme par ✕ ou Échap. Ce dont la mission a besoin reste affiché au-dessus des trois onglets :
  - une question : ses choix, ou « Répondre autrement… » ;
  - une autorisation : la commande exacte, « Autoriser une fois » et « Refuser ». Quand Ledge ne connaît pas la commande entière, il n'offre pas d'autoriser : on ouvre la session de l'agent. Quand « L'agent ne donne pas la commande exacte. », sa session ne la montre pas non plus : on peut « Refuser » ici s'il le permet, sinon on répond dans OpenRig ;
  - une action que le mode auto de Claude Code a refusée : l'action et sa raison ; on ouvre la session de l'agent pour l'accorder ou lui dire de faire autrement ;
  - un agent sans activité, ou qui n'a pas commencé : « Réveiller X » ;
  - une fois la réponse partie, « La reprise n'est pas encore confirmée. » reste jusqu'à ce que l'agent reprenne.
- **« Activité » :** « En ce moment » (qui travaille, à quoi), « Historique » (tâches confiées, messages, questions et réponses, autorisations données ou refusées avec leur commande, tâches rattachées), et « Voir toutes les tâches (N) ». Une tâche se déplie ; son menu ⋯ propose « Réassigner… », « Annuler la tâche… » et, pour une attente prévue, « Lever l'attente… ».
- **« Livrables » :** « Compte rendu » (ce que l'agent a écrit à la fin), puis la pull request, les vérifications, la branche et les preuves ; « non vérifié » marque ce que Ledge n'a pas pu contrôler. Les maquettes viennent en tête, et l'onglet en porte le nombre (« ▣ n ») : celles données en preuve, et celles dont le chemin est écrit dans le texte d'une tâche de la mission. Un clic, ou « Ouvrir dans Ledge », les ouvre dans l'aperçu.
- **« Demande » :** la demande initiale, ses compléments et les réponses de l'utilisateur : ce qu'il a répondu aux questions, et chaque commande qu'il a autorisée ou refusée. Une autorisation réglée dans la session ou le terminal de l'agent, sans passer par OpenRig, n'y est pas : OpenRig ne garde pas qui a répondu.
- **Écrire à un agent :** en bas du panneau, on choisit le destinataire parmi les agents de la mission et le message part dans son terminal. Un agent arrêté sur une autorisation n'est pas proposé.
- **« Relancer » :** en bas d'une carte livrée ou archivée, une nouvelle demande liée à celle-ci, dans la même mission.
- **« Archives » :** les cartes livrées quittent « Livré » après un délai (« Archiver après » : 12 heures, 1 jour, 3 jours ou 1 semaine) et s'y lisent jour par jour ; rien n'est effacé dans OpenRig. « Masquer les livrées » cache la colonne « Livré ». La recherche filtre le tableau et les archives.

OpenRig arrêté : « Missions » le dit si le tableau n'a pas encore été lu ; sinon le dernier tableau lu reste affiché, marqué « hors ligne ».

La carte de Topologie : le coordinateur (ou le kernel) en haut, puis un cadre par rig, et l'utilisateur (« Toi ») en bas. Chaque siège porte l'état de son agent (« Travaille », « Disponible », « En arrière-plan », « T'attend », « En pause », « Sans activité », « Arrêté », ou « Inconnue » quand ni Ledge ni OpenRig ne le savent, par exemple sur une machine hors ligne) et le nombre de tâches qu'il tient. Un rig de plus de huit sièges est replié ; un clic sur son titre le déplie. « Équipes » montre qui dirige qui, « Flux » les tâches en vol d'un siège à l'autre ; un clic sur leur nombre les liste. En haut, le menu choisit la machine ; en bas, « − » et « + » règlent le zoom, « Ajuster » montre toute la carte. Un clic ouvre un panneau à côté de la carte, `Échap` le ferme :
- **un rig :** ses sièges, ses permissions, son dernier snapshot, sa spec (« Voir la spec » l'ouvre dans « Spécifications »), « Relancer… » et « Arrêter… » (ou « Démarrer ») et « Ouvrir l'onglet Rig » ;
- **un siège :** ce qu'il fait, son modèle, son contexte, ses tâches ; « Terminal », « Écrire » (un texte tapé dans son terminal, sans créer de tâche), « Capturer » (une photo de son écran), et :
  - « Changer de modèle… » : à sa prochaine reprise, ou tout de suite, ce qui interrompt ce qu'il fait ;
  - « Relancer à neuf… » : une conversation vide, à qui Ledge peut redonner ses derniers échanges ; il garde ses tâches ;
  - « Arrêter le siège… » : ses tâches passent d'abord au coordinateur ou à un autre siège, ou lui restent si l'utilisateur le choisit. OpenRig refuse d'arrêter un agent qu'il n'a pas démarré ;
- **un siège arrêté :** « Redémarrer ce siège » quand son rig tourne, sinon « Démarrer son rig… ». « Sa conversation est introuvable. » : son agent n'a plus la conversation à reprendre ; « Relancer à neuf… », proposé à côté, est la seule façon de le faire repartir ;
- **le coordinateur ou le kernel :** son activité, ses tâches et « Ouvrir l'onglet Rig » ;
- **un siège « Sans activité » :** il tient une tâche sans avancer ; « Réveiller » lui renvoie sa tâche ;
- **« Toi » :** ce que les équipes demandent, à ouvrir dans « Missions ».

OpenRig arrêté, la carte garde sa dernière lecture, avec l'heure. Un Ledge trop ancien sur la machine montre les rigs sans les tâches ni les liens.

Les cartes d'Infrastructure ; celles qui ont un point à régler passent devant :
- « Supervision » : quel service fait tourner OpenRig et le tmux des sièges. « dépend de Ledge » en rouge : redémarrer Ledge arrêterait OpenRig. « Réparer et redémarrer OpenRig… » le remet dans son service, après confirmation ; les sièges continuent dans tmux. Si c'est le tmux des sièges qui dépend de Ledge, redémarrer OpenRig ne le répare pas, et la carte le dit. Si le service n'est pas installé, `ledge setup` l'installe ;
- « Daemon » : version, adresse, durée, réactivité, Node, « Redémarrer… » et « Arrêter… » ; la confirmation dit ce qui s'interrompt. OpenRig arrêté : « Démarrer OpenRig » ou « Démarrer sans les rigs » ;
- « Coordinateur » : l'agent, son modèle, « Ouvrir son fil », « Relancer… », « Revenir au kernel… » ;
- « Passerelle » : si les demandes d'OpenRig arrivent dans Ledge ; sinon « Connecter Ledge à OpenRig » ;
- « tmux », « Machines » (celles qui répondent, et « Ajouter une machine… »), « Santé » (sièges bloqués, réveils prévus, tâches sans activité, et « Voir le détail » pour les remarques d'OpenRig) et « Usage, 24 heures » (les jetons par siège) ;
- « Mises à jour et sauvegardes », dernière quand tout va bien : la version installée, la dernière vérification (« Vérifier » la refait), la dernière sauvegarde et la place prise. Quand une version est disponible, la carte devient « Mise à jour d'OpenRig » et passe devant, avec « Mettre à jour… » et « Nouveautés ». Elle n'est pas là si le daemon tourne sous Windows natif ou si le Ledge de la machine est trop ancien.

**Mettre OpenRig à jour.** Ledge n'installe rien sans accord. « Mettre à jour… » dit ce qui va se passer, puis Ledge télécharge et essaie la nouvelle version, arrête OpenRig, sauvegarde sa base, installe et redémarre. Les sièges continuent dans tmux ; rien ne passe de l'un à l'autre pendant l'arrêt. La fenêtre se ferme sans rien interrompre : la carte suit. Tant que la mise à jour tient OpenRig, on ne peut ni le démarrer ni l'arrêter ailleurs dans Ledge, ni arrêter, relancer ou changer un siège.
- Un échec avant le démarrage remet l'ancienne version : « Voir le détail » dit pourquoi, « Réessayer » recommence, « Voir le journal » montre ce que npm a écrit.
- Si la nouvelle version ne démarre pas, Ledge demande : « Réessayer le démarrage » ou « Revenir à … », qui remet aussi la base sauvegardée. Ce qu'OpenRig a écrit depuis est gardé dans « Sauvegardes » mais n'est plus utilisé ; les skills installés par la nouvelle version restent. Ce choix n'existe plus une fois que la nouvelle version a répondu.
- Quand Ledge ne peut pas mettre à jour (OpenRig installé sans npm, dossier protégé, service d'un ancien Ledge…), la carte dit pourquoi et donne, s'il y en a une, la commande à lancer.

**Les sauvegardes.** « Sauvegardes… » les liste avec leur date, leur taille et leur origine. « Sauvegarder maintenant » marche aussi quand OpenRig tourne. « Supprimer… » demande confirmation ; Ledge n'en supprime jamais seul, et garde celle dont une mise à jour non terminée a besoin. « Ouvrir le dossier », pour ce PC seulement, ouvre un terminal dans le dossier.

En haut, le menu choisit la machine ; « Journal » montre le journal d'OpenRig et les commandes lancées par Ledge (`rig`, et npm pendant une mise à jour) ; « Copier le rapport » montre puis copie un résumé pour demander de l'aide, sans jeton, sans contenu de message, sans chemin personnel. Une machine hors ligne garde sa dernière lecture ; un Ledge trop ancien sur la machine ne montre que le daemon, le coordinateur et les machines.

« Spécifications » liste les specs à gauche : « Dans tes dépôts » (les `openrig/*.yaml` des dossiers de projets), « À toi » (`~/.openrig/specs`), « De Ledge », « Livrées avec OpenRig », et « Agents », un par rôle. Un point vert : une équipe tourne avec. Une spec illisible reste dans la liste, avec la ligne de l'erreur. Pour celle qui est ouverte :
- « Composition » : ses membres par groupe, avec leur modèle et leur accès, et les écarts avec l'équipe qui tourne. « Aligner… » applique les écarts cochés à cette équipe, jamais au fichier : modèle, accès, siège absent à ajouter, siège en trop à retirer. Quand Ledge ne sait pas de quel fichier vient l'équipe, il le fait confirmer d'abord ;
- « YAML » : le fichier, en lecture seule ;
- « Rôles » : pour chaque membre, ce que dit son rôle ; « Contexte », « Compétences » et « Paramètres » ouvrent la page du rôle, « Retour » en revient ;
- « Vérifier » : ce qu'OpenRig ferait au lancement, avec ses erreurs et ses avertissements. Rien n'est lancé.

« + Nouvelle », tant qu'OpenRig tourne, part d'une spec existante ou d'une petite équipe, ou envoie la description de l'équipe au coordinateur s'il reçoit les demandes. « Dupliquer… » copie la spec avec ses rôles, ou un agent avec ses fichiers, dans le dossier de l'utilisateur. « Ouvrir dans … », pour les specs des dépôts et celles de l'utilisateur seulement, ouvre son dossier dans l'éditeur choisi : Ledge n'a pas d'éditeur de specs. « Lancer… », sauf pour les specs de Ledge et du kernel, lance l'équipe, ouvre celle qui tourne déjà, reprend celle qui est arrêtée, ou en lance une copie sous un autre nom. « ⋯ » puis « Retirer… », pour les specs de l'utilisateur seulement : OpenRig supprime le fichier, Ledge en garde le texte dans `rig.yaml.removed`. Le `role.md` du coordinateur est le seul fichier modifiable ici (« Modifier » dans la page du rôle) ; quitter la page avec des modifications demande d'abord quoi en faire. Une machine dont le Ledge est trop ancien ne montre que ses rôles.

Y renvoyer l'utilisateur pour savoir si OpenRig va bien sur une machine, le réparer, le redémarrer ou l'arrêter, le mettre à jour, sauvegarder sa base, lire son journal, faire une demande, suivre ses missions, répondre à un agent d'un rig, voir ses équipes, écrire à un siège, changer son modèle, le relancer ou l'arrêter, voir, comparer, copier ou lancer une spec, lire un rôle, ou lancer un rig. Les préférences sont dans Réglages › OpenRig.

#### Atelier (`atelier`)

Un tableau de tous les agents. Chaque projet y a sa zone, avec sa couleur, son nom et le nombre d'agents au travail ; « Sans projet » vient en dernier, et les rigs ont leurs zones. Un agent est un cercle avec le logo de son outil, son nom et ce qu'il fait :
- **au travail :** grand cercle, un arc bleu tourne ;
- **un script tourne encore :** son tour est fini, mais une commande lancée en arrière-plan (Claude Code) continue. L'anneau bleu passe en tirets, avec une petite icône de terminal, « Script, 6 min » ; il compte parmi les agents au travail, et son chat compte ses sous-agents et ses commandes sur une ligne au-dessus du champ de réponse (un clic ouvre la liste, avec les durées). Codex, Cursor, Antigravity et OMP n'annoncent pas leurs scripts : leur agent est alors « Disponible » ;
- **il attend l'utilisateur :** une étiquette « Votre accord » (rouge) ou « Une question » (jaune). « Une question » vient aussi quand sa dernière réponse finit par une question ;
- **disponible :** petit cercle grisé, « Disponible, 12 min » ;
- **« Démarrage », « Erreur » ou « Hors ligne » :** écrit sous son nom.

Ses sous-agents sont de petits cercles à côté de lui. En s'éloignant (sous 42 %), l'activité disparaît ; le nom et l'étiquette restent. Une zone suit le nombre de ses agents : elle se resserre quand l'un d'eux s'en va.

**Les échanges.** Un trait relie deux agents qui se sont écrit aujourd'hui ou qui ont une tâche ouverte entre eux ; il pâlit dix minutes après le dernier message. Ses nombres sont ceux des tâches : « en cours » (prises, en jaune, et le trait est en tirets jaunes) et « en attente » (pas encore prises, avec une horloge ; seules, le trait est en pointillé). Une tâche terminée, refusée ou annulée sort du compte. Sans tâche, une enveloppe apparaît sur le trait quand on pointe un de ses agents. Pointer un agent ne garde que ses traits, avec leurs nombres. Un message qui part s'affiche cinq secondes dans une bulle, et une enveloppe suit le trait.

**Le chat à côté de l'agent.** Un clic sur un agent, ou Entrée, ouvre son chat à côté de lui : Fil ou Terminal, demandes et réponse, comme dans son onglet. Un seul chat à la fois : un autre agent le remplace. On le ferme par la croix, le fond, le même agent ou Échap (dans le Terminal, Échap va au terminal). La flèche en haut du chat l'ouvre dans un onglet ; `Ctrl`+clic sur l'agent, ou « Ouvrir à droite » de son menu (clic droit), aussi. Un clic sur un sous-agent ouvre son fil ; un clic sur un nombre, sur une enveloppe ou sur la bulle d'un message ouvre l'échange entre les deux agents, d'où l'on ouvre le chat de chacun. L'échange a deux onglets : « Tâches », en premier s'il y en a d'ouvertes entre eux (une tâche se déplie sur son détail), et « Messages ». Les tâches des agents d'une autre machine ne sont pas connues ici : un échange avec l'un d'eux ne montre que les messages. Une tâche confiée par Ledge, un programme ou une autre machine n'a pas de trait : elle se lit dans la vue Tâches.

**La barre de l'onglet** compte les agents « au travail », ceux qui « vous attendent » et les « disponibles » ; un clic sur un compte ne garde que ceux-là en clair, un second les rend tous. Elle propose aussi « Projets » ou « Rigs » quand OpenRig est là, « Masquer les sous-agents » et « Figer les animations ». Pour mettre l'Atelier dans sa propre fenêtre : clic droit sur son onglet, « Ouvrir dans une nouvelle fenêtre » ; « Ramener dans la fenêtre principale », au même endroit, l'en fait revenir.

**Se déplacer.** `Ctrl` + molette, pincement ou `+` et `−` pour zoomer, `0` ou « Ajuster » pour tout voir, glisser le fond pour se déplacer, double-clic sur une zone pour la cadrer. `J` et `K` passent d'un agent à l'autre.

**Ranger.** On range une session en la glissant dans une autre zone, ou sur un projet de la barre latérale ; « Ranger dans… » de son menu fait de même. Glisser ne vaut que pour une session en ligne lancée par Ledge, et jamais vers un rig. Une zone se déplace en la tirant par son titre, et y reste. Le « … » du titre d'un projet propose « Nouvelle session », « Archiver les terminées », « Modifier le projet », « Isoler ce projet », qui n'affiche plus que lui, et « Écrire à tout le projet… ».

Un pack peut changer le décor, les mascottes et les animations (Réglages › Apparence).

Y renvoyer l'utilisateur pour avoir une vue d'ensemble de qui travaille où.

#### Réglages (`settings`)

Un onglet, ouvert par `Ctrl+,` ou par « Réglages » en bas de la barre d'activité. À gauche, les sections sont rangées par famille : Général seul en tête, puis Affichage (Apparence, Espace de travail, Île), Alertes (Notifications, Sons), Agents (Projets, Rôles, Notes, OpenRig), Appareils (Machines, Accès mobile), Saisie (Dictée, Raccourcis clavier) et Ledge (À propos).

**Rechercher.** Le champ en haut de la liste cherche un mot dans tous les réglages, sans tenir compte des accents ni des majuscules. Chaque section dit combien de réglages elle a trouvés, celles qui n'en ont pas disparaissent, et seuls les blocs concernés s'affichent, le mot surligné. Échap vide le champ.

##### Général (`general`)

- Langue.
- Lancement au démarrage de Windows.
- « Au démarrage, reprendre les sessions ouvertes ».
- **Agent par défaut :** le harnais proposé au lancement d'une nouvelle session. Il sert aussi aux rôles qu'un agent lance sans dire lequel.
- **Contexte max :** le seuil de passation de relais.
- **Alerte de limite d'usage :** au-delà de ce seuil, Ledge Desktop prévient une seule fois qu'une fenêtre d'usage d'un harnais (5 h, semaine, par modèle) approche de sa limite.
- Vérification des mises à jour.

##### Espace de travail (`workspace`)

- **Ouvrir une session :** dans le groupe actif, ou à droite.
- **Au démarrage :** la dernière disposition, une disposition choisie, ou l'atelier seul.
- **Dispositions :** appliquer ou supprimer.
- **Barre d'état :** les limites d'usage des comptes, et le seuil d'alerte.
- **Ouvrir dans… :** Cursor, VS Code ou Zed.
- **Terminaux :** le nombre de terminaux visibles en rendu rapide (WebGL).

##### Apparence (`appearance`)

Photo de profil, thème (Galet clair, Signal sombre), couleur d'accent, échelle de l'interface, mouvements réduits, pack (couleurs, mascottes et décor de l'atelier).

##### Île (`island`)

- Afficher l'île, l'écran où elle se trouve, et sa position (gauche, centre, droite).
- Un aperçu : l'île ouverte sur une demande, à la position et à la taille choisies.
- Taille de l'île, qui règle aussi ses cartes.
- « Autoriser et répondre depuis l'île ».
- « Avis quand un agent a terminé » : la carte « Terminé » de 6 s.
- « Raccourci pour rouvrir une demande » (`Ctrl+Alt+L` par défaut).

##### Notifications (`notifications`)

« Ne pas déranger », et ce qui se passe quand un agent a terminé : son, ou état de session seul (plus de bulle : c'est Ledge qui parle, voir « Ledge, l'opérateur »).

##### Sons (`sounds`)

Marche ou arrêt, volume et bouton de test, catégories de sons, « Seulement quand le terminal est derrière ».

##### Dictée (`dictation`)

La dictée locale : la voix est transcrite par Whisper sur ce PC, rien n'est enregistré ni envoyé. Désactivée par défaut ; l'activer demande de choisir le modèle (Précis, 1,6 Go, recommandé, ou Léger, 490 Mo) et le télécharge une fois dans `%LOCALAPPDATA%\Ledge\models` (Pause, Annuler, Réessayer). Prête, elle se règle : changer ou supprimer le modèle, carte graphique ou processeur, la touche à maintenir pour parler (`Ctrl+Espace` par défaut), le clic sur le micro (marche / arrêt ou maintenir), la langue, le micro et son niveau, « Envoyer en relâchant », et le vocabulaire à bien écrire. La dictée marche dans le champ de réponse et le champ de lancement, jamais dans un terminal. Y renvoyer l'utilisateur quand le micro du champ est grisé ou dit que le modèle manque.

##### Machines (`machines`)

La machine locale (WSL) et les serveurs SSH : « Ajouter une machine » (un alias `Host` de `~/.ssh/config`), Tester, Modifier, Désactiver ou Activer, Retirer, et « Reconnecter » quand la machine est hors ligne. Y renvoyer l'utilisateur pour suivre des agents sur un serveur.

##### OpenRig (`openrig`)

Les préférences de Ledge pour OpenRig, par machine (le menu en tête choisit la machine, la même que celle de la vue Rigs) : au démarrage, « Relancer les rigs qui tournaient » ou « Démarrer sans le kernel » ; les permissions proposées au lancement d'un rig ; avant un arrêt, un snapshot du rig et la confirmation même si aucun siège ne travaille ; « Me signaler une nouvelle version » d'OpenRig (décoché, la carte d'Infrastructure le dit encore, sans passer devant ni mettre de point dans le menu) ; « Specs des dépôts », pour que Ledge cherche ou non les `openrig/*.yaml` dans les dossiers des projets de cette machine. Ouvert aussi par « Réglages OpenRig » dans le menu OpenRig. Les machines dont le daemon tourne sous Windows natif (sans WSL) n'y sont pas, et sans autre machine ni la page ni « Réglages OpenRig » ne s'affichent. Y renvoyer l'utilisateur pour changer ce que font le démarrage et l'arrêt d'OpenRig, ou où Ledge cherche les specs.

##### Accès mobile (`mobile`)

Activer l'accès mobile, choisir le serveur relais, se connecter avec GitHub, voir l'état, gérer les appareils liés (« Comparer le code », « Révoquer »). « Taper dans les terminaux depuis le téléphone » (désactivé par défaut) permet à un téléphone de prendre la main sur le terminal d'un agent ; le terminal de la session affiche alors « Téléphone au clavier » avec « Reprendre la main ». Y renvoyer l'utilisateur pour lier un téléphone.

##### Projets (`projects`)

« Nouveau projet », modifier, supprimer ; « Dossiers mémorisés » (« Oublier ») ; « Laisser Ledge organiser » pour que Ledge propose des projets.

##### Rôles (`roles`)

Les rôles de cette machine (`~/.ledge/roles`) : des consignes qu'un agent reçoit quand on lui dit « prends un relecteur ». La liste montre « Partout » (les rôles généraux), puis chaque projet avec ses « Règles du projet » (ajoutées à tous les rôles lancés là) et ce qu'il ajoute à un rôle ; les « Anciens rôles » et les « Rôles supprimés » sont à part.

- Un rôle ouvert s'écrit directement dans la page : son nom, « Quand l'utiliser », ses consignes, et ses choix : l'outil (en imposer un demande de dire pourquoi), l'autonomie, le modèle de chaque outil.
- « Là où il change » mène aux consignes en plus d'un projet, ou en ajoute.
- « Enregistrer » garde la version précédente ; « Versions précédentes » permet d'y revenir. Quitter une page modifiée demande quoi faire. Un texte changé ailleurs entre-temps n'est jamais écrasé : on garde le sien ou on recharge l'autre.
- Le premier bouton de « Nouvelle session » choisit le rôle : la session reçoit ses consignes, ce que le projet y ajoute et les règles du projet. Un rôle qui impose ses outils grise les autres, avec la raison ; son autonomie est dite dans le menu de l'agent. Le nom du rôle est ensuite en bas de la page de la session.
- Un agent peut proposer un changement : « À valider » en tête de la liste, un point sur « Rôles » et une ligne dans la vue Tâches y mènent. La page montre la raison et les lignes avant et après ; « Refuser », « Modifier » ou « Accepter ». Rien n'est écrit sans « Accepter ».
- Un rôle, avec les textes d'un projet, tient en 5 000 caractères.

##### Notes (`notes`)

Les notes de l'utilisateur (`~/.ledge/context`) : chacune avec son titre, « quand la lire », « Plus lue » pour une ancienne note réservée au chat (les sessions ne la lisent pas), ses projets, sa date et le nombre de ses ajouts ; « ancienne » après 60 jours sans vérification ni modification, « À revoir » quand un signalement a été validé. « Ouvrir » affiche la note ; « Vérifiée aujourd'hui » met `checked` à la date du jour ; « Effacer le signalement » retire « À revoir » ; « Ouvrir le dossier » ouvre un terminal dans le dossier. Le texte d'une note se change dans son fichier.

##### Raccourcis clavier (`shortcuts`)

Les raccourcis valables partout dans Windows. Le raccourci qui rouvre la plus ancienne demande se change dans Réglages › Île.

##### À propos (`about`)

Les versions de Ledge Desktop et de chaque daemon, la dernière version publiée, « Mettre à jour ». La mise à jour met à jour les serveurs, puis le daemon WSL, puis l'application, sans couper les sessions. Ledge ne se met jamais à jour sans un clic.

### Fenêtres de dialogue

#### Palette (`search`)

S'ouvre par `Ctrl+K` ou le champ de la barre de titre. On y cherche une session ou un siège (`@`, archives comprises), une commande (`>` : nouvelle session, atelier, réglages, MR et PR, nouveau terminal, diviser, lancer un rig, vue Rig, section d'OpenRig, machine affichée, dispositions) ou un mot.

#### Raccourcis clavier (`shortcuts`)

S'ouvre par `?`. Liste complète des raccourcis.

#### Nouvelle session (`launch`)

S'ouvre par `Ctrl+N` dans Ledge, sauf dans un terminal (depuis une fenêtre détachée, la fenêtre principale passe devant), `N` hors d'un champ, `Ctrl+Alt+N` partout dans Windows, le + d'un groupe, « Nouvelle session » d'un groupe vide, le menu d'un projet ou la palette. `Ctrl+Entrée` lance, Échap ferme.
- **Premier message :** facultatif ; sans lui, la session démarre et attend.
- **Nom :** dans le titre, celui que Ledge donnera. Un clic ou `F2` le change.
- **Projet :** le bouton de gauche, avec la branche ; son menu montre les dossiers de chaque projet sur chaque machine, et « Nouveau projet ».
- **Agent :** le bouton de droite. Son menu montre Claude Code, Codex, Cursor Agent, Antigravity CLI et OMP, avec la limite d'usage de leur compte quand Ledge la lit, puis le modèle, l'effort et, pour OMP seulement, les permissions. Le bouton rappelle un modèle ou un effort choisi, et la limite quand elle dépasse le seuil d'alerte.
- **Lancer :** la flèche à côté choisit où ouvrir la session, dans le groupe actif ou à droite. Depuis l'Atelier, « Lancer » n'ouvre pas d'onglet : on y reste, la vue va au nouvel agent, et un clic sur lui ouvre son chat ; la flèche permet quand même d'ouvrir un onglet. Ce qui empêche le lancement est écrit à gauche du bouton.
- **Dictée :** le premier message a le micro et le raccourci du champ de réponse (voir Session › La dictée) ; Échap y annule la dictée sans fermer la fenêtre, et Entrée pendant l'écoute lance la session avec le texte final.

Y renvoyer l'utilisateur pour lancer lui-même une session avec des réglages précis.

#### Projet (`project`)

Crée (« Nouveau projet »), modifie ou supprime un projet. On y donne son nom, sa couleur, sa description et ses dossiers. Un projet a au moins un dossier : la section « Dossiers du projet » montre ceux qui sont retenus, puis le navigateur pour en ajouter ; enregistrer sans dossier est bloqué, et le formulaire dit quoi faire. Un projet enregistré sans dossier avant cette règle est marqué « Aucun dossier : à compléter » dans Réglages › Projets, avec « Ajouter un dossier » ; on peut toujours le supprimer. On l'ouvre aussi pour ranger une session dans un nouveau projet, ou pour vérifier un projet que Ledge a proposé.

#### Écrire à plusieurs sessions (`broadcast`)

S'ouvre par « Écrire à tout le projet… » dans le menu d'un projet, ou par « Écrire aux N sessions… » une fois plusieurs sessions choisies dans la vue Projets avec `Ctrl`+clic (`Échap` vide la sélection).
- **Champ :** le message. « Envoyer » l'écrit à chaque session lancée par Ledge et vivante, sur chaque machine où le projet ou la sélection a des sessions ; chacune le reçoit dans sa file, à la fin de son tour.
- Le compte rendu dit à qui il a été remis et qui l'a refusé, avec la raison ; une machine hors ligne, trop ancienne ou muette y est nommée.
- Ces entrées n'apparaissent que si le daemon local connaît l'envoi groupé ; une machine distante plus ancienne ne reçoit rien et est dite « version trop ancienne ».

Y renvoyer l'utilisateur pour donner la même consigne à toutes les sessions d'un projet ou à quelques-unes d'un coup.

#### Lancer un rig (`rigLaunch`)

S'ouvre par « Lancer un rig… » du menu d'OpenRig (vue Rigs) ou de la section « Topologie » quand la machine n'a encore aucun rig, sur la machine affichée, ou par la palette. Pour lancer une spec précise, « Lancer… » dans la section « Spécifications ». `Ctrl+Entrée` lance, `Échap` ferme.
- **Partir de :** un rig arrêté de la machine (relance, depuis son dernier snapshot ou à neuf), une spec de la bibliothèque, un rig vide (la spec `factory` avec un lead et un siège d'implémentation), ou « Composer avec l'operator » (le kernel doit tourner). Un rig en marche est grisé.
- **Champs :** nom, machine, dossier de travail, sièges par rôle, permissions (Spec, Auto, Standard, Ouvert, YOLO, Verrouillé) ; « Plus d'options » : harnais, modèle et permission par rôle, délégation, garder la spec, « Vérifier ». La commande `rig` exacte est affichée et suit les champs.
- « Lancer » ouvre la vue Rig du rig. Daemon arrêté : la fenêtre propose « Démarrer OpenRig ».
- **Avec l'operator :** un champ « Ce que tu veux » ; l'operator propose une équipe dans son fil, et rien ne démarre avant que l'utilisateur valide.

Y renvoyer l'utilisateur pour lancer ou relancer une équipe OpenRig avec des réglages précis (par exemple trois développeurs et trois relecteurs), sur n'importe quelle machine.

#### Signaler (`report`)

S'ouvre par le drapeau de la barre de titre (« Signaler un bug ou proposer une idée »). En haut, **Bug** ou **Idée**. Un bug : titre, ce qui s'est passé, ce qui était attendu, comment le reproduire (facultatif) ; une idée : titre, le besoin, le contexte, une proposition. « Joint au signalement » montre les versions de Ledge Desktop et du daemon, le système et l'outil de la session au premier plan ; chacun se retire d'un clic. Pour un bug, « Ajouter un extrait du journal du daemon » (décoché) montre les 50 dernières lignes telles qu'elles partiraient, relues pour retirer chemins personnels et jetons. Rien d'autre ne part. « Créer l'issue » (`Ctrl+Entrée`) la crée sur kl-ledge/ledge avec le `gh` connecté de la machine (label `bug` ou `enhancement`) ; un toast donne son numéro avec « Ouvrir ». Sans titre, rien ne part. `gh` absent ou refus de GitHub : « Ouvrir sur GitHub » ouvre la page préremplie, à valider là-bas. Ce qui est écrit est gardé jusqu'à l'envoi ou la fermeture de Ledge.

Un agent signale par `ledge report bug|feature "titre" "détail"` : rien n'est créé, une décision marquée « signalement » arrive dans la vue Tâches avec « Créer l'issue », « Modifier avant » (cette fenêtre, préremplie) et « Ignorer » ; l'agent apprend ce qu'il en est advenu.

Y renvoyer l'utilisateur pour signaler un bug de Ledge ou proposer une idée.

## Ledge mobile

Une application web pour le téléphone et la tablette. Trois onglets : « Agents » (l'accueil), « Atelier » et « OpenRig ». Sur le téléphone, ils sont en bas des premiers écrans ; ce qui s'ouvre depuis un onglet (un fil, une demande, un rig, les Réglages) prend toute la hauteur et porte son propre retour. Sur une tablette, ils forment un rail à gauche, avec « Réglages » à part, en bas ; Agents et OpenRig s'ouvrent en deux volets, la liste à gauche et ce qu'elle ouvre à droite. Sur le téléphone, les Réglages s'ouvrent par leur bouton en haut d'Agents. Ce bouton porte un point corail quand la passkey attend d'être mise à jour, quand une routine t'attend ou quand une routine a échoué ; son nom, lu par un lecteur d'écran, dit laquelle de ces raisons. L'application s'ouvre sur Agents, comme toute adresse inconnue et les anciennes `#/atoi`, `#/chat`, `#/prs`, `#/sessions/waiting` et `#/sessions/working`. Le badge d'Agents compte les agents qui t'attendent ; celui d'OpenRig, ses demandes ouvertes. Quand le PC ou le relais ne répond plus, un bandeau le dit en tête de chaque onglet, avec « Réessayer », et le dernier état connu reste affiché, sans action possible. Pour la lier :
1. Sur le PC, dans Réglages › Accès mobile, activer l'accès, choisir le relais et se connecter avec GitHub.
2. Sur le téléphone, ouvrir l'adresse du relais et se connecter avec le même compte.
3. Comparer le code affiché sur les deux appareils et approuver sur le PC.

Lier ou révoquer un téléphone se fait dans Ledge Desktop, et nulle part ailleurs : aucune commande `ledge` ne le fait. Sans Ledge Desktop, il n'y a pas d'accès mobile à activer.

Le relais peut être le tien : `ledge-relay launch` le lance sur ton serveur (voir `apps/relay/README.md`), et son adresse se saisit dans Réglages › Accès mobile.

### Agents (`sessions`)

L'accueil : les agents du PC, groupés par projet. Les agents OpenRig sont sous « OpenRig », « Équipes » ; un seul revient ici quand il t'attend, sous le nom de son rig (avec un PC qui n'envoie pas encore ses missions, ils y sont tous). En haut, un bandeau dit combien d'agents t'attendent ; le toucher ouvre le premier. Dans un projet viennent d'abord ceux qui t'attendent, puis ceux au travail, les disponibles et les terminés ; dans un même état, ton ordre est gardé. Chaque ligne donne le logo de l'outil, le nom, depuis quand, puis ce que l'agent attend de toi ou son dernier message, et ce qu'il fait (« Modification », « Lecture », « Commande »…). L'anneau du logo dit son état : corail pour une autorisation ou un plan, ambre pour une question (posée par l'outil, écrite en fin de message, ou une décision confiée à Ledge), bleu qui tourne au travail. « +2 » compte ses sous-agents au travail, une petite horloge marque une session qu'une routine réveille, et « Fermeture… » s'affiche pendant qu'elle se ferme depuis ce téléphone. Une décision dont la session n'est plus dans la liste (archivée, supprimée ou sur une autre machine) garde sa ligne tout en haut, hors projet ; la toucher ouvre sa question et le champ pour y répondre. « + » ouvre Nouvelle session.

Toucher une ligne ouvre le fil de la session ; un appui long ouvre ses actions : « Ouvrir le fil », « Ouvrir le terminal », puis celles de « Plus d'actions ». Un appui long puis un glissement la déplace parmi les sessions du même état, comme « Monter » et « Descendre » ; le nom d'un projet se déplace de même. Sur une tablette, la liste reste à gauche et le fil, ou une demande ouverte depuis sa notification, s'ouvre à droite ; une fois une demande décidée, la suivante s'ouvre, et au clavier Y autorise et N refuse.

### Routines (`routines`)

La ligne « Routines », dans les Réglages, dit combien de routines le PC garde ; une pastille rouge compte celles qui attendent ton accord ou dont le dernier tir a échoué. Elle ouvre l'écran Routines, d'où « Réglages » ramène : les routines en lecture seule, les récurrentes puis les uniques, chacune avec la session qu'elle réveille, ses heures et ses jours (« 1 semaine sur 2 » pour une routine toutes les deux semaines, « unique » pour une routine unique), son prochain tir et son dernier tir (« en retard » s'il est parti au réveil du PC, la raison s'il a échoué). « Lancer maintenant » (« Relancer » après un échec) et « Pause » / « Reprendre » agissent sur place. Les routines qui attendent ton accord sont en tête de l'écran : la demande d'activation montre sa consigne en entier ; « Activer » demande Face ID ou la vérification de l'appareil, « Refuser » non ; plusieurs routines uniques proposées ensemble se règlent d'un coup (« Activer les 3 » / « Refuser les 3 »), le tri une par une se fait sur le PC. Un tir qui n'a pas pu partir garde « Relancer » sur sa ligne. Créer ou modifier une routine se fait sur le PC, ou en le demandant à Ledge. Les sessions qu'une routine réveille portent une petite horloge dans la liste.

### Nouvelle session (`launch`)

« + », en haut d'Agents, lance un agent sur le PC. Il reprend les champs de Ledge Desktop :
- **Projet :** le projet et sa machine.
- **Où travailler :** les dossiers que le projet déclare sur ce PC. Un dossier absent ou d'une autre machine reste dans la liste, grisé, avec sa raison. Claude Code et OMP peuvent prendre plusieurs dossiers ; l'agent démarre dans le premier coché.
- **Agent** et **Modèle :** le modèle et l'effort. Pour OMP seulement, **Permissions** s'ajoute : Demander, Fichiers auto ou Auto.
- **Premier message :** avec trois idées pour commencer.

Le dernier choix d'agent, de modèle et d'effort est retenu pour chaque projet. Tant qu'il manque quelque chose, le bouton du bas dit quoi : la consigne, une machine en ligne, une version plus récente de Ledge sur le PC, ou des accords protégés sur cet appareil. Sinon, il lance avec Face ID ou la vérification de l'appareil. Un refus le dit au-dessus du bouton, avec le formulaire encore rempli. « Fermer » garde le brouillon. Une fois l'agent lancé, l'écran passe au fil de la nouvelle session.

### OpenRig (`rigs`)

Les missions confiées aux agents OpenRig, comme sur l'ordinateur, en quatre colonnes : « À toi » (ce qui attend une réponse de toi), « En attente », « En cours » et « Livré ». Sur un téléphone, les colonnes sont des onglets avec leur nombre ; sur une tablette, elles sont côte à côte, deux par deux quand elle est debout. Chaque carte dit ce qu'elle est (« Question », « Autorisation », « Sans activité »…), depuis quand, son titre et un fait ; la toucher ouvre la mission. Une demande qu'aucune mission ne porte est aussi dans « À toi ». « Missions | Équipes » passe d'une vue à l'autre. « + » ouvre « Nouvelle demande » : ce que tu veux obtenir, et Ledge choisit l'agent qui s'en occupe. OpenRig arrêté ou qui ne répond pas : les dernières missions connues restent affichées, grisées, avec « Démarrer OpenRig » s'il est arrêté ; hors ligne aussi.

Un PC qui n'envoie pas encore ses missions garde l'écran d'avant : en tête, le bloc « Demandes » (ce que les rigs, Max et l'opérateur te demandent, les plus urgentes d'abord, chacune avec sa carte ; « Replier » le replie, une nouvelle demande le rouvre), puis le daemon et le kernel, puis les rigs, ceux qui tournent d'abord, chacun avec sa pastille (en marche, démarrage, partiel, arrêté) et ce qui t'y attend. OpenRig arrêté : « Démarrer OpenRig », avec ses deux choix de démarrage. Aucun rig : « Parler à Max ». Un PC qui ne transmet pas encore ses rigs : l'onglet le dit, sous les demandes.

### Mission (`mission`)

Une mission, ouverte depuis le tableau : sur toute la hauteur d'un téléphone, dans un panneau à droite du tableau sur une tablette (« Échap » ou la croix le ferme). En haut, ce qu'elle attend de toi : une question à la fois (« Question 1 sur 3 »), ses choix, le conseillé marqué, et « Répondre autrement… ». Chaque réponse sauf « Vu » se confirme avec Face ID ou le code de l'appareil ; une autorisation s'accorde une fois ou se refuse. Un refus du mode auto, ou une autorisation affichée par l'agent, se règle dans sa session. En dessous, quatre onglets : « Activité » (ce qui se fait en ce moment, les nouvelles, les comptes rendus à déplier, ta demande initiale), « Tâches » (à toi, en cours, en attente, terminées ; en toucher une montre son texte et la session de son agent), « Agents » (toucher un agent ouvre sa session, « Retour » ramène à cet onglet) et « Livrables » (ses maquettes, à ouvrir sur place, et ses preuves). En bas, tu écris à l'agent de ton choix parmi ceux de la mission ; une mission livrée propose « Relancer la mission ». « Peut-être envoyé : vérifie avant de renvoyer. » dit que tes mots sont peut-être arrivés ; « Renvoyer quand même » les envoie une seconde fois. Une lecture incomplète et un compte rendu coupé sont signalés.

### Équipes (`teams`)

Les agents OpenRig par rig, à côté des missions : le coordinateur d'abord, puis chaque rig avec ses agents, ceux qui t'attendent en premier. Toucher un agent ouvre sa session (dans un panneau sur une tablette). Sous chaque rig, « Entretien du rig » se déplie : ses permissions, sa dernière sauvegarde, « Redémarrer », « Arrêter le rig », et « Topologie, file et sièges » pour sa vue complète. En bas, « OpenRig sur ce PC » mène au daemon, au kernel et à Max.

### Rig (`rig`)

Un rig : ses sièges, ses permissions et son dernier snapshot en tuiles, le siège qui attend (« Voir »), la topologie par pod (toucher un siège ouvre sa fiche : harnais, contexte, travail, liens, « Ouvrir sa session », « Réglages du siège »), puis la file OpenRig de ce rig (une ligne se déplie, en lecture seule ; les lignes closes sont repliées). En bas : « Sièges » (un siège de plus ou de moins par rôle), « Redémarrer », « Arrêter » ; un rig arrêté propose « Démarrer », depuis le dernier snapshot ou à neuf. « ⋯ » : prendre un snapshot, les snapshots, les permissions, « Actualiser ». Arrêter, redémarrer, retirer un siège, YOLO, « Spec » et un changement de harnais demandent Face ID (ou la vérification de l'appareil). Sur tablette, les actions passent dans l'en-tête du volet et la vue se met sur deux colonnes, avec « Sièges par rôle » et les snapshots ; toucher un siège ouvre sa session, un appui long ou un clic droit ouvre sa fiche (un siège dont Ledge ne suit pas la session ouvre sa fiche). Un bloc qui n'a pas pu être lu le dit à sa place, avec « Réessayer » ; un rig qui n'existe plus sur le PC le dit sur tout l'écran.

### Kernel (`kernel`)

Le rig d'OpenRig lui-même : sa topologie (Max, l'advisor, le queue worker), le dernier mot de Max et « Parler à Max », les rigs pilotés (leurs sièges et leur niveau de permissions), le routage de la file (les 20 derniers mouvements, tous les rigs, le plus récent en haut). Plus bas, « Redémarrer » et « Arrêter » le kernel, puis le daemon avec ses deux choix de démarrage gardés sur ce téléphone (« relancer les rigs qui tournaient », « Démarrer sans le kernel ») et ses propres « Redémarrer » et « Arrêter ». Ces arrêts et redémarrages demandent Face ID. « ⋯ » : « Actualiser », « Redémarrer le kernel », « Arrêter le kernel ». Sur tablette, l'objectif en cours de Max s'affiche en fil.

### Max (`max`)

Les objectifs donnés à Max, l'opérateur du kernel, le plus récent en haut, avec leur état ; le champ du bas en envoie un nouveau. Un objectif s'ouvre en fil : ton texte, sa trace, la proposition d'équipe ou la question de Max (qui se répondent dans OpenRig ; « Voir la demande » l'ouvre), et le champ pour lui écrire sur cet objectif. Une demande qui n'est pas partie le dit, avec « Renvoyer » quand c'est sans risque ; le champ garde alors ton texte.

### Atelier (`atelier`)

La carte de tous les agents du PC, chaque projet dans son cadre, puis les rigs. En haut, combien sont au travail, t'attendent ou sont disponibles. Leur état se lit comme dans « Agents », mais les agents OpenRig sont tous comptés ici, alors que l'accueil n'en montre que ceux qui t'attendent. Chaque agent est un rond avec son nom et ce qu'il fait, ou « T'attend » ; « +2 » compte ses sous-agents au travail. Un nom long passe sur deux lignes, et garde toujours sa fin. Un nouvel agent prend une place libre, les autres ne bougent pas.

Un trait relie deux agents qui s'écrivent ou se confient des tâches ; il porte le nombre de messages du jour et, en bleu, celui des tâches ouvertes. Deux agents de projets différents sont listés sous la carte, dans « Entre projets ». Un PC plus ancien n'envoie pas ces liens : la carte montre alors les agents seuls.

- **Toucher un agent** ouvre son chat : en plein écran sur un téléphone, où « Retour » rend la carte là où elle était ; à côté de la carte sur une tablette, avec « Plein écran » et ×. Quand la place manque, « Plein écran » puis les maquettes passent dans « Plus d'actions ». Une demande ouverte là se décide par ses boutons : au clavier, Y et N n'y agissent pas, « Plein écran » les retrouve. Un appui long ouvre ses actions.
- **Toucher un trait** ouvre l'échange des deux agents, dans une feuille sur un téléphone, à côté de la carte sur une tablette. « Messages » les donne du plus récent au plus ancien, un long message se déplie avec « Tout lire ». « Tâches » les range en cours, en attente et terminées ; une tâche ouverte donne sa demande, son résultat, son historique et le chat de chacun des deux.

### Fil d'une session (`thread`)

Le chat avec un agent et le champ pour lui écrire. Il s'ouvre au début du dernier message de l'agent, ou sur la question qui attend, et n'en bouge pas quand la suite arrive ; une demande plus bas est signalée par la pastille « Demande en bas ». Passer au terminal puis revenir retrouve l'endroit où on en était.

- **L'en-tête** donne le nom et, dessous, l'état en une ligne : « T'attend », « Au travail » ou « Disponible », et depuis quand. À droite, le nombre de maquettes de l'agent quand il en a, et « Plus d'actions » (« ⋯ »).
- **Le texte de l'agent** se lit sans bulle ; tes messages et ceux des autres agents sont des bulles, ces derniers avec le nom de leur auteur et coupés s'ils sont longs (« Lire la suite »). Une tâche, une routine, une MR ou une PR, une relève est une carte.
- **Les actions** qui se suivent tiennent en une ligne, « 4 actions » ; un toucher la déplie. Ce que l'agent fait en ce moment est tout en bas du fil.
- **La demande en attente** arrive au pied du fil : elle se décide sur place, avec « Toujours » quand l'agent le propose. Sur une tablette, au clavier, Y autorise et N refuse.
- **Une décision confiée à Ledge** (`ledge task give ledge`) ou une proposition de note prend la place du champ, une à la fois, la plus ancienne d'abord (« 1 sur 2 ») : la décision se répond par écrit, « Envoyer ma réponse » demande Face ID ou la vérification de l'appareil, puis « Réponse envoyée à … » ; la proposition garde Ajouter, Modifier, Refuser. Sans passkey, « Ouvrir les Réglages ». Une session terminée garde ce pied au-dessus de « Session terminée ». Sa notification ouvre ce fil.
- **Le champ du message** dit le modèle de l'agent, son effort et le contexte qui lui reste. Toucher le modèle le change (quand Ledge a lancé la session) ; toucher le contexte en donne le détail. Un contexte presque plein, ou un changement de modèle qui attend la fin du tour, s'écrit au-dessus.
- **« Plus d'actions »** montre d'abord ce qu'il faut savoir de la session (le contexte utilisé, la branche ou le dossier, le projet, la limite de l'outil), puis le terminal, « Modèle et effort », « Interrompre », « Écrire au groupe » (aux sessions vivantes du même projet ou du même rig) et « Fermer », en rouge, qui demande la vérification de l'appareil. Une action qui ne se fait pas d'ici reste visible, grisée, et dit pourquoi. Le contexte ne s'affiche au-dessus du champ que passé « Contexte max ».
- **Une session terminée** garde son fil lisible. À la place du champ, « Session terminée » et « Reprendre », qui relance l'agent sur cette conversation après la vérification de l'appareil. Une session fermée de force le dit : son dernier tour peut manquer.
- **Une session démarrée hors de Ledge** se lit seulement : le champ dit « Réponds dans le terminal ».

### Maquettes

Les maquettes d'un agent s'ouvrent dans l'application, sur le téléphone comme sur la tablette. Quand il attend ta réponse, celles qu'il a écrites sont en vignettes sous son dernier message ; le bouton des maquettes, en haut du chat, ouvre la liste : « De cette session », puis « Du projet ». Celles d'une mission sont dans ses « Livrables » et au-dessus de sa question.

Une maquette ouverte est la vraie page : elle défile et ses boutons répondent, en « Largeur téléphone » ou « Largeur ordinateur » ; une capture se voit en « Ajuster » ou « Agrandir ». Le champ du bas écrit à l'agent sans la quitter, et l'envoi ramène au chat. Elle arrive par le lien chiffré et s'ouvre à part : elle ne peut lire ni l'application ni tes données, ses liens vers une autre page ne mènent nulle part et ce que tu y saisis n'est pas gardé. Au-delà de 8 Mo avec ses images, elle s'ouvre sur le PC. Un PC plus ancien ne les envoie pas.

### Terminal (`terminal`)

Le terminal d'un agent, en direct et en couleurs, à la taille du PC. En haut, « Fil » ramène au chat. Le bandeau donne le projet, l'état (« Lecture seule · en direct », « Au clavier ») et la taille du PC. « Affichage », dans « Plus d'actions », passe de « Lisible » (suit le curseur) à « Ajusté » (toute la largeur) ; on pince pour zoomer. « Interrompre » est dans « Plus d'actions ». « Prendre la main » (passkey de l'appareil, et le réglage « Taper dans les terminaux depuis le téléphone » activé sur le PC) ouvre le clavier avec une rangée de touches : Échap, Tab, Ctrl et Alt collants, flèches, ↵, ^C, Coller et « Ligne » pour la dictée, que « Taper ↵ » envoie. Quand une autorisation attend et que l'écran montre son choix numéroté, des touches en ambre (« 1 Oui », « 2 Toujours », « 3 Non ») tapent son chiffre. La main est rendue après 5 minutes sans frappe, au bout de 30 minutes, ou dès que l'appli passe en arrière-plan ; la dernière minute est décomptée dans le bandeau. Sans ce réglage, le terminal reste en lecture seule.

### Demande (`request`)

Une demande seule : autorisation, question, plan ou modifications. On l'approuve, la refuse ou y répond. Les notifications et les liens partagés ouvrent cet écran.

### Demande d'un rig (`ask`)

Une demande OpenRig en entier, ouverte depuis sa notification, le tableau des missions ou une ligne des Demandes sur tablette (« Retour » mène à OpenRig) : qui la pose, son texte complet, sa source et « Détails », puis la réponse (une option, « Répondre autrement… », « Répondre… » pour une ligne en attente de toi, ou « Vu » pour une nouvelle). Toute réponse sauf « Vu » se confirme avec Face ID ou le code de l'appareil ; sans accords protégés sur cet appareil, on y répond sur le PC.

### Réglages (`connection`)

S'ouvre depuis son bouton en haut d'Agents, ou depuis « Réglages » en bas du rail sur tablette. C'est une liste de six parties, chacune avec sa valeur du moment ; toucher une ligne ouvre sa page. Sur une tablette, la liste reste à gauche et la page s'ouvre à droite. Une partie que le PC ne sait pas fournir n'est pas dans la liste. En tête, « Mettre à jour ta passkey » tant que la passkey de l'appareil date d'avant la reconnexion sans code ; « Plus tard » la retire pour de bon sur cet appareil, la ligne « Reconnexion sans code » la garde.
- **Usage :** les limites de chaque outil (5 h et semaine, le mois pour Cursor) avec l'heure où elles reprennent, une limite atteinte dite en tête ; un point ambre sur la ligne tant qu'une limite est proche ou atteinte. Dessous, « Contexte max », le seuil partagé avec le PC, comme Réglages › Général sur le desktop.
- **Notifications :** l'interrupteur de cet appareil ; une fois activées, « Décision à prendre » se coupe, et « Pause » (1 h, 4 h, demain 8 h) les suspend toutes. Les questions et les demandes d'accord préviennent toujours, sauf pendant une pause.
- **Apparence :** le thème, la langue (Français ou English ; français par défaut, appliquée tout de suite) et « Réduire les animations », propres à cet appareil.
- **Projets :** la liste dans son ordre, chaque projet avec sa couleur et ses agents. Toucher un projet l'ouvre : nom, couleur, « Dossiers… » et « Supprimer le projet… » avec la passkey de l'appareil (ses agents, ses dossiers et ses règles vont sans projet ou vers un autre projet). « Changer l'ordre » montre les flèches qui montent ou descendent un projet, « Terminé » les retire. « Nouveau projet » demande son premier dossier : un récent du PC ou « Parcourir… », confirmé par la passkey. « Dossiers… » liste les dossiers du projet (« Retirer », sauf pour le dernier : un projet garde au moins un dossier) ; « Ajouter un dossier » parcourt les dossiers du PC, ses dossiers récents en tête, et ajoute celui affiché avec la passkey de l'appareil. Les dossiers d'un serveur et les règles de rangement se règlent sur le desktop.
- **Routines :** ouvre l'écran Routines ; une pastille rouge compte celles qui attendent ton accord ou ont échoué. La ligne n'apparaît que si le PC garde des routines.
- **Connexion et sécurité :** « Cet appareil » (son nom et « Renommer », « Protéger les accords », « Reconnexion sans code ») ; « Le PC » (son état, sa version, sa mise à jour quand il a du retard, « Redémarrer le daemon ») ; « Réglé sur le PC », en lecture seule : l'accès mobile, les appareils liés, « Taper dans les terminaux », les machines et les règles de rangement ne se changent que dans Ledge Desktop › Réglages, car un appareil ne peut pas élargir ses propres droits ; « Détails techniques » (le compte, le serveur, la version de l'application, les empreintes). « Se déconnecter », en bas, demande confirmation.

### Écrans qui s'affichent d'eux-mêmes

Ces écrans ne sont pas des adresses : l'application les montre d'elle-même, selon l'état de la liaison avec le PC.
- **Connexion GitHub :** quand le téléphone n'est pas lié, « Continuer avec GitHub », puis la comparaison du code avec le PC.
- **Clé changée :** si la clé du PC a changé, « Refaire la liaison » ou « Se déconnecter ».
- **Nouvelle version :** quand une nouvelle version de l'application mobile est prête, « Mettre à jour » ou « Plus tard ».

## Où renvoyer l'utilisateur

| Il veut… | Écran |
|---|---|
| répondre à un agent, voir ses modifications | Session et Modifications (desktop), Demande ou Fil (mobile) |
| voir ce qui l'attend | les badges de la barre d'activité : Projets (sessions), Rigs (demandes d'OpenRig), Tâches (décisions) (desktop) ; les badges des onglets Agents et OpenRig, le bandeau d'Agents (mobile) |
| lancer une session lui-même | Nouvelle session (`Ctrl+N`, `N`, `Ctrl+Alt+N`) |
| créer, modifier ou supprimer un projet, lui ajouter un dossier | Réglages › Projets (desktop ou mobile), ou le menu d'un projet dans la vue Projets ; les dossiers d'un serveur sur le desktop |
| choisir les notifications d'un téléphone, les mettre en pause | Réglages (mobile) › Notifications |
| renommer, archiver, supprimer une session, passer le relais | Session › « Gérer la session », ou `ledge rename`, `ledge archive`, `ledge delete` |
| trancher une décision, suivre une tâche | la vue Tâches (`Ctrl+/`) (desktop), le fil de la session (mobile), `ledge decide` |
| demander un travail à OpenRig, suivre une mission, répondre à un agent d'un rig, lire un compte rendu | page OpenRig, « Missions » (desktop), onglet OpenRig (mobile) |
| ouvrir la maquette d'un agent | la session ou la mission (desktop) ; le chat de l'agent ou les « Livrables » de la mission (mobile) |
| suivre une MR ou une PR, la faire corriger, la fusionner | onglets MR et PR, et MR ou PR (desktop) |
| démarrer, arrêter, lancer ou régler un rig OpenRig | vue Rigs, vue Rig, page OpenRig (Topologie), Lancer un rig |
| voir, copier, vérifier ou lancer une spec, lire un rôle | page OpenRig › « Spécifications » |
| mettre OpenRig à jour, sauvegarder sa base ou revenir en arrière | page OpenRig › Infrastructure, « Mises à jour et sauvegardes » |
| ajouter un serveur | Réglages › Machines |
| lier un téléphone, ou révoquer un appareil lié | Ledge Desktop, Réglages › Accès mobile (aucune commande `ledge` ne le fait) |
| changer l'agent proposé au lancement | Réglages › Général › Agent par défaut |
| régler l'île, les notifications, les sons | Réglages › Île, Notifications, Sons |
| mettre Ledge à jour | Réglages › À propos |
| programmer une consigne à heures fixes dans une session | `ledge routine add` (voir « Les routines ») |
| faire donner les nouvelles issues GitHub d'un dépôt à une équipe | `ledge issues add` (voir « La surveillance des issues ») |
| donner du contexte durable à Ledge | une note dans `~/.ledge/context/` (une session peut la proposer : `ledge brain propose`) |
| voir et vérifier ses notes | Réglages › Notes |
