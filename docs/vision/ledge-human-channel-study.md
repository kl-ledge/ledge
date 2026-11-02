# Étude — Ledge, canal humain d'OpenRig

Auteur : dev-back@ledge-dev, 2026-11-02. Ligne : `qitem-20261102192549-975ad327dde7cc49` (parente
`qitem-20261102184941-115ffa1225d02164`). Vision : `docs/vision/ledge-human-operator.md`, maquette
`docs/mockups/ledge-human-operator.html` (A+B).

Lecture seule. Sources : `rig … --help` (OpenRig 0.7.7 installé), code du daemon OpenRig installé
(`@openrig/cli/daemon/dist`), sondes HTTP en lecture (`GET`) sur le daemon local (port 7433), code Ledge
(`packages/ledge/src/daemon/openrig*.ts`, `packages/protocol/src/openrig.ts`, `packages/fleet/src/fleet.ts`).
Rien n'a été écrit dans OpenRig : ni ligne, ni registre humain, ni config Slack.

## En bref

OpenRig a déjà tout ce qu'il faut pour qu'un client local soit le canal humain : un **flux d'événements**
pour voir arriver les demandes, une **vue « attention »** qui les liste déjà classées, et un **verbe
`answer`** qui enregistre la réponse sur la ligne, crée la ligne-réponse vers le siège demandeur et le
**réveille**. C'est exactement ce que fait la TUI d'OpenRig. Ledge peut faire pareil **sans rien changer à
OpenRig**. Le seul vrai manque est côté livraison : un humain ne peut être relié qu'à Slack, d'où le bruit
décrit au point 3.

## État constaté

- Une seule personne enregistrée : `ledge` (« Ledge »), adresse `ledge@external`, personne par défaut
  (`rig gateway default` → `only-person`). Classe de livraison `D`.
- Sa liaison principale est Slack `ledge-decoy` (secrets `/tmp/ledge-decoy-slack.env`), d'où l'état
  `not-ready` (« bot token or channel missing »). Le connecteur Slack est **déjà désactivé**
  (`rig slack status` : `enabled: false`, sans token).
- L'unique ligne humaine passée (`qitem-20261031180254-c8cdaff27bf1836a`, une question à boutons de test) a
  été close par `ledge@external` via `mission-control:approve`, avec `deliveryOutcome: never-posted`.
- Le daemon Ledge parle aujourd'hui à OpenRig uniquement via la CLI `rig` (`execFile`, sans shell). Aucun code
  « humain » n'existe sur `main`.

## 1. Voir les lignes adressées à l'humain

Une demande à l'humain est une ligne dont `destinationSession` est l'adresse d'une personne enregistrée
(`ledge@external`), avec `humanIntent` `decision` (par défaut) ou `update`, et éventuellement
`humanQuestions` (1 à 4 questions, 2 à 4 options, dont une `recommended`). Une ligne peut aussi être
**parquée sur l'humain** (`state: blocked`, `blockedOn: ledge@external`, avec `summary` et `evidenceRef`).

Trois moyens de lecture, du meilleur au secours :

| Moyen | Ce qu'il donne | Usage proposé |
|---|---|---|
| `GET /api/attention` | Les demandes humaines ouvertes **et** les lignes parquées sur l'humain, déjà classées (`isCurrentHumanAsk`), avec la perspective (`actingAs: ledge@external, authority: primary-user`) et l'état Slack de chaque ligne. `?item=queue:<id>` donne le détail d'une ligne. | Source de la liste « À toi ». |
| `GET /api/events` (SSE) | Tous les événements du bus, avec `id` = `seq` ; `Last-Event-ID` rejoue ce qui a été manqué, `?replay=0` démarre à l'instant. Événements utiles : `queue.created` (porte `destinationSession`), `queue.updated`, `queue.handed_off`, `mission_control.action_executed`. | Le **déclencheur** : à chaque événement de file qui touche une personne, on relit `/api/attention`. Pas de sondage serré. |
| `rig queue list -A --destination ledge@external --full --json` | La même information brute, via la CLI. | Secours si l'HTTP n'est pas joignable, et sondage lent de sûreté (par exemple toutes les 60 s). |

Le port vient déjà de `rig status --json` (`daemon.port`, ici 7433), que Ledge lit pour son état OpenRig.
Les lectures n'ont pas de jeton.

Une ligne `--alert` arrive avec le niveau `ALERT` : Ledge peut la distinguer, pour l'île ou une notification
Windows.

## 2. Répondre pour que le siège demandeur soit réveillé

**`POST /api/mission-control/action`**, le chemin même de la TUI d'OpenRig. Le corps contient `verb`,
`qitemId`, `authority: "primary-user"`, et **sans** en-tête `X-OpenRig-Session` (la provenance est alors
enregistrée `claimed:v1`, comme pour la TUI).

| Cas | Verbe et champs | Effet dans OpenRig |
|---|---|---|
| Question à boutons | `answer` + `questionId` + `optionId`, une fois par question | Chaque choix s'inscrit dans `humanAnswers`. Une réponse partielle laisse la ligne ouverte (`outcome: recorded`, avec la liste des questions restantes). À la dernière question : une ligne-réponse est créée **vers `sourceSession`** (tag `human-answer`, `inboundReplyTo`, texte lisible et JSON des réponses), **le siège est réveillé**, et la demande est close. |
| Réponse libre | `answer` + `decision: "<texte>"` | Même chemin. Le texte se range sous la première question restée sans réponse. |
| Ligne parquée sur l'humain | `resolve` + `decision` (ou `rig queue resolve <id> --decision …`) | La ligne passe de `blocked` à `in-progress` et son propriétaire est réveillé avec la décision. |
| Nouvelle (`update`) | `answer` est refusé (`answer_not_recorded`) ; « Vu » = `approve` | La ligne est close (`done`/`no-follow-on`), sans ligne-réponse. |
| Refus, renvoi | `deny` + `reason` ; `route` + `destinationSession` | Close `denied`, ou close et recréée chez le destinataire. |

Les erreurs ont un code stable, que Ledge relaiera tel quel : `qitem_not_found` (404),
`qitem_already_terminal` (409, déjà répondu ailleurs), `answer_not_closed` (409), `answer_not_recorded` /
`decision_required` (400).

Le verbe est **idempotent** : une réponse déjà rendue renvoie « déjà répondu » sans créer de seconde
ligne-réponse ni de second réveil. Un renvoi après une coupure est donc sûr.

Écriture et jeton : aucun jeton Mission Control n'est configuré (`rig config --json` n'a rien), et un daemon
en boucle locale sans jeton n'en demande pas. Le daemon Ledge et OpenRig tournent sur la même machine WSL :
Ledge écrit donc en local. Si un jeton est posé un jour, il faudra le passer en `Authorization: Bearer`.

Pourquoi l'HTTP plutôt que la CLI : il n'existe **pas** de commande `rig` pour `answer`. `rig queue resolve`
ne couvre que les lignes parquées, et `rig queue update` ne crée ni ligne-réponse ni réveil.

Trace : chaque acte est enregistré dans `mission_control_actions`, avec l'auteur `ledge@external`. Le champ
`auditNotes` est libre. Quand Ledge décidera seul (direction B), il y mettra `{ by: "ledge", source: … }`, et
la source sera aussi recopiée dans `decision` pour que le siège la lise.

## 3. Slack

Ce que fait OpenRig d'une demande quand Slack est absent : `answer` et l'affichage n'en dépendent pas. En
revanche, une demande « due » à Slack et jamais postée devient `never-posted` après 2 minutes. Le balayage
des lignes bloquées (`queue-stuck-sweep`) produit alors un constat `undelivered-human-notice` **adressé au
siège demandeur**. C'est du bruit pour les équipes, pas une panne.

Quand une demande est « due » à Slack, selon l'abonnement Slack de la personne :

- `every-ask` (le défaut actuel) : toutes les décisions sont `ALERT`, donc toutes sont dues.
- `urgent-only` : seules les décisions créées avec `--alert` le sont. Les autres sont `RECORD` : rien n'est dû,
  et elles attendent dans la TUI, c'est-à-dire Ledge.
- Les nouvelles (`update`) sont `NOTICE`, ce qui reste au-dessus du seuil de publication par défaut (`NOTICE`).

Recommandation, **à faire valider par l'utilisateur**, car ce sont des écritures OpenRig :

1. **Garder** la personne `ledge`. Elle est l'adresse que visent les sièges et la personne par défaut. La
   supprimer ferait de `ledge@external` une destination inconnue.
2. **Laisser Slack désactivé**. C'est déjà le cas, rien à faire.
3. Optionnel : `rig gateway human set ledge slack-subscription urgent-only`. Cela coupe le bruit pour les
   décisions ordinaires.
4. Optionnel : `rig slack setup --minimum-level-that-posts ALERT`. Cela coupe aussi le bruit des nouvelles.
   Le plafond étant `ALERT`, les demandes `--alert` restent dues : leur bruit ne peut pas être coupé sans
   OpenRig (point 4).
5. Plus tard, si l'utilisateur veut : renommer la personne (son nom à lui plutôt que « Ledge »), puisque les
   réponses sont signées « Answered by ledge@external ».

## 4. Ce qui manque côté OpenRig (rien n'est bloquant)

- **Pas de liaison humaine autre que Slack.** Le registre force `kind: slack`, et la disponibilité n'a de
  sens que pour Slack. Un humain servi par un client local est donc toujours `not-ready`, et toute demande due
  finit en `never-posted`. À demander à OpenRig : une liaison « client local » (par exemple `kind: app`),
  servie par lecture de `/api/attention`, avec un accusé de remise que le client écrit, et un état « prêt »
  tant que le client est connecté.
- **Pas d'accusé « montré à l'humain »** qu'un client pourrait poser sur une ligne. Ce manque est lié au
  précédent.
- **`answer` n'a pas de commande CLI** (seulement l'HTTP). C'est un confort, pas un manque pour Ledge.
- Le flux `/api/mission-control/sse` ne porte que `mission_control.*` : c'est `/api/events` qu'il faut
  suivre. Ce n'est pas un manque, juste à savoir.

Aucune de ces demandes n'est nécessaire pour livrer les lots 1 et 2.

## 5. Découpage en lots back

| Lot | Contenu | Dépend de |
|---|---|---|
| **B1 — Lire** | `openrigHuman.ts` dans le daemon Ledge : suivi de `/api/events` (reprise par `Last-Event-ID`, reconnexion), relecture de `/api/attention` sur tout événement de file touchant une personne, sondage de sûreté à 60 s, secours CLI. Mise en forme en `HumanAsk` (id, siège demandeur, rig, intention, alerte, résumé, corps, preuve, questions et réponses déjà données, parquée ou adressée, date). Protocole : `openrig.asks` (requête → `openrig.askList`) et `openrig.asksChanged` (poussé à tous les fronts). Tests sur un faux serveur HTTP. | — |
| **B2 — Répondre** | Protocole `openrig.answer` {`qitemId`, `kind`: `choice` (questionId, optionId) \| `words` (decision) \| `seen` \| `deny` (reason) \| `resolve` (decision)} → `openrig.answered` {ok, outcome `recorded`\|`answered`\|`already`, questions restantes, id de la ligne-réponse, erreur avec son code OpenRig}. Le daemon appelle `/api/mission-control/action` avec `authority: primary-user`, sans en-tête de siège. Les `auditNotes` sont prévues pour B. Tests du verbe et de chaque erreur. | B1 |
| **B3 — Flotte, relais, mobile** | Ajout des nouveaux types au routage `openrig.*` de `packages/fleet/src/fleet.ts` (ligne 447 : par `machineId`, avec les réponses « offline » / « outdated »), et passage dans le relais chiffré pour le mobile. | B1, B2 |
| **B4 — Slack** | Aucun code. Les réglages du point 3, appliqués par l'utilisateur (ou sur son accord explicite). Puis une **sonde réelle** : un siège crée une décision à boutons vers `ledge@external`, Ledge répond, et on vérifie la ligne-réponse et le réveil du siège. Cette sonde écrit dans la file : elle demande aussi l'accord. | B2 |
| **B5 — Ledge décide seul (B)** | Le réglage par sujet, conservé dans le daemon. Une décision automatique est d'abord mise en attente (délai, « Annuler »), puis passe par le même `openrig.answer`, avec sa source dans `decision` et dans `auditNotes`. | B2 + maquette du réglage |
| **(OpenRig)** | La demande du point 4, à porter à l'équipe OpenRig si l'utilisateur le veut. | — |

Contrat front : B1 et B2 définissent des messages que `dev-front` consommera pour « À toi ». Le contrat lui
sera décrit avant qu'il en dépende. Le côté écran suit la maquette validée.

## Non vérifié

- Le réveil réel du siège après `answer` a été lu dans le code (`createHumanAnswer`, réveil par défaut), pas
  observé : la sonde de B4 le prouvera.
- Que les nouvelles (`NOTICE`) produisent bien un constat `never-posted` quand Slack est désactivé : déduit du
  code, non observé.
