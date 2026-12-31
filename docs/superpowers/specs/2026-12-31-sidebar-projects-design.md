# The sidebar's Projects view: a lighter tree

Approved by the owner on 2026-12-31: direction A of `docs/mockups/sidebar-projets/index.html`, and a click on a project folds it.
The mockup is the reference for the look, light and dark; this page says what it does not show.

## Why

Opening a session is the main gesture, yet the only « + » in sight created a project: the owner kept clicking it by mistake.
The tree also spends one line per branch, does not say who is working, and hides « Accord » under the hover icons.

## Approaches

- **A, a lighter tree (chosen).** The person's projects in their order. Keeps every current function.
- B, by state. Shows first what waits, but rows move on their own and the order set by hand is lost.
- C, one project at a time. Calm, but one more click between projects, and their order can no longer be set there.

## What changes

1. **Header.** « Projets » and one button, « Affichage ». The five icons go, « Nouveau projet » included.
2. **« Nouvelle session »**, a full-width neutral button under the header, with `Ctrl N`. It opens the launch window without a project. It stays when the list is empty and replaces that box's own button.
3. **Affichage menu.** « Masquer ce qui est fini » (H, with the number of projects it hides), « Grouper par branche » (B), « Vue dense » (D), « Tout replier », « Tout déplier », « Gérer les projets… » (Réglages › Projets). The stored preferences (`desktop.sidebar`) keep their keys and defaults.
4. **Project row.** A click anywhere on it folds or unfolds. « + » is always visible, in its own column. The counts show only while it is folded. « Voir dans l'Atelier » moves to its context menu, and « Écrire à tout le projet… » is only there.
5. **Branches.** With grouping on, a branch has a heading only when at least two visible sessions share it, placed at the first of them; an empty branch never shows. Otherwise the branch follows the session's name, muted, and gives way first. `main`, `master` and `trunk` are branches like any other (the owner, 2026-12-31). « wt » moves to the tooltip.
6. **Session row.** First line: name, branch, marks, then its state: the « Accord », « Question » or « Erreur » tag, a turning ring while it works, else its age. Second line: the topic, on the whole width. The ring stands still with reduced motion.
7. **Hover actions** sit on the second line, never over a tag. In the dense view they sit left of it.
8. **Finished sessions**: « 1 terminée » at the project's end opens them.
9. **Requests out of view**: a pill « ↓ 2 demandes » (or « ↑ ») scrolls to the nearest one. A folded project counts as the place of its requests.
10. **Scrollbar**: thin, shown only while the pointer or the focus is in the list, its room always kept.

## What does not change

Keys (arrows, F2, E, Suppr, Alt ↑ / ↓ / Début, Alt ↓ outside the tree), Ctrl + click, Shift + click, dragging, nicknames,
sub-agents, context gauge, routine clock, background command, machine marks and notes, « Réunir », Archives, the narrow rail.
Projects without a live agent stay out of the list while H is on, without a row that says so (the owner, 2026-11-09): the menu gives the number.

## Not in scope

The daemon and the protocol, the other sidebar views (Tâches, MR et PR), the launch window itself (`feat/roles`).

## Checks

- Tests to update: the sidebar's vitest files and `sidebar*.spec.ts`, `projects-eye-visual.spec.ts`, `project-folders.spec.ts`, which read the header's icons and the click on a project.
- New tests: a click on a project folds it and leaves the open session in place; one heading for a shared branch, none for a branch of one; hover never covers a tag; « + » visible without hover.
- Zoomed captures at 248 px, light and dark, usual, long and empty lists.
- French and English texts. The two overlaps seen in 0.96.0 (`atelier-tree.css:41`, `sidebar.css:84`) go with the new row.
