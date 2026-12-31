# Rôles : l'équipe

Coordination : Brainstorrming. L'utilisateur a approuvé le document et demandé cette équipe le 31 décembre 2026.

| Session | Travail | Dossier, branche |
|---|---|---|
| Dev-Desktop | plan 1, puis plan 3 (tâches 1 à 3) | `.worktrees/settings-families`, `feat/settings-families` |
| Dev-Daemon | plan 2, puis plan 3 (tâche 4) | `.worktrees/roles-daemon`, `feat/roles-daemon` |
| Dev-Projets | vue Projets de la sidebar, proposition A choisie par l'utilisateur (conçue par Sidebar, archivée) | `.worktrees/docs-sidebar-projets`, `feat/sidebar-projects` |
| Relecteur-Ledge | relit chaque lot, ne corrige rien | `.worktrees/roles-review`, sans branche |

- `feat/roles` est la branche commune. Brainstorrming y fusionne un lot une fois accepté par Relecteur-Ledge ; personne d'autre n'y écrit.
- Points de revue : plan 1 après la tâche 4 et après la tâche 7 ; plan 2 après la tâche 6 et après la tâche 9 ; plan 3 après chaque tâche. À ce moment, le développeur confie une tâche Ledge à Relecteur-Ledge (commit de base, commit de tête, résultats exacts) et continue la suite sans attendre.
- Un constat bloquant ou important se corrige avant la fusion. Après deux allers-retours sur le même point, Brainstorrming tranche.
- Mémoire : le PC en a manqué le 31 décembre à 15 h 16 et a tué une session. Tout `tsc`, `vitest`, `playwright` ou build passe par le verrou commun, un à la fois : `flock /tmp/claude-1000/ledge-roles.lock <commande>`, avec `--maxWorkers=2` au plus pour vitest. Un test qui dépasse son délai sous charge se relance seul avant de conclure.
- Two queues since 16:40: `/tmp/claude-1000/ledge-roles-petit.lock` for typecheck, lint and vitest on named files with `--maxWorkers=1` (3 minutes at most, once more than 3000 MB are available); `ledge-roles.lock` for Playwright, builds and full suites, the latter with the coordinator's token.
- Un seul jeton pour les suites lourdes : le demander à Brainstorrming, le rendre aussitôt. Le PC a peu de mémoire libre : arrêter ses serveurs et navigateurs, et eux seuls. Pas de sous-agents en parallèle.
- Aucun push, PR, merge, release ni redémarrage du daemon de l'utilisateur. Une question qui change le produit va à Brainstorrming, qui la pose à l'utilisateur.
- Session presque pleine : écrire où on en est dans la tâche, et le dire à Brainstorrming.
