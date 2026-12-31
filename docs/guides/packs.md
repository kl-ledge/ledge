# Créer un pack

Un pack change l'apparence de Ledge avec des couleurs et des images. C'est un dossier : un fichier `pack.json` et des images à côté. Il ne contient jamais de code.

Il se choisit dans Ledge Desktop, Réglages › Apparence › Pack. L'île et le téléphone gardent l'apparence de Ledge.

## Commencer

1. Copier le dossier [`pack-modele`](pack-modele/) dans `~/.ledge/packs/`, sur la machine où tourne Ledge.
2. Le renommer : minuscules, chiffres et tirets seulement (`mon-pack`).
3. Changer le nom et les deux couleurs dans `pack.json`. C'est déjà un pack complet.
4. Dans Réglages › Apparence, cliquer sur « Actualiser », puis choisir le pack. « Ouvrir le dossier des packs » mène au bon endroit.
5. Ajouter des images une par une, et « Actualiser » à chaque fois. Tout est facultatif : ce qui manque garde l'apparence de Ledge.

## Les couleurs

`palette.dark` et `palette.light` habillent chacun leur thème. `base` est le fond, `coral` la couleur de la marque, au format `#rrggbb`.

- Le fond doit laisser lire le texte : très foncé pour `dark`, très clair pour `light`. Sinon le pack est refusé.
- Un thème sans couleurs ne prend du pack que les mascottes et les icônes.
- Les couleurs d'état (accord, question, au travail…) ne changent jamais.

## Les images

PNG, WebP ou JPEG, posées à côté de `pack.json`. 2 Mo et 4096 pixels de côté au plus par image, 12 Mo pour tout le pack. Un nom d'image n'a ni espace ni accent. Les tailles ci-dessous sont des conseils.

Derrière du texte (`surfaces`), Ledge limite la clarté des images pour que tout reste lisible. Des images sombres pour le thème sombre, claires pour le clair, gardent tout leur détail.

| Dans `pack.json` | Ce que c'est | Taille conseillée |
|---|---|---|
| `icons.claude`, `.codex`, `.cursor`, `.omp`, `.agy` | Le logo de l'outil dans les listes et les onglets. Une forme simple : il est affiché très petit | 128 × 128 |
| `surfaces.frame` | Autour des panneaux, répété | 536 de large |
| `surfaces.explorer` | Derrière la liste des projets | 536 × 2680 |
| `surfaces.thread` | Derrière une conversation | 1600 × 1000 |
| `surfaces.terminal` | Derrière un terminal | 1600 × 1000 |
| `atelier.floor` | Le sol de l'Atelier | 3200 × 2134 |
| `atelier.clouds` | Passe au-dessus du sol. Fond transparent, ombre dessinée dans l'image, et les quatre bords doivent se raccorder | 1600 × 1200 |
| `atelier.zone` | La zone d'un projet, sous ses agents. Elle s'étire : les coins gardent leur forme | 1280 × 860 |
| `atelier.plaque` | Le panneau avec le nom du projet. Il s'étire, sauf ses deux bouts | 1008 × 128 |
| `atelier.message` | Ce qui vole d'un agent à l'autre avec un message, dessiné pointé vers la droite | 420 × 117 |
| `atelier.table` | Sans effet depuis Ledge 0.94 : l'Atelier n'a plus de tables | aucune |
| `atelier.note` | Sans effet depuis Ledge 0.94 : l'Atelier n'a plus de fiches | aucune |

Deux réglages plus riches :

- `mascots.<outil>` : `{ "rest": "a.png", "working": "b.png", "backdrop": "c.png", "moving": "d.png" }`. `rest` suffit : dans l'Atelier, la mascotte prend la place du cercle et du logo de l'agent ; `working` la remplace quand l'agent travaille ; `backdrop` va derrière sa conversation ; `moving` sert aux [animations](#les-animations). Une liste de 1 à 8 mascottes les partage entre les agents de l'outil. Taille conseillée : 352 × 176, fond transparent.
- `atelier.props` : jusqu'à 8 images posées autour des zones (260 × 260).

`atelier.ink`, `atelier.walls` et `atelier.chairs` n'ont plus d'effet depuis Ledge 0.94, comme `atelier.table` et `atelier.note`. Ledge les accepte toujours : un pack qui les a reste valable, un nouveau pack peut s'en passer.

## Les animations

Un pack peut dire comment ses mascottes arrivent dans l'Atelier, en partent, se relaient et se parlent. Il les décrit, Ledge les joue : il n'y a toujours pas de code. Le [`pack-modele`](pack-modele/) n'en a pas, il garde celles de Ledge. Un exemple complet :

```json
{
  "ledgePack": 1,
  "name": "Mon pack",
  "palette": { "dark": { "base": "#14222e", "coral": "#4fc3d9" } },
  "mascots": { "claude": { "rest": "assis.webp", "working": "travail.webp", "moving": "marche.webp" } },
  "atelier": {
    "animations": {
      "arrive": {
        "duration": 900,
        "moves": [
          { "at": 0, "y": -260, "opacity": 0 },
          { "at": 0.6, "y": 0, "opacity": 1 },
          { "at": 0.75, "y": -20 }
        ],
        "effect": { "image": "feuilles.webp", "frames": 12, "size": 240, "at": 0.55 }
      },
      "leave": { "moves": "walk", "image": "moving" },
      "relay": { "moves": "flip" },
      "connect": { "effect": { "image": "luciole.webp", "frames": 8, "size": 64, "loop": true }, "line": "#ffe08a" }
    }
  }
}
```

| Moment | Quand | Mouvements tout faits |
|---|---|---|
| `arrive` | Un agent arrive | `walk`, `hop`, `fade` |
| `leave` | Un agent s'en va | `walk`, `hop`, `fade` |
| `relay` | Un agent prend la place d'un autre | `hop`, `flip`, `fade` |
| `connect` | Deux agents se parlent pour la première fois de la journée | aucun : seulement `duration`, `effect` et `line` |

- `duration` : de 150 à 2000 millisecondes. Sans elle, 800, et pour `connect` 720.
- `moves` : un mouvement tout fait, ou de 1 à 12 étapes dans l'ordre. `at` dit quand, de 0 (le début) à 1 (la fin). `x` et `y` déplacent, de -400 à 400 : `x` positif va vers l'extérieur de la zone, `y` positif vers le bas. `scale` va de 0 à 3, `rotate` de -720 à 720 degrés, dans le sens des aiguilles d'une montre, `opacity` de 0 à 1. Ce qu'une étape ne dit pas reste comme à l'étape d'avant.
- L'agent finit toujours son arrivée à sa vraie place, et en part à sa sortie : Ledge l'impose.
- `image` : `"moving"` montre l'image `moving` de la mascotte pendant le mouvement. Elle se dessine vers la droite et fait 1024 pixels de côté au plus. Ledge la retourne au besoin, et `rotate` avec elle : une valeur positive baisse le nez de la mascotte, qu'elle aille à droite ou à gauche.
- `effect` : une bande d'images carrées côte à côte, jouée sur l'agent. Pour `connect`, elle remplace l'étoile qui tire le trait. `frames` est leur nombre, de 2 à 24 : la largeur de l'image doit être exactement `frames` fois sa hauteur. `size` est la taille affichée, de 16 à 320 (sans elle, 120). `at` dit à quel moment du mouvement elle commence (sans effet pour `connect`). `loop` la répète jusqu'à la fin, en passages entiers.
- `line` : la couleur du trait pendant qu'il se tire. Il prend ensuite celle de l'Atelier.
- Un moment absent garde l'animation de Ledge. Les agents d'un outil sans mascotte la gardent aussi, sauf pour `connect`.
- Comme le décor, elles ne se jouent que dans les thèmes dont le pack donne les couleurs. La pause de l'Atelier et le réglage « réduire les animations » les arrêtent.

## Quand ça ne marche pas

| Ce que dit Ledge (et son code) | Que faire |
|---|---|
| Son dossier doit avoir un nom en minuscules, chiffres et tirets (`bad_folder`) | Renommer le dossier : minuscules, chiffres et tirets |
| Il n'y a pas de pack.json (`no_manifest`) | Mettre `pack.json` directement dans le dossier du pack |
| Son pack.json est mal écrit, ou un champ n'est pas valable (`bad_manifest`) | Corriger le champ indiqué. Sans champ indiqué, le JSON est mal écrit : souvent une virgule en trop ou un guillemet manquant. Les listes se comptent à partir de 0 : `atelier.animations.arrive.moves.1.at` est le `at` de la deuxième étape |
| Le texte serait illisible (`hard_to_read`) | Foncer le fond de `dark`, ou éclaircir celui de `light` |
| Il demande une version plus récente (`newer`) | Mettre Ledge à jour |
| Une image manque (`missing_image`) | Vérifier le nom de l'image, majuscules comprises |
| Un fichier n'est pas une image (`not_image`) | Réenregistrer l'image en PNG, WebP ou JPEG |
| Une image est trop lourde ou trop grande, ou toutes ensemble (`image_too_large`, `image_too_wide`, `pack_too_large`) | Réduire l'image, ou la passer en WebP |
| Un .zip contient un fichier qui n'est ni une image ni pack.json (`extra_file`) | Retirer ce fichier du .zip : un pack ne contient que des images et `pack.json` |
| Ce n'est pas un fichier .zip lisible (`not_zip`) | Refaire le .zip, sans chiffrement, avec le pack.json et les images à sa racine ou dans un seul dossier |
| Le pack de la galerie n'a pas été téléchargé entier (`download_failed`) | Réessayer ; si cela recommence, vérifier que la machine du daemon joint github.com et raw.githubusercontent.com |
| Son dossier n'a pas pu être lu (`unreadable`) | Vérifier les droits de lecture du fichier |
| Champs ignorés (`atelier.flor`) | Le pack marche, mais ce champ n'existe pas : corriger son orthographe |
