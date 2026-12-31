# Clip story: the Projects view (`sidebar-projects`)

Story approved by the owner on 2026-12-31 (relayed by Brainstorrming). Not recorded yet: that waits for the code review. The clip, its
spec and its manifest item then go in the folder of the release that ships the view. Look: `docs/mockups/sidebar-projets/index.html`, A. Rules: `README.md`.

## Manifest item

| | French (source) | English |
|---|---|---|
| `title` | La liste des projets, plus claire | The projects list, clearer |
| `text` | Chaque session montre son état et son sujet sans rien cacher. Un clic replie un projet, et les demandes hors de vue restent signalées. | Each session shows its state and topic with nothing hidden. A click folds a project, and requests out of view stay flagged. |

## Scene

Dark, French, simulated daemon, invented data. The frame (864×540) starts on the sidebar, 280 px wide, and does not leave it except
for step 5. Window low enough for the last project to be out of view.

- **Boutique**: Nova (at work, `feat/panier`), Ida and Pim on the shared branch `feat/paiement` (Pim waits for an approval), Otto (finished).
- **Site vitrine**: Echo (at work, `main`), Léa (available).
- **Application mobile**: Tom, who asks a question, below the fold.

## Steps (about 25 s)

| # | On screen | Caption |
|---|---|---|
| 1 | The list at rest. Rings turn for Nova and Echo, « Accord » shows on Pim. | Chaque session montre son état et son sujet |
| 2 | The pointer goes over Pim: the actions come under « Accord », which stays readable. | Au survol, les actions ne cachent plus l'état |
| 3 | A click on « Boutique »: it folds, its counts appear, « + » does not move. A second click opens it. | Un clic replie un projet et affiche ses compteurs |
| 4 | « ↓ 1 demande » at the foot of the list. A click: the list scrolls to Tom, « Question » in sight. | Une demande est hors de vue ? Un clic t'y emmène |
| 5 | « Affichage » opens. « Masquer ce qui est fini » is switched off: Otto shows. | Règle la liste dans « Affichage » |
| 6 | The pointer rests on « Nouvelle session » and its `Ctrl N`. End. | « Nouvelle session » reste toujours en haut |
