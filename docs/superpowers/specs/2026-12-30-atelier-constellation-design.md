# L'Atelier en constellation

Date : 30 décembre 2026. Statut : approuvé par le propriétaire le 30 décembre 2026.

Code lu sur `kl/main` à 43ac07922. « Décidé » = dit ou validé par le propriétaire. « Choix de l'auteur » = proposition à corriger au besoin.

## 1. Pourquoi

L'Atelier d'aujourd'hui assoit les agents autour d'une table par projet. On y voit qui est là, mal qui parle à qui, et lire une conversation oblige à quitter la vue.

Le propriétaire veut, d'un coup d'œil : quels agents sont actifs, comment ils communiquent, et ouvrir leur chat sans quitter l'Atelier.

**Réussi si** : avec une vraie équipe de neuf agents et près de 300 messages dans la journée, on voit en quelques secondes qui travaille, qui l'attend et qui vient de parler à qui, puis on lit et on répond sans changer d'onglet.

## 2. Ce qu'on fait, ce qu'on ne fait pas

**Buts (décidés)**
- Un tableau zoomable et déplaçable, comme aujourd'hui.
- Les agents en constellation, reliés par leurs échanges.
- Un seul chat à la fois, dans une popup à côté de son agent, qui s'ouvre et se ferme d'un clic. Le chat existant, avec Fil et Terminal.
- Les logos des providers à la place des bots.
- Les packs s'appliquent toujours (essayé avec « Pandas roux »).
- Utilisable en plein écran.

**Hors sujet**
- L'avancement des tâches (décidé) : les agents ne tiennent pas de liste d'étapes de façon fiable.
- L'Atelier du téléphone et de l'iPad, et la vue d'ensemble de `ledge tui` : inchangés (choix de l'auteur). `packages/ui/src/atelier` sert à l'iPad et n'est donc ni modifié ni supprimé.
- La relecture de la journée : voir §9.

**À éviter**
- Un tableau où tous les traits crient à la fois.
- Une popup qui cache les agents dont on suit l'échange.
- Un second chat, écrit à part, qui divergerait du vrai.
- Un agent qui attend une réponse mais semble « Disponible ».

## 3. Approches étudiées

| Approche | Pour | Contre |
|---|---|---|
| Colonnes par projet qui se resserrent autour d'un chat latéral | Rien n'est jamais caché | Le tableau bouge à chaque ouverture ; écartée par le propriétaire |
| Grille d'agents par projet, popup | Simple, régulier | Avec une vraie équipe, les traits se croisent partout et la hiérarchie disparaît |
| **Constellation, popup** (choisie) | Le centre et les traits montrent l'équipe telle qu'elle parle | Placement à calculer ; il faut les liens, que l'app ne reçoit pas encore |

Côté code : nouvelle scène dans `apps/desktop/src/atelier/`, à la place des salles et des tables. On ne garde pas les deux vues au choix (choix de l'auteur) : deux Ateliers à entretenir pour un seul usage.

## 4. Le tableau

**Projets.** Une zone par projet ayant au moins un agent, avec sa couleur, son nom et « N au travail ». Le plus peuplé en premier, les autres à sa droite. « Projets | Rigs », le filtre de projet, la mise en pause et « Détacher » restent dans la barre. « Sans projet » devient une zone comme les autres, en dernier.

**Placement dans une zone**
- Jusqu'à trois agents : une rangée.
- À partir de quatre : au centre, celui qui a le plus d'échanges ; les autres sur une ellipse, voisins de ceux avec qui ils parlent le plus.
- L'ellipse grandit avec le nombre d'agents, pour que deux étiquettes ne se touchent jamais.
- Le placement est stable : il ne se recalcule que si un agent arrive ou part, jamais à cause d'un message. Un nouvel agent prend une place libre sans déplacer les autres quand c'est possible.
- Une zone se déplace en la tirant par son titre ; sa position est gardée sur la machine. « Ajuster » recadre sans défaire ce rangement.

**Relèves.** Deux cas gardent la place et additionnent les échanges du jour (choix de l'auteur) :
- la relève lancée par Ledge, qui change de nom : on suit le lien `relieves` / `handover.to`, et la place porte le nouveau nom ;
- une session du même nom, dans le même projet, lancée après la fermeture de la précédente : c'est ainsi que les équipes réelles remplacent un agent.

**Agent.** Un cercle avec le logo du provider, son nom, sa tâche, puis ce qu'il fait.

| État | Rendu |
|---|---|
| Au travail | grand, un arc bleu tourne |
| Vous attend | grand, cercle et étiquette « Votre accord » (rouge) ou « Une question » (jaune) |
| Disponible | petit, grisé, « Disponible depuis 12 min » |
| En erreur, hors ligne | les couleurs et mots actuels de l'Atelier |

La tâche est celle confiée en cours, sinon le sujet de la session. L'état ne se lit jamais par la couleur seule. Une session fermée quitte le tableau, comme aujourd'hui.

**Sous-agents.** Quand « Afficher les sous-agents » est actif : de petits satellites près de leur parent, sans trait. Un clic ouvre leur fil dans la popup.

**Ledge.** Son coin et sa bulle restent en haut à gauche, avec les demandes d'OpenRig.

**Zoom.** Limites, pas et touches actuels (30 à 250 %, Ctrl + molette, pincement, `+`, `−`, `0`, Espace pour déplacer, double-clic pour cadrer un projet). En dessous d'environ 62 %, les lignes de détail disparaissent ; noms et étiquettes d'attente restent lisibles à toute échelle.

## 5. Les échanges

**Traits.** Un trait par paire d'agents affichés qui se sont parlé aujourd'hui, y compris entre deux projets ou entre un projet et un rig. Entre deux zones, le trait est direct : il ne contourne rien (choix de l'auteur).
- Échange dans les dix dernières minutes : trait net et nombre de messages du jour.
- Plus ancien : trait très pâle, sans nombre.
- Tâche confiée et non rendue : trait jaune en tirets, toujours visible.
- Dans une zone, un trait contourne un agent placé sur son chemin. Un nombre ne couvre jamais une étiquette.

**Survol, focus ou sélection d'un agent.** Seuls ses traits restent, avec leurs nombres ; ceux qu'il ne connaît pas s'estompent.

**Messages en direct.** La bulle de cinq secondes au-dessus de l'expéditeur et l'enveloppe qui voyage restent. Un message à plusieurs agents fait partir une enveloppe vers chacun, avec une seule bulle. Trois bulles au plus à la fois. Animations coupées par la pause et par le réglage du système.

**Arrivées, sorties, connexions (style « Étoile », décidé)**

| Moment | Ce qu'on voit | Durée environ |
|---|---|---|
| Un agent arrive | une étoile s'allume à sa place, le cercle se trace, le logo apparaît, puis ses traits se tirent vers les autres | 1 s |
| Un agent part | ses traits se retirent, le logo se réduit en étoile et file | 1 s |
| Relève | l'agent garde sa place, le logo se retourne, l'étiquette « Relève » reste 2 s | 0,8 s |
| Deux agents se parlent pour la première fois du jour | une étoile quitte celui qui parle, tire le trait derrière elle et se pose chez l'autre ; le nombre apparaît, puis le premier message voyage sur le trait | 0,9 s |

Rien ne s'anime à l'ouverture de l'Atelier, ni avec la pause ou le réglage du système : l'état change alors d'un coup. Plusieurs arrivées ensemble se suivent de près. Un agent se clique dès qu'il apparaît. Un agent dont la popup est ouverte ne part pas tant qu'on le lit.

**Clic sur un nombre.** La popup montre l'échange entre les deux agents : la conversation fusionnée qui existe déjà (`useConversations`), avec « Ouvrir le chat de… » pour chacun.

## 6. La popup

- Une seule. Clic sur un agent pour ouvrir ; clic sur le même agent, sur le fond, croix ou Échap pour fermer. Un autre agent la remplace.
- Taille fixe à l'écran quel que soit le zoom, reliée à son agent, qu'elle suit quand on déplace le tableau.
- Elle s'ouvre du côté où l'agent a le moins d'échanges récents. Sans place, le tableau glisse juste assez.
- Largeur : 440 px pour le Fil, 760 px pour le Terminal, réduites si la fenêtre est plus étroite.
- Elle contient la vraie page de session, dans une forme compacte : Fil et Terminal, accords, questions, réponse. Le panneau de droite, les onglets annexes et la barre de session complète n'y sont pas ; « Ouvrir dans un onglet » mène à la page entière.
- À l'ouverture, elle suit le réglage « Vue par défaut d'une session ». Changer de vue dans la popup ne vaut que jusqu'à sa fermeture ; « Ouvrir dans un onglet » garde la vue affichée (choix de l'auteur).
- Un brouillon commencé dans la popup se retrouve dans l'onglet de la session, et inversement, même si les deux sont ouverts. Aujourd'hui `Reply.tsx` ne lit la mémoire partagée qu'au montage : la synchronisation est à écrire.
- Un terminal n'a qu'un affichage à la fois : s'il est déjà dans un onglet, la popup montre le message « affiché ailleurs » actuel et son bouton pour le ramener.
- Échap ferme d'abord ce que la page a d'ouvert (menu, plan, panneau), et la popup en dernier.
- Le focus entre dans la popup à l'ouverture et revient à l'agent à la fermeture. Dans le Terminal, Échap va au terminal ; on ferme par la croix, l'agent ou le fond.

**Règle de clic, apprise sur le prototype.** Un agent, un nombre ou la popup ne sont jamais une prise pour déplacer le tableau, et un agent dont rien n'a changé n'est pas redessiné. Sans cela, un clic avec un léger tremblement, ou au moment où un message arrive, se perdait.

**Déplacer un agent vers un autre projet** (glisser aujourd'hui). Le geste reste, avec ses limites actuelles (sessions lancées par Ledge et en ligne, jamais vers un rig) : tirer un agent de plus de 8 px et le lâcher sur une autre zone le range dans ce projet. « Ranger dans… » du menu reste aussi. Le menu contextuel et les touches (J, K, Entrée, E, Suppr, F2, T) sont conservés ; Entrée ouvre la popup.

## 7. Les données

L'app ne connaît que `Session.lastMessage` et les tâches. Il manque les liens du jour.

**Le daemon publie les liens** : pour chaque paire de sessions, le nombre de messages du jour et la date du dernier. Les historiques ne suffisent pas : ils gardent 400 éléments par session, sont coupés au redémarrage, et `/clear` en retire. Le daemon tient donc un compteur du jour à part, enregistré sur disque, qui survit au redémarrage et à `/clear`, et repart de zéro à minuit, heure locale. Un message à plusieurs compte une fois par destinataire. Le tout premier jour, le compte part de ce que les historiques contiennent encore. Les liens partent à la connexion puis à chaque changement. Une app plus récente que son daemon montre seulement les liens qu'elle déduit de `lastMessage`.

Les sièges de rigs OpenRig suivent la même forme quand leurs messages sont connus de Ledge ; sinon, ils n'ont pas de trait. Même règle pour les sessions d'autres machines : chaque daemon publie les siens.

**« Une question » dans une réponse.** Un agent qui finit par « Es-tu d'accord ? » passe aujourd'hui pour disponible. Une réponse dont le dernier paragraphe finit par une question adressée à l'utilisateur le met en « Une question ». Seule une réponse **de l'utilisateur** l'efface, ou la fermeture de la session : un message d'un autre agent ne l'efface pas, sinon une équipe bavarde ferait disparaître la question. Pendant que l'agent retravaille, il est « au travail » et garde l'étiquette.

C'est une estimation d'après le texte (choix de l'auteur) : le daemon la calcule et la publie avec la session ; seul l'Atelier de Desktop la montre (agent, compte « vous attendent », en-tête de la popup), sans notification.

## 8. Les packs

| Emplacement | Devient |
|---|---|
| `floor`, `clouds`, `zone`, `plaque`, `message`, `props` | inchangés |
| `mascots`, `icons` | la mascotte remplace le logo dans le cercle, l'icône partout ailleurs |
| `table`, `note`, `ink`, `walls`, `chairs` | acceptés, sans effet sur Desktop ; le guide le dit |

**Un pack peut apporter ses propres animations (décidé).** Un pack reste fait de couleurs et d'images, jamais de code : il décrit l'animation, Ledge la joue. Dans `pack.json` :

```json
"mascots": { "claude": { "rest": "a.webp", "working": "b.webp", "moving": "marche.webp" } },
"atelier": { "animations": {
  "arrive":  { "duration": 900, "moves": [ { "at": 0, "y": -260, "opacity": 0 }, { "at": 0.6, "y": 0, "opacity": 1 } ],
               "effect": { "image": "feuilles.webp", "frames": 12, "size": 240, "at": 0.55 } },
  "leave":   { "moves": "walk", "image": "moving" },
  "relay":   { "moves": "flip" },
  "connect": { "effect": { "image": "luciole.webp", "frames": 8, "size": 64, "loop": true }, "line": "#ffe08a" }
} }
```

- `moves` : un mouvement tout fait (`walk`, `hop`, `flip`, `fade`), ou jusqu'à 12 étapes avec `at` (0 à 1), `x`, `y`, `scale`, `rotate`, `opacity`. `x` positif va vers l'extérieur de la constellation.
- `effect` : une bande d'images carrées côte à côte, jouée à la place de l'agent ; pour `connect`, elle remplace l'étoile qui tire le trait.
- `moving` : l'image de la mascotte en déplacement, dessinée vers la droite ; Ledge la retourne au besoin.
- Ledge impose la vraie place à la fin d'une arrivée et au début d'une sortie : un pack ne peut pas décaler un agent.
- Limites : 150 à 2000 ms, 400 px, 24 images par bande, et les limites actuelles de poids et de taille. La pause et le réglage du système s'appliquent aussi aux packs.
- Un moment absent garde l'Étoile. Une valeur refusée fait refuser le pack, avec le champ en cause, comme aujourd'hui.
- Le guide des packs, le pack modèle et la galerie présentent ces champs. « Pandas roux » reçoit les siennes.

Aucun pack existant n'est refusé. Sous un pack, l'état « au travail » reste visible par une lueur sous la mascotte.

## 9. La relecture de la journée

La maquette permet aussi de rejouer la journée (frise, message précédent et suivant, ×1, ×10, ×60). Le propriétaire n'a pas encore dit s'il la veut dans Ledge. Elle n'est donc **pas** dans ce lot. Rien ici ne l'empêche plus tard.

## 10. Livraison

1. Les liens dans le protocole et le daemon.
2. La scène : placement, traits, états, zoom, gestes, packs.
3. Les animations de Ledge, puis celles des packs.
4. La popup avec la page de session compacte et l'échange.
5. Retrait des salles, tables, plantes et fiches de Desktop, et du réglage « agents autour d'une table » ; guides, captures et vidéo du site.

Les lots 2 et 4 arrivent ensemble pour l'utilisateur : la constellation sans popup serait un recul.

**À vérifier sur la vraie app** : dix agents réels, clic pendant l'arrivée d'un message, terminal réel dans la popup et retour à la taille d'origine à sa fermeture, thèmes clair et sombre, pack actif avec et sans animations, arrivée d'une équipe entière, fenêtre étroite, plein écran, clavier seul, fluidité avec 30 agents.

## 11. Laissé au constructeur

Découpage des composants, forme exacte des messages du protocole, algorithme de placement (tant qu'il est stable), courbes et durées, dessin des satellites, nombre d'agents avant de regrouper les plus anciens disponibles.

## Références

- Prototype cliquable, données fictives : `docs/mockups/atelier-constellation/index.html` (local ; aucun artifact en ligne). Son placement en grille est dépassé par le §4 ; popup, apparence et packs font foi.
- Maquette sur les vraies sessions : son code est dans `docs/mockups/atelier-constellation/constellation/` (`app.js` : placement, courbes, animations, packs), sans aucune donnée. `bash build.sh` puis `node server.mjs` la montre sur les sessions de la machine, en lecture seule. Elle fait foi pour le placement (§4) et les animations (§5, §8).
