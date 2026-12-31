# Role screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one Ledge session per plan, reviewed by the Ledge session Relecteur after each lot). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit roles in Settings, launch with one, and accept proposals in Desktop and on the phone.

**Architecture:** Screens over plan 2's messages: one store hook reads `role.list` and reloads on `role.changed`. A proposal is judged on its role's page; Tasks links to it. Tasks 1 to 3 are Desktop; task 4 is the phone and its gateway.

**Tech Stack:** React 19, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-roles-design.md` §5.4, §5.6, §5.7. **Mockups:** `docs/mockups/roles/refonte.html` (tab 2, tab 3's role menu), `docs/mockups/roles/ledge-roles.html` (phone).

**Starts when:** plans 1 and 2 are accepted by the reviewer and merged into `feat/roles`. **Branches:** `feat/roles-desktop` (tasks 1 to 3), `feat/roles-phone` (task 4).

## Global Constraints

- Spec approved 2026-12-31 by the owner; a point it settles is not reopened. Reference code: `kl/main` 495c008ba.
- Read `AGENTS.md` and the `AGENTS.md` of each folder touched. Node 24. No new dependency.
- Code, comments and commits in English (Conventional Commits, ending with the Co-Authored-By line of your harness). UI strings in `src/i18n/{fr,en}.ts`; French uses « vous » in Settings, correct accents and typographic apostrophes.
- Commit on your own branch only. No push, PR, merge, release, `git stash`, or write outside your worktree. Never touch the real `~/.ledge` or restart the owner's daemon: tests use a temporary `LEDGE_HOME`-style dir as the existing ones do.
- One heavy suite (full vitest, e2e, build) at a time on this PC: ask Brainstorrming for the token (`ledge send`), run with `--maxWorkers=3`, give it back. Targeted test files need no token.
- Copy from the mockup: « Rôles », « À valider », « Partout », « Règles du projet », « Là où il change », « Versions précédentes », « Nouveau rôle ».
- A machine whose daemon lacks `roles` gets neither the section's editor (say to update it) nor the launch button.

## Review Focus

- A role changed elsewhere (an accepted proposal, an editor) while the page has unsaved changes: nothing is lost; the page says so and lets the owner keep theirs or reload.
- Leaving a changed page by the nav, Escape, a tab close or a deep link asks once.
- Role + rules just over 5,000: the count is shown and « Enregistrer » says why it is disabled, naming the project that overflows.
- A role that forbids the current agent: the agent changes visibly, and going back to « Sans rôle » gives the former agent back.
- A role, project name or proposal containing HTML or very long words is shown as text and wraps.

---

### Task 1: Settings › Rôles

**Files:** Create `apps/desktop/src/roles/{useRoles.ts,RoleList.tsx,RolePage.tsx,RoleProps.tsx}`, `styles/roles.css`. Modify `nav/state.ts` (`'roles'`, between `projects` and `notes`), `settings/families.ts`, `settings/search.ts`, `SettingsPage.tsx`, i18n. Test create `test/roles-settings.test.tsx`, `e2e/roles.spec.ts`.

**Interfaces — Produces:** `useRoles(client): { files: readonly RoleFile[]; supported: boolean; save(target, source, base): Promise<RoleResult>; remove(target, base): Promise<RoleResult>; history(target): Promise<readonly RoleVersion[]>; answer(task, choice, base): Promise<RoleResult> }`; it writes with `formatRole` and reads with `parseRole` (`@ledge/protocol`); nav action `{ type: 'settings', section: 'roles', role?: RoleTarget }`.

- [ ] **Step 1: Failing tests:** list blocks and rows as the mockup, an imposed tool as a tag, « Anciens rôles » and broken files with their error; opening a role; editing name, « quand », tools (a reason is required, « Enregistrer » disabled without one), autonomy, model per tool, text; saving sends the `base` read; `stale` keeps the draft; new role: its id from its name (accents dropped), a taken one refused; complement and rules pages; history and « Revenir à cette version »; delete names its complements; the page names this machine.
- [ ] **Step 2–4:** FAIL, implement, PASS; screenshots against the mockup, dark and light, French and English, 760 px too.
- [ ] **Step 5:** Commit `feat(desktop): edit roles in the settings`.

### Task 2: Judging a proposal

**Files:** Create `roles/ProposalCard.tsx`. Modify `tasks/TasksView.tsx`, `tasks/useTasksApi.ts`, `RolePage.tsx`. Test create `test/roles-proposal.test.tsx`.

- [ ] **Step 1: Failing tests:** the card shows author, reason, front matter changes in words, then the before/after; « Refuser », « Modifier », « Accepter »; accept sends the fingerprint displayed; `stale` redraws against the current text and says « Le rôle a changé entre-temps. »; a wider autonomy is flagged; two proposals on one role stack; the Tasks row opens the role's page; the settings nav shows a dot while one waits; a new role's proposal shows its whole text.
- [ ] **Step 2–4:** FAIL, implement (reuse the app's diff component), PASS. **Step 5:** Commit `feat(desktop): accept or refuse role changes`.

### Task 3: The « Rôle » button

**Files:** Create `launch/RoleButton.tsx`. Modify `LaunchModal.tsx`, `packages/fleet/src/launch.ts` (`LaunchForm.role: string | null`, sent as `role`), the session page's header, `settings/tool.ts` (sends `tool.default` when the owner chose one). Test `test/ide/launch-modal.test.tsx`, create `test/launch-role.test.tsx`.

- [ ] **Step 1: Failing tests:** first button « Rôle », « Sans rôle » by default; roles of the chosen machine and project; an imposed tool is taken and the others disabled with « Messager Teams ne tourne que sur Codex (besoin du connecteur Teams). »; the placeholder becomes « Quelle mission pour Relecteur ? »; changing machine or project drops a role it lacks and says so; the role's autonomy shows in the agent menu; a role's model applies until the owner picks one; the session page shows the role.
- [ ] **Step 2–4:** FAIL, implement, PASS. **Step 5:** Commit `feat(desktop): launch a session with a role`.

### Task 4: The phone

**Files:** Modify `packages/protocol/src/phone.ts`, `packages/ledge/src/mobile/{gateway.ts,project.ts}`, `apps/mobile/src/state/store.ts` and the screen that shows a note proposal. Test: the note proposal's own test files, extended.

- [ ] **Step 1: Failing tests:** the phone receives target label, why, before and after; `role.answer` `yes` needs an assertion bound to task, base and text, with its own purpose `role`; one for a note, or for another text, is refused; `no` needs none; `stale` shows the new text; an older phone sees a plain decision it cannot accept; no role text goes in a push notification.
- [ ] **Step 2–4:** FAIL, implement as `brain.answer`, PASS. **Step 5:** Commit `feat(mobile): accept or refuse role changes`.

### Task 5: « What's up ? » clips

- [ ] As `AGENTS.md` (« What's up ? » video) asks, one clip for the grouped settings and the compact « Nouvelle session » (Ctrl+N included), one for the roles. Write each story first; Brainstorrming has the owner approve it before the recording. Commit `docs(whats-up): show the roles and the new launch window`.

### Task 6: Whole check

- [ ] On `feat/roles` once merged: `pnpm typecheck`, `pnpm test`, desktop and mobile e2e, one after the other with the token. Then a final review of the whole branch against the spec.
