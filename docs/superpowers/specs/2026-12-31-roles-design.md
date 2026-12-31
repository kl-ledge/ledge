# Rôles, réglages par familles et « Nouvelle session »

Date : 2026-12-31. État : **approuvé par l'utilisateur le 31 décembre**. Écrans validés par l'utilisateur le 31 décembre
dans `docs/mockups/roles/refonte.html` : réglages, rôles « B », « Nouvelle session ». `ledge-roles.html` ne sert plus que pour l'avant/après
d'une proposition et le téléphone.
Les points marqués *choix* sont des décisions de Ledge, que l'utilisateur peut corriger.

## 1. Pourquoi

Un agent peut déjà en lancer d'autres, mais il réécrit tout à chaque fois. Le 31 décembre, Pim a lancé trois agents sur Berth avec
des consignes presque identiques : les règles de Berth et de l'équipe étaient recopiées, le métier tenait en une à trois phrases.
Hors du code, c'est pareil : un agent qui envoie des messages Teams doit recevoir la signature de l'utilisateur à chaque lancement.

L'utilisateur veut composer des équipes au besoin, sans équipe figée, à partir de rôles écrits une fois.

Ledge a eu des rôles du 26 octobre au 2 novembre (`2026-10-25-roles-teams-operator-design.md`), retirés avec les équipes (c6081334).
Ce document ne reprend ni les équipes, ni l'adressage par `@rôle`, ni l'opérateur.

## 2. Décidé par l'utilisateur

- Un rôle vaut partout. Les règles d'un projet sont écrites à part. Ledge assemble rôle, projet et mission.
- Tout est dans `~/.ledge`, privé, selon la structure du § 5.1.
- Un rôle tourne sur tous les outils, sauf s'il impose les siens.
- Le Messager Teams envoie directement, sans montrer le message avant.
- Un agent peut améliorer un rôle ; rien n'est écrit sans la validation de l'utilisateur.
- Les Réglages sont rangés par familles, comme dans Hold, avec des barres de défilement plus discrètes.
- Les rôles restent dans les Réglages, une page par rôle (proposition B ; la C, hors des Réglages, n'est pas retenue).
- « Nouvelle session » devient compacte, et Ctrl+N l'ouvre.
- Le bouton « Nouveau projet » quitte l'en-tête de la sidebar : on cliquait dessus en voulant ouvrir une session.

## 3. Buts et limites

Buts
- « Prends un relecteur » suffit pour qu'un agent lance le bon rôle, sur le bon outil.
- Une règle de projet ou une signature n'est écrite qu'à un endroit.
- Un rôle s'améliore avec l'usage, avec un avant/après lisible et un retour en arrière.

Hors périmètre
- Modèles d'équipe : l'agent leader compose. OpenRig garde ses équipes et ses propres rôles, sans lien avec ceux-ci.
- Synchronisation entre machines : chaque machine a ses rôles.
- Création de worktree au lancement.
- Vérification qu'un connecteur existe : Ledge se fie au rôle.
- Choix d'un rôle au lancement depuis le téléphone, qui sert seulement à valider les propositions.

Ce qui serait un échec
- Un outil changé en silence, ou un rôle lancé sans ses consignes sans que personne le sache.
- Une modification de rôle qui en écrase une autre.
- Une signature ou une règle privée dans un dépôt.

## 4. Approches

1. **Tout dans `~/.ledge`. Retenue par l'utilisateur.** Privé, identique sur toutes les branches, valable pour un projet à plusieurs
   dépôts. Ni partagé, ni présent sur les autres machines.
2. Dans chaque dépôt. Versionné et partagé, mais une règle privée peut finir sur un GitHub public et le contenu varie selon la branche.
3. Les deux, le dépôt complétant `~/.ledge`. Le plus souple, mais on ne sait plus d'où vient une consigne.

Pour transmettre le texte à l'agent, on utilise le hook `SessionStart` qui donne déjà son identité à la session
(`identityContext`, `cli/hook.ts`). L'autre voie, `--append-system-prompt` de Claude Code, est écartée : elle est propre à un outil et,
d'après son aide, le texte est enregistré au premier message, donc une reprise garderait l'ancien rôle.

## 5. Conception

### 5.1 Les fichiers

```
~/.ledge/
├─ roles/
│  ├─ relecteur.md
│  └─ .historique/relecteur/2026-12-31T14-32-05Z.md
└─ projets/<id du projet>/
   ├─ instructions.md
   └─ roles/relecteur.md
```

```markdown
---
label: Messager Teams
quand: envoyer un message Teams en mon nom
outils: [codex]
raison: besoin du connecteur Teams
autonomie: auto
modeles: { codex: <modèle>, claude: <modèle> }
---
Écris en français, sur un ton direct. …
```

- L'identifiant est le nom du fichier : minuscules, chiffres et tirets, 40 caractères au plus.
- `label` et `quand` sont obligatoires. `outils` (`claude`, `codex`, `cursor`, `agy`, `omp`) est facultatif ; s'il est présent,
  `raison` est obligatoire.
- `autonomie` : `demander`, `modifs` ou `auto`. Absente, l'outil garde son réglage. Elle devient l'option de permission de l'outil
  (table du § 3.1 de la spec d'octobre, à revérifier sur les versions actuelles). `demander` passe toujours une option explicite (`--permission-mode manual` pour Claude Code), pour
  qu'un réglage personnel plus large ne s'applique pas à sa place. Un niveau que l'outil ne sait pas appliquer fait **refuser** le
  lancement, avec les niveaux possibles (*choix*). C'est le cas de `demander` sur Antigravity : Ledge n'y remet jamais une session en
  mode demande (`agyResumeModeArgs`, `spawn.ts`).
- `<id du projet>` est celui de `projects.json`. Une session sans projet ne reçoit que le rôle.
- **Complément** (*choix*) : `projets/<id>/roles/<rôle>.md` s'ajoute au rôle général de même nom. Les champs présents dans son
  en-tête remplacent ceux du rôle général. Sans rôle général de ce nom, et avec `label` et `quand`, c'est un rôle
  propre au projet, proposé seulement là ; sans eux, c'est un complément orphelin, montré comme une erreur.
- **Machine** (*choix*) : les règles et compléments valent pour les sessions de la machine où ils sont écrits. Un projet qui a aussi un
  dossier sur un serveur SSH y suit les fichiers et le `projects.json` de ce serveur. Réglages › Rôles et « Nouvelle session » le
  disent, et la réponse du lancement nomme les textes donnés (« rôle seul, aucune règle de projet sur cette machine »).
- Un fichier illisible reste dans la liste avec son erreur et ne peut pas être lancé.
- **Taille** (*choix*) : rôle, complément et règles du projet font 5 000 caractères au plus **ensemble**. Claude Code coupe la réponse
  d'un hook au-delà de 10 000 caractères, et l'identité, les tâches, les routines et les notes y sont déjà. L'éditeur montre le total
  et refuse d'enregistrer au-delà ; le lancement refuse aussi, pour un fichier modifié à la main. Si la réponse entière dépasse quand
  même la limite de l'outil, la liste des rôles puis l'index des notes se réduisent à leur commande. Le rôle n'est jamais coupé.
- **Anciens fichiers** (*choix*) : ceux qui n'ont pas `quand` (les cinq d'octobre) sont montrés sous « Anciens rôles » et ne sont pas
  proposés aux agents. « Les relire » les ouvre dans l'éditeur de rôle ; les enregistrer les reprend.

### 5.2 Lancer

```
ledge role list [--json]
ledge role show <rôle>
ledge start <rôle> [--tool <outil>] [--model <m>] [--name <nom>] [--cwd <dossier>] -- "<mission>"
```

`--tool` et non `--outil`, comme dans `ledge routine` (*choix*). `ledge start` passe par le `session.launch` du daemon, qui reçoit
`role`. Il rend la main tout de suite et imprime le nom, le rôle, l'outil et le dossier : un agent peut enchaîner les lancements.

Choix de l'outil, fait par le daemon pour que la CLI et Desktop suivent la même règle :
1. Outil demandé : pris s'il est permis par le rôle et installé, sinon refus avec la raison (« Messager Teams ne tourne que sur Codex
   (besoin du connecteur Teams). »).
2. Rien demandé, rôle avec `outils` : le premier de la liste qui est installé. Aucun : refus qui les nomme.
3. Rien demandé, rôle libre : l'agent par défaut, puis l'outil de la session qui lance, puis Claude Code ; la réponse dit lequel.
   Ce réglage reste à Desktop (`desktop.tool`), qui en envoie une copie au daemon local, et seulement s'il a vraiment été choisi :
   `loadTool()` rend `claude` même quand rien ne l'a été. Un serveur SSH ne reçoit pas cette copie (*choix*).

Modèle : `--model`, sinon `modeles` pour cet outil, sinon le défaut de l'outil.

La session garde `role` et `roleLabel`, montrés par `ledge who` (et `--json`) et sur sa page dans Desktop. Une reprise garde le rôle.
Une session qui prend la relève d'une autre aussi (*choix*).

L'autonomie est notée sur la session au lancement, et c'est elle qui sert à la reprise, au changement de modèle et à la relève, que
`respawn` et `handover.ts` ne transmettent pas aujourd'hui (*choix*). Accepter une proposition n'élargit donc jamais les droits d'une
session existante. De même, `outils` n'est vérifié qu'au lancement.

### 5.3 Ce que reçoit l'agent

À chaque `SessionStart`, après son identité, dans cet ordre : le rôle, son complément, les règles du projet. Puis la mission, comme
premier message. Le texte dit que les règles du projet priment sur le rôle, et la mission sur les deux. Les fichiers sont relus à
chaque fois : une modification vaut pour les prochains lancements et pour une session vidée, compactée ou reprise.

Les règles du projet ne vont qu'aux sessions qui ont un rôle (*choix*) : les autres ne changent pas de comportement.

L'agent apprend aussi comment proposer une correction (§ 5.4), et quand : une correction de l'utilisateur qui vaudra la prochaine fois.

Toutes les sessions lancées par Ledge, avec ou sans rôle, reçoivent la liste des rôles de leur projet : identifiant, `quand`, outils
imposés, et la commande `ledge start`. Vingt au plus ; au-delà, `ledge role list`.

Selon l'outil :
- Claude Code, Codex et Antigravity : le hook actuel.
- OMP : `--append-system-prompt` au démarrage du processus, présent dans son aide ; son comportement en mode `rpc-ui` est à vérifier.
  Exception acceptée (*choix*) : une session OMP vidée garde le même processus, donc l'ancienne version du rôle, jusqu'à sa reprise.
- Cursor Agent : le hook ne transmet pas de texte aujourd'hui. À défaut de mieux, le rôle précède la mission dans le premier message.
  Avec un rôle, la liste des rôles l'accompagne ; sans rôle, Cursor ne la reçoit pas : son premier message est celui de l'utilisateur, intact.
  À vérifier avec le vrai Cursor : sur ce PC, `cursor-agent` ouvre actuellement Grok.
- Le daemon garde pour chaque session le dernier texte donné. Si le rôle a disparu ou ne se lit plus, la session reçoit cette copie et
  une ligne qui le dit : une faute de frappe n'arrête pas les agents en cours. Sans copie, l'agent doit s'arrêter et le dire.

### 5.4 Améliorer un rôle

```
ledge role propose <rôle> --file <chemin> --why "<raison>" [--project <id>] [--new]
```

Le fichier contient le texte entier proposé, en-tête compris. `--project` vise le complément, `--new` crée un rôle. Les règles d'un
projet se proposent avec `ledge role propose --instructions --project <id> …`.

- La proposition est une décision pour l'utilisateur dans `tasks.json`, comme celles des notes (`brain`), avec le texte proposé, la
  raison et l'empreinte de la version de départ. Trois en attente au plus par session. Un texte qui ressemble à un secret est refusé, comme un
  caractère de contrôle ou invisible, dans le texte ou la raison : l'utilisateur doit voir tout ce qu'il accepte.
- La proposition reste ouverte quand la session qui l'a faite se ferme (*choix*) : son texte est complet, et un relecteur se ferme souvent
  juste après. Elle survit au redémarrage du daemon, son auteur fermé n'est pas réveillé par la réponse, et elle compte dans les trois en
  attente de toutes les sessions.
- « Accepter » : si l'empreinte est toujours celle du fichier, Ledge copie l'ancienne version dans `.historique`, puis écrit la
  nouvelle. Sinon rien n'est écrit : la proposition est comparée à la version actuelle et l'utilisateur décide à nouveau.
- « Modifier » ouvre le texte proposé ; ce qui est enregistré est la version de l'utilisateur.
- « Refuser » n'écrit rien. L'agent apprend la réponse dans tous les cas.
- Un changement de l'en-tête (outils, autonomie, modèle) est montré au-dessus du texte, en mots. Une autonomie plus large est signalée.
- L'historique garde les 20 dernières versions de chaque fichier, avec leur auteur. Revenir à l'une d'elles crée une nouvelle version.
- Un enregistrement fait dans Desktop suit le même chemin, sans la décision.
- **Supprimer** (*choix*) demande confirmation et nomme les compléments, qui partent avec le rôle. Tout va dans `.historique`, d'où il
  peut revenir. Les propositions en attente sur ce rôle sont closes, et leur auteur l'apprend.

**Limite.** Cette validation est une règle donnée aux agents, pas un verrou : une session qui a un shell peut écrire dans
`~/.ledge/roles` sans passer par Ledge, comme pour les notes.

### 5.5 Réglages par familles

- Général seul en tête ; **Affichage** (Apparence, Espace de travail, Île) ; **Alertes** (Notifications, Sons) ; **Agents** (Projets,
  Rôles, Notes, OpenRig) ; **Appareils** (Machines, Accès mobile) ; **Saisie** (Dictée, Raccourcis clavier) ; **Ledge** (À propos).
- Chaque groupe de réglages est un bloc avec son titre au-dessus, un réglage par ligne, la commande à droite. Page centrée, 820 px au plus.
  Une liste ou un éditeur prend toute la largeur. Sous 1040 px, la commande passe sous son libellé (*choix*, seuil de Hold).
- « Chercher un réglage » filtre rubriques et réglages, sans tenir compte des accents ni de la casse, et compte les résultats.
- Aucun réglage n'est retiré, renommé ni remis à zéro. La maquette n'en montre que l'essentiel : la page reprend tous ceux d'aujourd'hui,
  avec leurs textes, leurs états, leurs pastilles d'alerte et leurs liens directs (`settings`, `section`).
- **Barres de défilement** : invisibles au repos, fines au survol ou au clavier dans la zone. Le défilement
  à la molette et au clavier ne change pas. Appliqué à toute l'application, sauf aux terminaux (*choix*).

### 5.6 Rôles

- **Réglages › Rôles** : « À valider » s'il y a des propositions, puis « Partout », puis un bloc par projet avec ses règles et ses compléments.
  La page montre les rôles de cette machine, et le dit.
- **Page d'un rôle** : nom et « quand l'utiliser » s'écrivent en place ; outil, autonomie et modèle tiennent sur une ligne ; le texte
  dessous ; « Là où il change » liste les projets qui le complètent ; « Versions précédentes » et « Supprimer » en bas. « Enregistrer »
  n'apparaît qu'après un changement ; quitter une page modifiée demande quoi en faire (*choix*).
- **Proposition d'un agent** : en haut de la page du rôle, avec la raison et l'avant/après. « Modifier » s'ajoute à « Refuser » et
  « Accepter » de la maquette (§ 5.4). La ligne dans Tâches ouvre cette page.
- **Téléphone** : la proposition dans le fil de la session, en une colonne. « Accepter » demande la vérification de l'appareil, comme
  pour une note. Une proposition dont la session est archivée ou supprimée se traite sur le PC (*choix*) : son fil n'est plus sur le
  téléphone, qui ne la compte alors dans aucune pastille.

### 5.7 Nouvelle session

- Le message d'abord. Il devient facultatif, comme dans la maquette validée (aujourd'hui il est obligatoire) : sans lui, l'agent attend. Dessous, trois boutons : rôle, projet (avec sa branche), agent.
- Le menu de l'agent contient les limites d'usage, le modèle, l'effort et, pour OMP, les permissions. Le modèle garde sa recherche
  actuelle. Une limite à 80 % ou plus se voit sur le bouton.
- « Lancer dans le groupe actif » ou « à droite » est dans la flèche de « Lancer ». Le choix par projet reste retenu.
- Un rôle qui impose ses outils sélectionne le premier installé et grise les autres, avec la raison. La liste des rôles vient de la
  machine choisie ; une machine dont Ledge est trop ancien n'a pas ce bouton. L'autonomie du rôle s'affiche dans le menu de l'agent.
- Nom modifiable dans le titre (F2), dictée, erreurs (nom pris, machine hors ligne, agent absent, Ledge trop ancien) : comme aujourd'hui.
- **Ctrl+N** ouvre la fenêtre partout, même depuis un champ. Dans un terminal, la touche reste au shell (*choix*, la règle de Ledge pour
  toutes ses touches). « N » seul reste.

Les écrans sont en français et en anglais, en clair et en sombre. Le mot « rôle » existe déjà dans OpenRig › Spécifications et dans le
filtre des MR et PR : ces écrans ne changent pas.

La refonte de la vue Projets de la sidebar est un travail à part, confié à la session Sidebar (`docs/sidebar-projets`).

## 6. Lots

0. **Petits gestes** : Ctrl+N et le bouton « Nouveau projet » retiré. Fait sur la branche `feat/new-session-ctrl-n`.
1. **Rôles utilisables** : fichiers, `ledge role list|show`, `ledge start`, transmission aux cinq outils, rôle dans `ledge who`.
2. **Amélioration** : `ledge role propose`, validation dans Tâches, historique.
3. **Réglages par familles** et barres de défilement. Ne dépend d'aucun autre lot, peut passer en premier.
4. **« Nouvelle session » compacte**, sans le rôle si le lot 1 n'est pas livré.
5. **Rôles dans Desktop** : Réglages › Rôles et le bouton « Rôle ». Après les lots 1 à 4.
6. **Téléphone** : validation.

Chaque lot se livre seul. Après le lot 1, les rôles s'écrivent à la main et les agents s'en servent déjà.

## 7. Tests

- Lecture : en-tête, complément, rôle propre à un projet, complément orphelin, fichier illisible, ancien fichier, taille totale, suppression.
- Choix de l'outil : les trois cas, chaque refus, outil absent. Aucun chemin ne change d'outil sans le dire.
- Autonomie : option passée par outil, refus, gardée à la reprise même si le rôle a changé.
- Transmission : rôle disparu, réponse trop longue, ordre des textes, relecture après modification, pour chaque outil ; un essai réel par outil installé.
- Proposition : accepter, modifier, refuser, fichier changé entre-temps, secret, quatrième proposition, retour en arrière.
- Réglages : chaque réglage actuel est présent et garde sa valeur ; liens directs, recherche, pastilles.
- « Nouvelle session » : tout ce que la fenêtre actuelle sait lancer, avec les mêmes erreurs.
- Desktop et téléphone : les états de la maquette dans les deux thèmes, au clavier aussi.

## 8. Laissé au constructeur

Noms des messages du protocole, découpage des modules, calcul des différences (celui de Ledge s'il convient), textes anglais.
