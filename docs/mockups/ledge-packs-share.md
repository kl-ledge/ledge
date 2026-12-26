# Partager et installer des packs — maquette

Demande du propriétaire, décidée avec Nova le 2026-12-26 (« Ok pour tout »). **À valider par le propriétaire.**

- Page : `docs/mockups/ledge-packs-share.html`. C'est le vrai Ledge Desktop de cette branche, sur un daemon simulé dans la page. La liste en haut ouvre chaque état ; Sombre/Clair et FR/EN se changent dans la barre. Les boutons marchent : installer, exporter, partager, retirer.
- Captures : `docs/mockups/ledge-packs-share/*.png` (×2).
- Construction : `node docs/mockups/packs-share/build.mjs`, captures `node docs/mockups/packs-share/shots.mjs <playwright-core> [preview]`. Seul le pack Lapins & cochons d'Inde est lu (dans `~/.ledge/packs`). Star Trek n'apparaît nulle part : ni dans la galerie, ni dans les captures.

Tout se passe dans Réglages › Apparence › Pack, en trois étapes livrables l'une après l'autre.

## La rangée Pack

`rangee-*.png`, `menu-*.png`, `vide-dark.png`

- Sous les cartes, deux boutons nouveaux : **« Découvrir des packs »** (étape 2) et **« Installer un .zip… »** (étape 1). « Ouvrir le dossier des packs » et « Actualiser » restent.
- Une ligne sous les boutons : on peut aussi **déposer un fichier .zip** sur la rangée.
- Chaque pack installé a un menu **⋯**, visible au survol de sa carte : « Exporter en .zip », « Partager dans la galerie… », « Retirer… ». « Partager » n'apparaît pas pour un pack venu de la galerie.
- La carte d'origine « Ledge » n'a pas de menu.

## Étape 1 — Fichier

`zip-*.png`, `zip-meme-nom-dark.png`, `zip-refuse-dark.png`

- **Exporter** : le daemon vérifie le pack, crée `<dossier>.zip` dans Téléchargements, et un toast le dit (« lapins-cochons-dinde.zip enregistré dans Téléchargements »). Pas de fenêtre « Enregistrer sous ».
- **Installer** : le sélecteur de fichiers de Windows (non maquetté), ou un .zip déposé sur la rangée. Le daemon ouvre le .zip, le vérifie avec les règles actuelles, puis Ledge demande « Installer ce pack ? ». La fenêtre montre la carte du pack (son sol et deux mascottes, comme dans la rangée), son nom, le fichier, ses thèmes, le nombre d'images et le poids. Une phrase dit qu'un pack n'a jamais de code.
  - Une case « Le porter tout de suite » est cochée par défaut.
  - Après l'installation, la carte du pack est entourée 1,5 s et un toast dit « Pack … installé ».
- **Refusé** : « Ce pack ne peut pas être installé », avec chaque raison. Ce sont les raisons existantes (`PACK_REASONS`) ; deux sont nouvelles et propres au .zip :
  - `extra_file` : le .zip contient un fichier qui n'est ni une image ni `pack.json`, par exemple `lisez-moi.exe` ;
  - `not_zip` : le fichier n'est pas un .zip lisible.
- **Même nom déjà installé** : « « … » est déjà installé ». Trois choix : « Remplacer », « Garder les deux » (le pack reçu est installé sous `<nom>-2`, ce que la fenêtre annonce), « Annuler ». Si le pack reçu est identique, la fenêtre dit seulement « Rien à faire ».

## Étape 2 — Galerie

`galerie-*.png` et ses états

- « Découvrir des packs » ouvre une grande fenêtre. Le daemon lit l'index de la galerie sur GitHub et télécharge les aperçus. La CSP de Desktop ne le permet pas côté fenêtre.
- **Chaque pack** : l'aperçu (l'Atelier de Ledge portant le pack, dessiné par le robot), le nom, « par <auteur> », les thèmes et le poids, et un bouton :
  - « Installer » ;
  - « Installation… », pendant que le daemon télécharge et vérifie ;
  - « ✓ Installé » ;
  - « Mettre à jour » ;
  - « Demande une version plus récente de Ledge », sans bouton.
- Un clic sur l'aperçu ouvre **le pack** : un grand aperçu (Sombre/Clair s'il en a deux), une phrase de l'auteur, la date d'ajout, « Installer » et « Signaler ce pack ».
- **Installé depuis la galerie**, il est porté tout de suite, sans question : c'est pour ça qu'on l'installe. Le toast dit « Pack … installé ».
- **Refusé par le daemon** : le robot a déjà vérifié le pack, mais le daemon revérifie ce qu'il a téléchargé. La raison s'affiche en rouge sous la carte, avec les mêmes phrases que dans la rangée. Un téléchargement interrompu dit « le téléchargement a été interrompu ».
- **Chargement** : trois cartes grises et « Lecture de la galerie… ».
- **Galerie vide** : « La galerie est encore vide. Le premier pack partagé y apparaîtra dès qu'il sera accepté. »
- **Hors ligne ou proxy** : « La galerie n'a pas pu être lue. » L'explication dit que la machine du daemon doit joindre github.com, y compris derrière un proxy. Un bouton « Réessayer ».
- En pied de fenêtre : « Votre pack ici ? Partagez-le depuis le menu ⋯ de sa carte » et un lien « Les règles de la galerie ».

La galerie maquettée montre Lapins & cochons d'Inde et Océan (le pack neutre de la maquette des packs déjà validée). Leurs auteurs et leurs dates sont inventés.

## Étape 3 — Partage

`partager-*.png`, `partager-coche-dark.png`, `partager-envoye-*.png`, `partager-impossible-dark.png`

- « Partager dans la galerie… » ouvre une fenêtre en trois parties :
  1. **Vérifié par Ledge** : le pack se lit sans erreur, le nombre d'images et le poids, les thèmes.
  2. **Ce que la galerie accepte** : des images à soi ou qu'on a le droit de partager ; pas de marque, de personnage ni d'univers à quelqu'un d'autre (un tel pack reste partageable en .zip) ; tout le monde pourra le voir, sans notes ni commentaires. La case « Mon pack respecte ces règles » doit être cochée pour continuer. C'est le moment où la règle sur les marques est lue.
  3. **Ce qui va se passer** : Ledge crée le .zip dans Téléchargements, GitHub s'ouvre sur une demande déjà remplie, on y dépose le fichier et on l'envoie. « Il faut un compte GitHub, gratuit. »
- Bouton : **« Créer le .zip et ouvrir GitHub »**.
- Ensuite, **« Plus qu'une étape, sur GitHub »** : le .zip est fait (« Afficher le fichier »), la demande est ouverte (« Rouvrir la demande »), et il reste à glisser le fichier dans la demande puis à cliquer « Create ». Un robot vérifie le pack et prépare son aperçu ; le responsable de la galerie l'accepte, ou explique pourquoi non, dans la demande.
- **Un pack illisible** ne se partage pas : « « … » ne peut pas être partagé », avec la raison et le lien vers le guide.

## Proposé, à trancher par vous

- **Mise à jour** (`mise-a-jour-dark.png`, `menu-mise-a-jour-dark.png`) : Ledge regarde la galerie à l'ouverture de Réglages › Apparence, jamais en tâche de fond. Si un pack installé depuis la galerie y a une version plus récente :
  - sa carte dit « Nouvelle version » à la place de ses thèmes ;
  - son menu commence par « Mettre à jour » ;
  - dans la galerie, son bouton devient « Mettre à jour ».

  Aucune mise à jour n'est automatique. Le daemon note la provenance et la version dans un fichier caché du dossier du pack.
- **Retrait** (`retirer-dark.png`, `retirer-le-sien-dark.png`) : « Retirer… » dans le menu, puis une confirmation. Le dossier est supprimé ; si le pack était porté, Ledge reprend son apparence d'origine. Pour un pack qui n'existe que sur cette machine (ni galerie ni .zip reçu), la fenêtre le dit et propose « Exporter d'abord ».
- **Signalement** : « Signaler ce pack » sur la page d'un pack de la galerie ouvre une demande GitHub préremplie. Pas de signalement dans Ledge même.

## Daemon trop ancien

`daemon-ancien-dark.png`

Un daemon qui connaît les packs mais pas ces nouveaux messages : la rangée garde le choix du pack, « Ouvrir le dossier » et « Actualiser ». Le reste est remplacé par une ligne : « Le Ledge de cette machine (0.89.0) ne sait pas encore installer, exporter ni partager un pack. Mettez-le à jour pour vous en servir. » Les menus ⋯ disparaissent. Un pack de la galerie qui demande un format plus récent est traité à part, dans la galerie (voir l'étape 2).

## Clip « What's up ? » — histoire

Élément `packs-gallery`, environ 20 secondes. Il part de l'Atelier à l'apparence d'origine, avec deux projets.

| Étape | Ce qui se passe | Légende FR | Légende EN |
|---|---|---|---|
| 1 | Réglages › Apparence s'ouvre ; le pointeur clique « Découvrir des packs » | Ouvre la galerie depuis Réglages › Apparence | Open the gallery from Settings › Appearance |
| 2 | La galerie s'affiche ; un clic sur l'aperçu de Lapins & cochons d'Inde ouvre sa page | Choisis un pack fait par quelqu'un d'autre | Pick a pack someone else made |
| 3 | Clic sur « Installer » : « Installation… », puis le toast « Pack … installé » | Un clic l'installe, et Ledge le porte aussitôt | One click installs it, and Ledge wears it at once |
| 4 | Retour à l'Atelier : la prairie, les enclos, les lapins et les cochons d'Inde | Ton Atelier change de décor | Your Atelier gets a new look |
| 5 | Le menu ⋯ d'un pack s'ouvre sur « Exporter » et « Partager dans la galerie… » | Partage les tiens en .zip ou dans la galerie | Share yours as a .zip or in the gallery |

Élément du manifeste :
- FR : titre « Des packs à installer et à partager » ; texte « « Découvrir des packs », dans Réglages › Apparence, installe en un clic un pack de la galerie. Le menu ⋯ d'un pack l'exporte en .zip ou le propose à la galerie. »
- EN : title « Packs to install and share »; text « “Discover packs”, in Settings › Appearance, installs a gallery pack in one click. A pack's ⋯ menu exports it as a .zip or offers it to the gallery. »

## Notes pour l'implémentation

- Fil d'abord : nouveaux messages dans `@ledge/protocol`, réservés à la machine locale comme les `packs.*` actuels (`isPackMessage`) :
  - `packs.export` → chemin du .zip ;
  - `packs.inspect` puis `packs.install`, pour un .zip ou un pack de la galerie ;
  - `packs.remove` ;
  - `packs.gallery`, l'index avec ses aperçus ;
  - `packs.share`, qui vérifie et crée le .zip ; l'URL GitHub préremplie est construite côté fenêtre.

  Le daemon annonce ces messages par une capacité : c'est l'état « daemon trop ancien ». Deux raisons nouvelles, `extra_file` et `not_zip`, sont lues `unreadable` par un ancien front (`PackReasonSchema.catch`).
- Un .zip est vérifié comme un dossier : mêmes limites, aucun chemin hors du pack, pas de lien symbolique. Il est décompressé ailleurs que dans `~/.ledge/packs` et n'y entre qu'une fois accepté.
- Le menu ⋯ utilise un style de menu à lui (`.pk-menu`) : `.assign-menu` de `@ledge/ui` se tasse à 10 px de haut dans cette rangée.
- Les textes anglais sont de design-ux : à relire.

## Questions ouvertes

1. Après un **.zip**, la case « Le porter tout de suite » est cochée par défaut ; depuis la **galerie**, le pack est porté sans question. Ça vous va ?
2. **Licence** : la galerie redistribue les images des autres. Faut-il demander une licence au partage, par exemple CC BY 4.0 ? Ce serait une ligne de plus dans les règles et dans la demande GitHub.
3. **Mise à jour, retrait, signalement** : les propositions ci-dessus vous vont-elles ?
4. L'**aperçu** de la galerie est l'Atelier entier, avec sa légende et son zoom. Le robot doit-il les masquer pour ne garder que le décor ?
5. **Signature** : « par Guillaume » pour Lapins & cochons d'Inde. Voulez-vous un autre nom, ou votre compte GitHub ?
