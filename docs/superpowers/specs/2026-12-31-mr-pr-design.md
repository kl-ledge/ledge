# Refonte de la vue « MR et PR »

État : à valider par l'utilisateur. Approche A choisie le 31 décembre 2026.
Repères : **[U]** décidé par l'utilisateur, **[M]** visible dans la maquette validée, **[P]** proposition de l'agent, à relire.

## 1. But

L'utilisateur ne se sert pas de la vue actuelle : elle n'est ni claire ni utile. La nouvelle répond à une question, « qu'est-ce qui attend un geste de ma part ? », puis permet de faire ce geste, soi-même ou par un agent.

Réussi si l'utilisateur voit en un coup d'œil laquelle de ses MR est approuvée, commentée ou en échec, et n'ouvre GitLab ou GitHub que par choix.

**Buts [U]**
- Suivre ses MR et PR : approbation, commentaires, pipeline ; lire le diff de temps en temps.
- Suivre aussi celles qu'il doit relire, même sans agent.
- Ne plus voir celles qui traînent et ne demandent rien.
- Confier des remarques ou une review à un agent, et garder la main sur ce qui est publié.

**Hors sujet :** créer une MR à la main, résoudre un conflit à la main, historique Git dans Ledge, nouvelle vue sur le téléphone, clone automatique d'un dépôt.

**Ce qui serait un échec :** un texte d'agent publié sans accord ; un agent qui modifie le code d'un collègue ; une liste qui cache une demande sans le dire ; une fusion bloquée par une règle que le dépôt n'a pas.

## 2. Contraintes

- Référence : `kl/main` 495c008ba. Lecture par `gh` et `glab` avec le compte du PC, aucun jeton dans Ledge ; un même modèle pour les deux sites.
- La maquette validée contient du code et des noms de collègues : elle reste hors du dépôt. Avant le premier code, en faire une version à données inventées dans `docs/mockups/mr-pr/`, même mise en page. Aucun nom, hôte ou adresse d'entreprise dans le dépôt, les tests ou les captures.
- Habillage actuel de Desktop, clair et sombre, français et anglais. Logos des fournisseurs, jamais les bots [U].
- Le téléphone lit les mêmes messages : tout champ ajouté est facultatif, son écran ne change pas.
- Les nouveaux gestes demandent un daemon à jour ; sinon ils sont absents et la vue dit de mettre Ledge à jour.

## 3. Approches

Question : où attendent les textes d'un agent avant l'accord de l'utilisateur ?

| | Pour | Contre |
|---|---|---|
| **A. Dans Ledge (choisie [U])** | tri remarque par remarque dans la vue, identique sur les deux sites, rien ne part avant | la plus longue à construire |
| B. Brouillons GitLab, review en attente GitHub | peu de stockage | les textes quittent le PC avant l'accord ; les deux sites diffèrent |
| C. Dans la conversation de l'agent | rapide | pas de tri dans la vue |

Limite commune : un agent qui a accès au compte peut techniquement publier seul. La consigne l'interdit, Ledge ne l'empêche pas ; l'écran ne doit pas promettre l'inverse.

## 4. Le tableau (livraison 1)

- Titre : « 3 MR attendent un geste de ta part », ou « Rien ne t'attend » [M]. La pastille de la barre d'activité et la barre d'état donnent ce même nombre, à la place des pipelines échoués [M].
- Filtres **À moi d'agir**, **Actives** (par défaut), **Toutes**, avec leur nombre ; un dépôt ; une recherche par titre, ticket, dépôt, auteur, branche [M].
- Sections **Mes MR et PR**, **À relire**, puis **Fusionnées récemment** (7 jours, repliée) avec le pipeline de la branche cible, lu à l'ouverture de la section [M].
- Colonnes : MR ; approbation (ou auteur, dans « À relire ») ; dernier commentaire et fils ouverts ; pipeline par étape ; **Suite**, le geste attendu [M]. Un clic ouvre la page dans un onglet.
- Rôles [P] : auteur va dans « Mes MR et PR » ; relecteur sans être auteur va dans « À relire », même s'il est aussi assigné ; assigné seulement va dans « Mes MR et PR », avec la mention « de Prénom ». Une MR suivie seulement par une session, sans rôle pour l'utilisateur, va dans une section « Suivies par tes sessions », sans geste attendu.

**« Actives » [U]** cache une MR sans mouvement depuis 7 jours (date de mise à jour du site) et une MR masquée. Une ligne en bas dit combien, et dans combien un collègue attend encore sa review, avec « Tout afficher ». « Masquer » dure jusqu'au prochain mouvement ; c'est gardé par le daemon (voir § 8), donc commun à toutes les fenêtres. « À moi d'agir » suit la même règle.

### À qui le tour

Une seule fonction, partagée par le tableau, la page et la pastille. Première ligne vraie :

| Mes MR et PR | Tour | Geste |
|---|---|---|
| un agent y travaille | agent | |
| des textes d'agent attendent | toi | Relire |
| conflit avec la branche cible | toi | Faire résoudre |
| pipeline échoué | toi | Faire corriger ; Relancer seul si l'échec ne vient pas du code |
| brouillon | autres | |
| un collègue a écrit en dernier dans un fil ouvert, ou demande des changements | toi | Répondre |
| pipeline en cours ou en attente | autres | |
| approbation exigée manquante, sans relecteur | toi | Choisir un relecteur |
| approbation exigée manquante, avec relecteur | autres | |
| sinon | toi | Fusionner… |

| À relire | Tour | Geste |
|---|---|---|
| un agent y travaille | agent | |
| des textes d'agent attendent | toi | Relire |
| tu as approuvé, brouillon, ou conflit à résoudre par l'auteur | autres | |
| l'auteur a répondu à ton commentaire | toi | Revoir |
| tes commentaires attendent une réponse | autres | |
| sinon | toi | Relire, ou Confier la review |

- **« Un agent y travaille »** [P] : un agent à qui la MR a été confiée depuis cette vue, et qui n'a pas fini. Une simple session ouverte sur la branche s'affiche, mais ne change jamais le tour. Ces deux premières lignes n'existent donc qu'à la livraison 3.
- **Ce qui compte comme une réponse attendue** [P], sur ses MR : le dernier message d'un fil ouvert, ou un commentaire général, écrit par un collègue. Ne comptent pas : un robot, son propre compte, un avis favorable (« APPROVE »). Le tour passe aux autres dès que l'utilisateur répond ou pousse un commit ensuite, ou clique « C'est vu ». Même règle pour une demande de changements.
- **Dans « À relire »** [P] : une réponse de l'auteur ou un nouveau commit après son commentaire rend le tour à l'utilisateur. Après son approbation, un nouveau commit ne le rappelle que si le site a retiré l'approbation.
- Un geste d'une livraison à venir n'est pas affiché : la ligne garde sa phrase, et le bouton ouvre la page.
- « Ne vient pas du code » : le site donne la raison (aucun runner, erreur du système). Dans le doute, c'est un échec normal [P].
- Un avis donné en commentaire (« Review verdict: APPROVE ») est affiché à part et ne compte jamais comme une approbation.

## 5. La page d'une MR (livraison 1)

- En tête : référence, dépôt, ticket, titre, auteur, branches, « Ouvrir sur GitLab / GitHub », puis un bandeau avec l'état et le geste attendu [M].
- Onglets **Fil**, **Modifications**, **Pipeline**, **Commits** [M]. S'ouvre sur Modifications pour une review, sur Pipeline s'il a échoué, sinon sur Fil.
- **Fil :** ce qui attend l'utilisateur, la description, les fils entre collègues, les commentaires généraux, les fils résolus repliés. Un commentaire de ligne montre son extrait de code et « Voir dans le diff ».
- **Colonne de droite :** approbations et avis, pipeline, agent, autres MR du même ticket, conditions de fusion. Description, cartes, liste des fichiers et commits sont dans des cadres [U].
- **Modifications :** arbre des fichiers, unifié ou côte à côte, « Vu » par fichier, « Cacher tests et traductions », « Depuis ton passage » quand le site permet de savoir ce qui a changé. Un gros fichier est replié. Au-delà de la limite actuelle de 200 Kio, un fichier se charge à la demande au lieu de manquer. « Vu » tombe si le fichier change.
- **Commits :** un clic ouvre le commit sur le site [U].
- **Même ticket [P] :** même référence `ABC-123` dans le titre ou la branche. C'est une information, jamais une fusion groupée.

**Fusionner** garde la confirmation d'aujourd'hui et le contrôle du dernier commit vu. L'approbation n'est exigée que si le dépôt l'exige : le minimum d'une approbation imposé par Ledge disparaît, sur Desktop comme sur le téléphone [P]. Sans relecteur, le bandeau dit « Prête à fusionner, mais personne ne l'a relue ». Un conflit devient une raison de blocage.

Restent bloquants pour tous les dépôts : un pipeline qui n'est pas réussi (décision de l'utilisateur du 9 novembre 2026 ; sans pipeline, rien ne bloque) et des changements demandés. S'y ajoute tout refus annoncé par le site lui-même (fils à résoudre, règle du dépôt), montré avec sa raison : la ligne ne dit alors pas « Fusionner… ».

**États :** premier chargement, liste vide, outil absent ou non connecté, erreur avec l'heure du dernier relevé (les données restent), MR fermée ou supprimée pendant qu'elle est ouverte, très longs titres. Une erreur sur un site n'efface pas l'autre.

## 6. Tes gestes (livraison 2)

- **Choisir un relecteur :** ceux qui relisent déjà ce dépôt d'abord, puis une recherche parmi ses membres. Les relecteurs déjà présents restent. Message facultatif, publié en commentaire.
- **Commenter une ligne :** « + » au survol ou au clavier. Le commentaire rejoint « Ta review », gardée dans Ledge jusqu'à l'envoi, même après un redémarrage.
- **Publier la review :** commenter, demander des changements ou approuver, avec un message général facultatif. Si le site n'offre pas « demander des changements », Ledge publie les commentaires et le dit avant l'envoi.
- **Approuver** porte sur le dernier commit vu : s'il a changé, Ledge refuse et propose de voir la suite.
- Seul l'utilisateur approuve ou publie une review [U].

**Envoi :** chaque texte passe de « gardé » à « envoyé », avec son identifiant sur le site. En cas d'échec partiel, seuls les textes non envoyés restent, avec la raison ; « Réessayer » ne publie rien en double. Quand on ne sait pas si un texte est parti (coupure), Ledge relit la MR avant de le proposer à nouveau.

## 7. Les agents (livraison 3)

**Confier** ouvre une fenêtre courte : l'agent, la consigne préremplie et modifiable, les remarques choisies. L'agent proposé est celui qui travaille déjà sur la branche, sinon un nouveau [P]. Le choix d'un nouvel agent reprend les boutons de « Nouvelle session », rôle compris quand les rôles existent.

| | MR dont l'utilisateur est l'auteur | Toute autre MR |
|---|---|---|
| Code | corrige, teste, pousse seul sur la branche [U] | n'écrit et ne pousse aucun code [U] |
| Textes | réponses en attente d'accord [U] | remarques en attente d'accord [U] |
| Dossier | copie à part (worktree) sur le dernier commit, poussée vers la branche ; un agent déjà sur la branche garde la sienne [U] | copie à part sur le dernier commit |

- **La copie [P]** est créée par Ledge dans `~/.ledge/worktrees/`, sans rien toucher au dossier de l'utilisateur, même si la branche y est ouverte. L'agent installe ce dont il a besoin. Ledge la supprime quand la MR est fermée, seulement si tout y est enregistré et poussé ; sinon il la garde et le dit.
- Une MR venue d'un fork ne peut être confiée que pour une review [P].
- Pour des remarques non bloquantes, on choisit « dans cette MR » ou « dans une MR de suite » [M]. **Pour la MR de suite [P, à confirmer]**, l'agent pousse une nouvelle branche et propose un titre et une description ; ils attendent l'accord comme ses autres textes, puis Ledge crée la MR.
- Un pipeline rouge n'est proposé à un agent que si l'échec peut venir du code [P].
- Le dépôt doit être dans un projet de Ledge sur cette machine. Sinon « Confier » est désactivé et dit pourquoi [P].
- **Fusionner ensuite [U, forme P] :** case décochée par défaut, sur ses propres MR seulement. C'est Ledge qui fusionne, une seule fois, et l'intention survit à un redémarrage. Il **attend** tant que le pipeline tourne, que des textes restent à trier ou qu'une approbation manque, 7 jours au plus. Il **annule** et prévient l'utilisateur si le pipeline échoue, si un conflit apparaît, si un collègue écrit, ou si le dernier commit n'est plus celui annoncé par l'agent. « Annuler » reste visible pendant l'attente.

**Remise des textes.** L'agent lit la MR et remet son travail par des commandes : `ledge pr show <mr>`, `ledge pr propose <mr> --file <json>`, `ledge pr done <mr> "<résumé>"`. Un texte est une réponse à un fil, un commentaire de ligne ou un commentaire général, avec une raison facultative et le commit relu. Le daemon n'accepte que la session à qui la MR est confiée, vérifie que le fil ou la ligne existe, refuse un texte trop long ou qui ressemble à un secret, et garde tout dans `~/.ledge`. Codex et Antigravity passent par le hook, comme pour `ledge task`.

**Tri.** Chaque texte montre le logo de l'agent, le contexte, la raison, et un champ modifiable : **Garder**, **Jeter**. Rien n'est gardé d'avance. Puis « Envoyer les 2 réponses » ou « Publier avec 2 commentaires ». Si le fil a reçu une réponse ou si la ligne a changé depuis, le texte le signale et redevient à trier.

**Suivi.** La page montre l'agent, ce qu'il fait et « Ouvrir ». À la fin, l'utilisateur est prévenu par la notification habituelle. Si la session s'arrête avant la fin, la MR redevient « à toi », les textes déjà remis restent. Une MR n'est confiée qu'à un agent à la fois.

« En bref » (résumé du diff) n'apparaît que si l'agent chargé de la review l'a remis ; Ledge ne lance jamais un agent pour cela [P].

## 8. Où l'état est gardé [P]

Le daemon du PC où tourne Desktop garde tout : MR masquées, « C'est vu », fichiers vus, review en cours, textes d'agents, agents en charge. L'identité d'une MR est son adresse sur le site, quelle que soit la machine qui l'a lue. Un agent se confie seulement sur ce PC ; une MR lue par une autre machine se suit normalement. Un autre PC avec son propre Ledge ne partage pas ces réglages.

## 9. Laissé au constructeur

- Requêtes exactes `gh` et `glab`, à condition de garder à peu près le rythme actuel (2 minutes) et de tenir une soixantaine de MR ouvertes ; les champs coûteux se lisent sur la page.
- Noms des messages, forme du fichier de stockage, découpage des composants.
- « Depuis ton passage » : absent plutôt que faux.
- Durée de conservation des textes envoyés ou jetés : 7 jours après la fin de la MR.

## 10. Livraisons

1. **La vue :** tableau, filtres, page, règle d'approbation corrigée. Gestes déjà existants conservés : commenter, répondre, résoudre, relancer, fusionner.
2. **Tes gestes :** relecteur, commentaires de ligne, review, approbation.
3. **Les agents :** confier, trier, envoyer, fusionner ensuite.

Chacune est utile seule, relue par un agent indépendant, et a son clip « What's up ? ».

## 11. Contrôles

- Chaque ligne des tableaux « à qui le tour », des deux côtés, et le même nombre dans le titre, la pastille et la barre d'état.
- Faux `gh` et `glab` : 60 MR, réponse lente, non connecté, refus 403, échec au milieu d'un envoi, coupure sans réponse.
- Aucun chemin ne publie un texte d'agent sans clic : test sur le daemon, pas seulement sur l'écran.
- « Fusionner ensuite » : chaque cause d'attente et d'annulation, et un redémarrage du daemon pendant l'attente.
- Copie avec un travail non poussé : jamais supprimée.
- Dernier commit changé avant d'approuver, de fusionner ou d'envoyer.
- Clavier seul, clair et sombre, 1 000 px de large, texte hostile (HTML, très longs mots) dans titres et commentaires.
- Essais sur de vraies MR : lecture seule. Une écriture réelle ne se teste que sur une MR d'essai désignée par l'utilisateur.
