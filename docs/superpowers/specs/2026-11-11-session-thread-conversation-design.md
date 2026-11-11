# Le fil de session en discussion (issue #258)

**Maquette validée :** `docs/mockups/ledge-thread-ux.html` (reprise de `docs/thread-ux-mockup`, 6797245a), validée par le
propriétaire le 2026-11-10.
**Issue :** #258. **Cible :** l'onglet de session de l'IDE Desktop, vue « Fil » (`SessionPage` → `Thread`).

## 1. Point de départ

Le Desktop a déjà un fil. `SessionPage` monte `Thread.tsx`, qui dessine un **rail** : chaque élément est une ligne
`nœud · contenu · heure`, les échanges passés se replient en une ligne (`OPEN_TURNS`), les actions consécutives forment un
`ActionGroup` (repli à partir de 6). La demande en attente est épinglée au-dessus de la saisie (`Reply` → `PendingCard`).
La liste de tâches est un bandeau en tête du fil (`TodoBar`). Un sous-agent s'ouvre sur sa propre page.

Le modèle se garde tel quel : `exchanges()` (`session/exchanges.ts`) découpe déjà le fil en échanges, et chaque échange en
segments (`tools`, `say`, `decision`, `helper`, `sent`, `rigOut`, `plan`). Un segment `tools` correspond exactement à la
« rafale » de la maquette : les outils qui se suivent, jusqu'au prochain texte, à la prochaine décision ou au prochain
sous-agent.

Le protocole (`packages/protocol/src/thread.ts`) n'a ni raisonnement, ni compaction, ni interruption, ni tokens ou coût
par échange. Une session n'a qu'**une** demande en attente (`Session.pending`). « Toujours » n'a qu'**une** portée par
harnais (`alwaysScope`, `decisions.ts`), et le refus avec un mot existe déjà (`session.decide` + `note`, selon
`DECISION_OFFERS[tool].note`).

## 2. Découpage

| Lot | Contenu | Touche |
|---|---|---|
| **1. La conversation** | Le rendu de la maquette, avec les données d'aujourd'hui | `apps/desktop` |
| **2. Ce qui manque au fil** | Raisonnement, compaction, interruption, tokens et coût par échange, relecture du transcript au fil de l'eau | `protocol`, `packages/ledge`, `apps/desktop` |
| **3. Le direct** | La ligne d'activité (« Réfléchit », « Rédige », durée, tokens) tirée du pane tmux, éphémère ; plusieurs demandes en attente ; choix de la portée de « toujours » | `protocol`, `packages/ledge`, `apps/desktop` |
| **4. La saisie** | `@fichier`, `/commande`, file d'attente, `⇧Tab`, `↑`, `Échap` pour interrompre, jauge de contexte dans la saisie | `apps/desktop` (+ daemon pour la file) |

Une PR par lot, chaque lot tiré d'`origin/main`. Le lot 1 a un plan détaillé
(`docs/superpowers/plans/2026-11-11-thread-conversation-lot-1.md`). Les plans des lots 2 à 4 s'écrivent au début de
chacun, sur le code d'alors : le daemon bouge vite et ces lots dépendent de sondes, voir §5.

## 3. Lot 1 : la conversation

### 3.1 Ce qui change à l'écran

- **Échange.** La consigne en bulle à droite avec son heure. Une seule fois par échange, le nom de l'agent à gauche (son
  bot, son nom), puis tout ce qu'il a fait, sans rail, sans nœud et sans numéro de tour.
- **Rafale.** Un segment `tools` devient une ligne repliée : « 12 fichiers lus · 3 recherches », « 2 fichiers modifiés ·
  1 commande », et « · 1 échec » en rouge s'il y en a. Une rafale d'une seule action montre directement sa ligne. Un clic
  (ou `⏎` / `Espace`) l'ouvre sur ses lignes d'outils. Une ligne d'outil s'ouvre à son tour : diff unifié, avec un bouton
  « Côte à côte » ; sortie shell, coupée à 12 lignes avec « … N lignes masquées · tout voir » ; résultats de recherche.
  **Un échec ne se déplie pas tout seul** (issue, « Hors maquette »). Une rafale où une action tourne affiche en tête un
  spinner, le verbe, la cible et « · N ».
- **Texte de l'agent.** Un bloc par `message` ou `reply`, en Markdown (le `Say` actuel, cartes de documents comprises).
- **Décision.** Une permission décidée s'affiche à droite, sur une ligne : « ✓ Shell · autorisé une fois · PC · 14:07 »,
  « ✓ … · toujours autorisé cette session », « ✗ … · refusé », « ■ … · demande annulée » (`byClose`), « répondu dans le
  terminal » (`unknown`). `by` donne qui a répondu.
- **Demande de permission dans le fil.** Une demande `permission` ou `diff` n'est plus épinglée dans `Reply` : elle
  devient une carte à la fin du dernier échange. La carte montre la commande ou le diff, le contexte (dossier), la source
  si un sous-agent la pose, et quatre actions : « Une fois » `Y`, « Toujours cette session ▾ » `A`, « Refuser » `N`,
  « Refuser avec un mot… » `C`. Au-dessus de la saisie, un bandeau « Décision en attente · Voir » ramène à la carte.
- **Sous-agent.** Pendant qu'il travaille, une carte vivante : son type, « en cours », sa tâche, l'action en cours,
  « N actions », « Ouvrir le fil ». Une fois fini, une ligne repliable avec son rapport. « Ouvrir le fil » ouvre son fil
  dans le **panneau latéral** (nouvel onglet `helper` de `SidePane`), et non plus sur sa page.
- **Tâches.** `TodoBar` passe au-dessus de la saisie (« Tâches 3/6 · en cours : « … » », repliable avec `T`). Dans le
  fil, chaque mise à jour de la liste laisse une trace discrète : « ☑ X · ▶ Y ».
- **Pied d'échange.** Sous un échange terminé : les fichiers modifiés (liens), `+a −d`, la durée. Les tokens et le coût
  arrivent au lot 2.
- **Direct.** Le défilement suit la fin tant qu'on y est. Si on remonte, un bouton « ↓ Direct · N nouveaux » apparaît
  (il remplace l'actuel « Dernier message »).
- **Clavier du fil.** `J` / `K` : élément suivant ou précédent. `⏎` / `Espace` : déplier. `[` / `]` : ton message
  précédent ou suivant. `G` / `Fin` : retour au direct. `Ctrl O` : déplier toute l'activité de l'échange. `/` ou `I` :
  aller à la saisie. `Y` / `A` / `N` / `C` : répondre à la demande.
- Thèmes clair et sombre, largeur colonne et large, avec les jetons du DS du Desktop et non les couleurs de la maquette.

### 3.2 Écarts avec la maquette (à valider par le propriétaire avant le lot 1)

Ce que la maquette montre et que les données d'aujourd'hui ne permettent pas, et ce que le fil actuel montre et que la
maquette ignore. Recommandation pour chacun :

1. **Éléments absents de la maquette** : messages entre agents (`sent`, `received`), blocs OpenRig, plans
   (`ExitPlanMode`), notifications de tâche, objectif `[synapse-obs]`, avis inter-sessions, marqueur « non lu », captures
   du navigateur. *Reco :* garder leurs cartes actuelles, posées dans la colonne de l'agent, sans nœud de rail.
2. **Questions et plans en attente** : la maquette ne montre que des permissions. *Reco :* ils restent épinglés au-dessus
   de la saisie (`PendingCard`) ; seules les permissions et les diffs passent dans le fil.
3. **Portée de « toujours »** : la maquette propose plusieurs portées, mais le daemon n'en connaît qu'une par harnais.
   *Reco :* au lot 1, le menu ▾ n'a qu'une entrée, la portée du harnais (« Ne plus demander pour : ce projet » /
   « les éditions » / « la session »), et il est absent quand le harnais n'offre pas « toujours ». Le vrai choix vient au
   lot 3.
4. **Plusieurs demandes numérotées** (« 1/2 ») : une seule demande à la fois aujourd'hui. *Reco :* lot 3.
5. **« ⟲ point de contrôle »** dans le pied d'échange : l'issue range le retour en arrière dans « à décider plus tard ».
   *Reco :* pas de bouton.
6. **Repli des échanges anciens** (`OPEN_TURNS`) : dans la maquette, un vieil échange garde sa consigne, une ligne
   d'activité et son texte. *Reco :* supprimer le repli par échange, puisque l'activité est déjà repliée.
7. **`J` / `K`** servent aujourd'hui à parcourir les fichiers modifiés quand le panneau montre un diff. *Reco :* ce
   comportement est gardé quand un diff est ouvert à côté ; sinon `J` / `K` parcourent le fil.
8. **Ligne « Raisonnement · N s »** et **ligne d'activité en direct** : rien au lot 1, faute de données. Le
   `WaitLine` actuel reste en attendant le lot 3.

## 4. Lots 2 à 4 : ce qu'ils doivent livrer

**Lot 2, ce qui manque au fil.**
- Protocole : nouveaux items `reasoning` (`durationMs`, sans contenu), `compaction` (`before`, `after` en tokens),
  `interrupt` ; `usage` sur l'item de fin d'échange (`inputTokens`, `outputTokens`, `costUsd` optionnels).
- Daemon : les lire dans les transcripts de Claude Code et de Codex (Cursor : ce qu'il donne). Relire le transcript dès
  qu'il change (watch du fichier, avec un délai court), et plus seulement sur un hook.
- Desktop : « Raisonnement · N s » dans la rafale, séparateur « ⇣ Contexte compacté · 148 k → 31 k · 13:58 » (les
  échanges d'avant en `faded`), « ■ Interrompu après 1 min 12 · ce qui était fait reste fait », tokens et coût dans le
  pied d'échange et en tête de session.

**Lot 3, le direct.**
- Daemon : extraire du pane tmux que le poller capture déjà le libellé d'activité, la durée et les tokens, et l'envoyer
  dans un message éphémère `session.activity`, non journalisé. Côté téléphone, une clé de regroupement dans la file
  d'envoi.
- Daemon : plusieurs demandes en attente par session (`pending` devient une liste) et les portées de « toujours » que le
  harnais accepte.
- Desktop : la ligne d'activité dans le fil (avec trois points) et au-dessus de la saisie (« Rédige · 1 min 04 ·
  3,1 k tok · Échap ») ; les cartes numérotées, le bandeau « 2 décisions en attente ».

**Lot 4, la saisie.**
- `@fichier` (les fichiers du dépôt de la session, par le daemon), `/commande` (celles du harnais), file d'attente des
  messages envoyés pendant le travail (envoyés à la fin du tour, modifiables et retirables), mode `⇧Tab`, rappel des
  prompts `↑`, `Échap` qui interrompt (ferme d'abord un menu), bouton « Arrêter ⎋ » pendant le travail, jauge de
  contexte dans la saisie.

## 5. Non établi (à sonder au début du lot concerné)

- Lot 2 : les champs exacts du raisonnement et de la compaction dans les transcripts Claude Code et Codex ; ce que Cursor
  écrit.
- Lot 3 : la forme de la ligne d'activité dans les TUI de Claude Code, de Codex et de Cursor (regex par harnais) ;
  `codex app-server` comme source alternative ; plusieurs demandes simultanées côté hooks.
- Lot 4 : le mode `⇧Tab` sur chaque harnais (la touche envoyée au pane) ; la liste des commandes `/` par harnais.

## 6. Hors périmètre (issue, « à décider plus tard »)

Recherche dans le fil, sommaire, retour en arrière et branches, états limites (boucle, coupure, reprise depuis le
terminal, sortie énorme), texte en continu d'OMP. Le téléphone n'est pas concerné.
