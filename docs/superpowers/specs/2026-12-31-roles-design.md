# Rôles : des consignes réutilisables pour les agents lancés à la volée

Date : 2026-12-31. État : **à valider par l'utilisateur**. Maquette : `docs/mockups/roles/ledge-roles.html`.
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
  (table du § 3.1 de la spec d'octobre, à revérifier sur les versions actuelles). `demander` passe toujours une option explicite, pour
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
  raison et l'empreinte de la version de départ. Trois en attente au plus par session. Un texte qui ressemble à un secret est refusé.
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

### 5.5 Écrans (voir la maquette)

- **Réglages › Rôles**, entre « Projets » et « Notes » : liste, portée « Partout » ou un projet, éditeur, versions précédentes.
  Il montre les rôles de cette machine, et le dit.
- **Tâches** : la proposition est une ligne ; l'avant/après s'ouvre dans un onglet, car le panneau est trop étroit.
- **Nouvelle session** : une ligne « Rôle », « Aucun » par défaut. Les outils non permis sont grisés avec la raison. La liste vient de
  la machine choisie ; une machine dont Ledge est trop ancien n'a pas cette ligne.
- **Téléphone** : la proposition dans le fil de la session, en une colonne. « Accepter » demande la vérification de l'appareil, comme
  pour une note.
- Français et anglais, clair et sombre.

Le mot « rôle » existe déjà dans OpenRig › Spécifications et dans le filtre des MR et PR : ces écrans ne changent pas.

## 6. Lots

1. **Rôles utilisables** : fichiers, `ledge role list|show`, `ledge start`, transmission aux cinq outils, rôle dans `ledge who`.
2. **Amélioration** : `ledge role propose`, validation dans Tâches, historique.
3. **Desktop** : Réglages › Rôles et la ligne de « Nouvelle session ».
4. **Téléphone** : validation.

Chaque lot se livre seul. Après le premier, les rôles s'écrivent à la main et les agents s'en servent déjà.

## 7. Tests

- Lecture : en-tête, complément, rôle propre à un projet, complément orphelin, fichier illisible, ancien fichier, taille totale, suppression.
- Choix de l'outil : les trois cas, chaque refus, outil absent. Aucun chemin ne change d'outil sans le dire.
- Autonomie : option passée par outil, refus, gardée à la reprise même si le rôle a changé.
- Transmission : rôle disparu, réponse trop longue, ordre des textes, relecture après modification, pour chaque outil ; un essai réel par outil installé.
- Proposition : accepter, modifier, refuser, fichier changé entre-temps, secret, quatrième proposition, retour en arrière.
- Desktop et téléphone : les états de la maquette dans les deux thèmes, au clavier aussi.

## 8. Laissé au constructeur

Noms des messages du protocole, découpage des modules, calcul des différences (celui de Ledge s'il convient), textes anglais.
