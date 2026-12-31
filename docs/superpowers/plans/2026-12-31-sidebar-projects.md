# The sidebar's Projects view: plan

Design: `docs/superpowers/specs/2026-12-31-sidebar-projects-design.md`. Look: `docs/mockups/sidebar-projets/index.html`, direction A.
Branch `feat/sidebar-projects`. Tests first, one commit per task. Heavy commands go through `flock /tmp/claude-1000/ledge-roles.lock`.
`src/settings` and `src/launch` belong to Dev-Desktop.

## 1. Grouping and order (`model.ts`, `reorder.ts`, `useReorder.ts`)

- `treeItems(sessions, grouped)`: the rows of a project in its order. A branch shared by two shown sessions or more is one block, at the
  first of them; `main` as any other branch. « Sans projet » never makes one.
- A move goes by unit: a session alone, or a whole block. Inside a block, a session moves among its sessions. The order sent is the
  one on screen, the hidden sessions keeping their places. A drop on a block's heading lands before it, on its sessions after it.

## 2. Header, « Nouvelle session », Affichage (`ProjectsHeader.tsx`, `Menu.tsx`, `Sidebar.tsx`)

- The header and the button leave the scrolled list. `Menu` learns `menuitemcheckbox`. H, B and D still answer from the header.
- Project menu: « Voir dans l'Atelier » and « Nouveau projet… » join it.

## 3. Rows (`Tree.tsx`, `sidebar.css`, `atelier-tree.css`)

- Project: the row's button folds it; « + » has its own column; the counts only while folded.
- Session: a grid whose first line holds the name, the branch, the marks and the state, its second the topic. The hover actions have
  their own cell, so nothing can cover a tag. The branch hides when it has no room for three characters.
- The tree's tab stop is the folded heading that holds the open session, when there is one.

## 4. Requests out of view and scrollbar (`RequestsPill.tsx`)

- Rows that wait carry `data-waits`; the pill counts those out of the list's view and scrolls to the nearest.

## 5. Checks

- Vitest: the sidebar's files. Playwright: `sidebar*`, `reorder`, `atelier-explorer`, `projects-eye-visual`, `context-menus`,
  `background-work`, `proposals`, `shell`, `ide-settings-atelier`.
- `sidebar-projects-visual.spec.ts`: usual, long and empty lists, hover, menu and dense, 248 px, light and dark, beside the mockup's.
- The clip's story in `docs/whats-up/next-sidebar-projects.md`, not recorded before the owner approves it.
