# Settings families and compact « Nouvelle session » Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one Ledge session per plan, reviewed by the Ledge session Relecteur after each lot). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group Settings by family with a search and discreet scrollbars, and turn the launch window into message first, then three buttons.

**Architecture:** Settings keeps its section components; a family list, a search context read by `Row`/`Card`, and new CSS wrap them. `LaunchModal` keeps its state and effects; its form body is split into a project menu, an agent menu and a footer. No protocol change.

**Tech Stack:** React 19, TypeScript, Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-31-roles-design.md` §5.5 and §5.7. **Mockup:** `docs/mockups/roles/refonte.html` (tabs 1 and 3).

**Branch:** `feat/settings-families`.

## Global Constraints

- Spec approved 2026-12-31 by the owner; a point it settles is not reopened. Reference code: `kl/main` 495c008ba.
- Read `AGENTS.md` and the `AGENTS.md` of each folder touched. Node 24. No new dependency.
- Code, comments and commits in English (Conventional Commits, ending with the Co-Authored-By line of your harness). UI strings in `src/i18n/{fr,en}.ts`; French uses « vous » in Settings, correct accents and typographic apostrophes.
- Commit on your own branch only. No push, PR, merge, release, `git stash`, or write outside your worktree. Never touch the real `~/.ledge` or restart the owner's daemon: tests use a temporary `LEDGE_HOME`-style dir as the existing ones do.
- One heavy suite (full vitest, e2e, build) at a time on this PC: ask Brainstorrming for the token (`ledge send`), run with `--maxWorkers=3`, give it back. Targeted test files need no token.
- No setting is removed, renamed or reset; deep links (`{type:'settings', section}`), alert dots, the « nouveau » pill, Escape layers and the `noBack` tab keep working.
- Page column at most 820 px, centred; nav 232 px. Under 1040 px of page width a row's control goes under its label; a lone switch stays on the line.
- The launch window is 680 px wide. A role is **not** part of this plan (plan 3), but leave its button's place first in the row.
- Check every screen with zoomed Playwright screenshots, dark and light, French and English.

## Review Focus

- Search matching nothing: an explicit « Aucun réglage de ce nom. », and clearing the field gives the previous section back.
- A deep link to a section while a search is typed: the search clears and the section shows.
- Many projects and folders, or a long project name: the project menu scrolls, the button truncates, the row never overflows.
- Escape with a launch menu open closes the menu only; a second Escape closes the window; the typed message is never lost by opening a menu.
- An agent's machine goes offline with the menus open: the form moves to an online row as today and « Lancer » says why when none is left.

---

### Task 1: Families in the settings nav

**Files:** Create `apps/desktop/src/settings/families.ts`. Modify `apps/desktop/src/nav/state.ts` (`SECTIONS` order), `settings/SettingsPage.tsx`, `i18n/{fr,en}.ts`, `styles/settings.css`. Test `apps/desktop/test/settings-page.test.tsx`.

**Interfaces — Produces:** `export type FamilyId = 'display' | 'alerts' | 'agents' | 'devices' | 'input' | 'ledge'`; `export const FAMILIES: readonly { id: FamilyId | null; sections: readonly SectionId[] }[]`; `t.settings.families: Record<FamilyId, string>`.

- [ ] **Step 1: Failing test** « the sections by family, in order »:
```ts
expect(FAMILIES).toEqual([
  { id: null, sections: ['general'] }, { id: 'display', sections: ['appearance', 'workspace', 'island'] },
  { id: 'alerts', sections: ['notifications', 'sounds'] }, { id: 'agents', sections: ['projects', 'notes', 'openrig'] },
  { id: 'devices', sections: ['machines', 'mobile'] }, { id: 'input', sections: ['dictation', 'shortcuts'] }, { id: 'ledge', sections: ['about'] }]);
expect(FAMILIES.flatMap(f => f.sections)).toEqual([...SECTIONS]);
```
And, rendered in French: group headings « Affichage, Alertes, Agents, Appareils, Saisie, Ledge » (English: Display, Alerts, Agents, Devices, Input, Ledge); each is a `role="group"` labelled by its title and no button; a family whose sections are all hidden (native Windows, no OpenRig) has no title.
- [ ] **Step 2:** `pnpm --filter desktop exec vitest run test/settings-page.test.tsx` → FAIL (no `families`).
- [ ] **Step 3:** Implement. `SECTIONS` takes the family order. Existing dots, pill and filters stay on their buttons.
- [ ] **Step 4:** Same command → PASS; run every `test/settings-*.test.tsx` → PASS.
- [ ] **Step 5:** Commit `feat(desktop): group the settings by family`.

### Task 2: Blocks, rows and page width

**Files:** Modify `settings/controls.tsx` (`Card`), `styles/settings.css`, and section files only where a row needs `stack` or a card needs splitting as in the mockup (General: Démarrage, Sessions, Limites, Mises à jour). Test `test/settings-page.test.tsx`, `test/settings-general.test.tsx`, `e2e/settings.spec.ts`.

- [ ] **Step 1: Failing tests:** `Card` renders its `h2` before (outside) the bordered block, still naming the section by `aria-labelledby`; General has cards named « Démarrage », « Sessions », « Limites », « Mises à jour » which together hold every row label it has today (write today's list as a literal array in the test).
- [ ] **Step 2:** Run both files → FAIL.
- [ ] **Step 3:** Implement: DOM `section.set-card > h2 + p.set-card-note? + div.set-box > div.set-rows`. Container query at 1040 px for the stacked control.
- [ ] **Step 4:** Run → PASS. Screenshot all 14 sections dark and light, compare with the mockup, fix what differs.
- [ ] **Step 5:** Commit `feat(desktop): lay the settings out in blocks`.

### Task 3: « Chercher un réglage »

**Files:** Create `settings/search.ts`, `settings/SearchContext.tsx`. Modify `settings/controls.tsx`, `SettingsPage.tsx`, i18n. Test create `test/settings-search.test.tsx`.

**Interfaces — Produces:** `plain(s: string): string` (NFD, no diacritics, lower case); `settingsIndex(t: Messages): Record<SectionId, readonly { label: string; hint?: string }[]>` (static strings, card titles included); `matches(query: string, label: string, hint?: string): boolean`; `SettingsSearch: Context<string>` (`''` = no search).

- [ ] **Step 1: Failing tests:** `matches('échelle', 'Echelle de l’interface')` true; « limite » finds General and Workspace with their counts as text in the nav; sections without a match are not listed; the page shows only matching rows, the match in `<mark>`; a card whose title matches shows all its rows; a card with no row left is absent; « zzz » shows « Aucun réglage de ce nom. » (« No setting by that name. »); Escape in the field clears it before leaving Settings; a dispatched `settings` section clears it. Coverage test: render each section and assert every `.set-label` it shows is in `settingsIndex` for that section.
- [ ] **Step 2:** `vitest run test/settings-search.test.tsx` → FAIL.
- [ ] **Step 3:** Implement. `RowFrame` and `Card` read the context; the first matching section opens when the current one has none. Sentence: « 2 réglages trouvés pour « limite ». » / « 1 réglage trouvé pour … ».
- [ ] **Step 4:** Run it and `test/settings-*.test.tsx` → PASS.
- [ ] **Step 5:** Commit `feat(desktop): search the settings`.

### Task 4: Discreet scrollbars

**Files:** Modify `apps/desktop/src/styles/app.css` (not `packages/ui/src/styles/base.css`, which it imports: the notch and phone share it). Test `e2e/settings.spec.ts`.

- [ ] **Step 1: Failing e2e:** `.settings-scroll` computed `scrollbar-color` starts with a fully transparent thumb with the pointer outside, a visible one when hovered and when a control inside has keyboard focus; `scrollTop` changes with the wheel.
- [ ] **Step 2:** Run that test → FAIL.
- [ ] **Step 3:** `* { scrollbar-width: thin; scrollbar-color: transparent transparent }`, and on `:hover`/`:focus-within` `color-mix(in srgb, var(--muted-foreground) 40%, transparent) transparent`; exclude `.xterm` and its descendants; keep the `scrollbar-width: none` rules winning. In `forced-colors` leave the system's.
- [ ] **Step 4:** Run → PASS. Screenshot Settings, the thread and Tasks, at rest and hovered.
- [ ] **Step 5:** Commit `feat(desktop): hide the scrollbars until hovered`.

### Task 5: An optional first message

**Files:** Modify `packages/fleet/src/launch.ts`, `apps/desktop/src/launch/{send.ts,LaunchModal.tsx}`. Test `apps/desktop/test/launch-model.test.ts`, `test/ide/launch-modal.test.tsx`.

**Interfaces — Produces:** `missingOf(f: LaunchForm, machines: readonly MachineState[], o?: { promptOptional?: boolean }): Missing | null`; `launchMessage` leaves `prompt` out when blank.

- [ ] **Step 1: Failing tests:** `missingOf({...form, prompt: ' '}, machines, { promptOptional: true })` is `null`, without the option `'prompt'`; `'prompt' in launchMessage({...form, prompt: ''}, 'Lu')` is false; the modal launches with an empty message (replace the two tests that forbid it); dictation that ends empty still launches nothing by itself.
- [ ] **Step 2:** Run both → FAIL. **Step 3:** Implement; `LaunchComposer` keeps its rule. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(desktop): let a session start without a first message`.

### Task 6: The compact launch window

**Files:** Create `launch/ProjectButton.tsx`, `launch/AgentButton.tsx`, `launch/LaunchButton.tsx`. Modify `launch/LaunchModal.tsx`, its stylesheet, i18n. Test `test/ide/launch-modal.test.tsx`, `e2e/ide-launch.spec.ts`, `e2e/launch-name.spec.ts`.

**Interfaces — Produces:** `ProjectButton(p: { rows: readonly ProjectRow[]; row: ProjectRow | undefined; branch: string | null; onPick(r: ProjectRow): void; onNewProject(): void })`; `AgentButton(p: { tools: readonly Tool[]; tool: Tool; limitOf(t: Tool): ReturnType<typeof agentLimit>; onTool(t: Tool): void; blocked?: (t: Tool) => string | null; children: ReactNode })` (children: model, effort, OMP permissions, agy hint); `LaunchButton(p: { where: LaunchWhere; onWhere(w: LaunchWhere): void; busy: boolean; disabled: boolean })`.

- [ ] **Step 1: Failing tests:** at opening the message field has the focus, with the placeholder « Que doit faire l’agent ? Facultatif : il peut aussi attendre votre premier message. »; below it, in order, the project button (« Berth ⎇ main ») and the agent button (« Claude Code »); no model, effort, limit or « Ouvrir » is shown until a menu opens; the agent menu lists the agents with their limit, then Modèle, Effort, and Permissions for OMP only; choosing an agent keeps the menu open, Escape closes it alone; at the usage threshold (`p.usage.threshold`) the agent button carries « limite 91 % »; the arrow beside « Lancer » offers « Lancer dans le groupe actif » and « Lancer à droite », and the button's name follows; a refused launch, a timeout, a missing agent and an offline machine say what they say today, in the footer (`role="alert"`). Port every other existing test of the file: same behaviour, new way in.
- [ ] **Step 2:** Run the file → FAIL.
- [ ] **Step 3:** Implement. Keep all of `LaunchModal`'s state, effects, dictation and name-in-title code. Menus reuse `shell/Menu` where a menu of items suffices; the agent one is a non-modal dialog, since it holds a combobox. Menus stay inside the window at 600 px of height.
- [ ] **Step 4:** Run the file, `test/launch*.test*`, then the two e2e specs → PASS. Screenshots: closed, each menu, OMP, an error; dark and light.
- [ ] **Step 5:** Commit `feat(desktop): make the launch window compact`.

### Task 7: Lot check

- [ ] `pnpm --filter desktop typecheck`; with the token, the full desktop vitest, then `test:e2e`. Update `docs/guides/ledge-guide.md` (Settings families, launch window). Commit `docs: describe the new settings and launch window`. Finish the Ledge task with the head commit and the exact results.
