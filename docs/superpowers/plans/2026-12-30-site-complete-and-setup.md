# Complete site and setup page: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the home page of kl-ledge.dev tells all of Ledge 0.92.1, and a second page walks through every setup, in French and English.

**Architecture:** `apps/site` stays a static Astro site. A page is `(kind, locale)`; `Base` and `TopBar` take the kind, so canonical, `hreflang`, language switch and sitemap follow. The setup page is data (`src/data/setups.ts`: ids, anchors, commands) crossed with copy (`src/i18n/setup.{fr,en}.ts`), rendered by one generic component. A link checker runs on `dist/` at the end of every build.

**Tech Stack:** Astro, TypeScript, plain CSS, Playwright captures from `apps/desktop/e2e` and `apps/overlay/e2e`, ffmpeg.

**Spec:** `docs/superpowers/specs/2026-12-30-site-complete-and-setup-design.md`

## Global Constraints

- No site code before the owner approves the mockup (Task 1).
- French is the typed source, English is typed against it, same keys. The site says « vous ».
- No React at runtime, no import from the daemon, `@ledge/protocol` or the apps. Everything reads with JavaScript off.
- Commands and setting names are copied from the spec's sources of truth, never from memory.
- Real captures only, fake data, no private machine name, account or address. What's up clips are not reused.
- On phones, Desktop captures keep the whole window with a sideways scroll.
- `/#installer` and `/fr/#installer` keep working. `/en/` keeps redirecting to `/`.
- Node 24. No push, pull request, merge or `production` without the owner's go.

## Review Focus

- A visitor lands on `/fr/installer/#relais` from a sent link: the section is in view below the top bar (Task 3).
- A language switch from the setup page leads to the setup page in the other language, not to the home page (Task 2).
- A long command on a 360 px phone scrolls inside its block; the page itself never scrolls sideways (Task 3).
- The copy button where the clipboard is refused: the command stays selectable and the button does not claim success (Task 3).
- A visitor with reduced motion or no JavaScript sees the first of five moments and all setup steps (Tasks 3 and 4).

## Files

| File | Role |
| --- | --- |
| `apps/site/mockup/Accueil.html`, `Installer.html` | The approved mockup, new reference. `Main.dc.html` and `assets.json` are removed once approved. |
| `apps/site/src/i18n/index.ts` | `PageKind`, `pathOf` |
| `apps/site/src/i18n/setup.fr.ts`, `setup.en.ts` | Copy of the setup page |
| `apps/site/src/data/setups.ts` | Order, anchors and commands of the setups |
| `apps/site/src/components/SetupPage.astro`, `SetupSection.astro`, `Command.astro` | The setup page |
| `apps/site/src/pages/install/index.astro`, `pages/fr/installer/index.astro` | Its two addresses |
| `apps/site/src/scripts/copy.ts` | The copy button |
| `apps/site/scripts/check-links.mjs` | Fails on a dead internal link, anchor or media file |
| `apps/site/capture/zz-missions-video.spec.ts`, `zz-browser-video.spec.ts`, `zz-packs-video.spec.ts`, `zz-settings-stills.spec.ts` | New captures |

---

### Task 1: Mockup of both pages, in French

**Files:** Create `apps/site/mockup/Accueil.html`, `apps/site/mockup/Installer.html`.

- [ ] **Step 1:** Write both as standalone HTML using the values of `src/styles/tokens.css` and the site's existing media by relative path. All final French copy is in them. A capture not recorded yet is a What's up poster labelled « capture à refaire ».
- [ ] **Step 2:** Compare every command and setting name in `Installer.html` with its source in the spec's table.
- [ ] **Step 3:** Screenshot at 1440, 820 and 390 px; look at each and fix overflow, overlap and alignment.
- [ ] **Step 4:** Commit `docs(site): mockup of the complete home page and the setup page`.
- [ ] **Step 5: STOP.** Show the owner both pages. Continue only on their approval; put their changes in the mockup first. Then delete `Main.dc.html` and `assets.json`.

### Task 2: Two kinds of page, and a link checker

**Files:** Create `scripts/check-links.mjs`, both `installer`/`install` page files, a first `SetupPage.astro` (title only). Modify `src/i18n/index.ts`, `src/layouts/Base.astro`, `src/components/TopBar.astro`, `HomePage.astro`, `src/pages/sitemap.xml.ts`, `package.json`.

**Interfaces, produces:**
- `type PageKind = 'home' | 'install'`
- `pathOf(kind: PageKind, locale: Locale): string` giving `/`, `/fr/`, `/install/`, `/fr/installer/`. It replaces `locales[l].path`.
- `Base` and `TopBar` take `page: PageKind`. `Base` takes its title and description from `t.meta[page]`.

- [ ] **Step 1:** Write `check-links.mjs`: for every `dist/**/*.html`, each `href`, `src` and `poster` starting with `/` or `#`, or with the site's own origin, must resolve to a file in `dist/` and, with a fragment, to an `id` in that file. Prints each failure as `page: link`, exits 1 if any. Set `build` to `astro build && node scripts/check-links.mjs`.
- [ ] **Step 2:** Add `href="#nulle-part"` to `Footer.astro`, run `pnpm --filter @ledge/site build`. Expected: exit 1 naming `#nulle-part`. Remove it; expected: exit 0.
- [ ] **Step 3:** Add `PageKind` and `pathOf`, the two pages, and pass `page` through. From the setup page, the top bar's section links point to the home page of the same language (`/fr/#openrig`).
- [ ] **Step 4:** Build, then check `dist/fr/installer/index.html`: canonical `https://kl-ledge.dev/fr/installer/`, alternates `en` → `/install/`, `fr` → `/fr/installer/`, `x-default` → `/install/`; the EN link of the switch is `/install/`. `sitemap.xml` lists four URLs.
- [ ] **Step 5:** `pnpm --filter @ledge/site typecheck`: 0 errors. Commit `feat(site): a second page, and a build that refuses dead links`.

### Task 3: The setup page

**Files:** Create `src/data/setups.ts`, `src/i18n/setup.fr.ts`, `setup.en.ts`, `SetupSection.astro`, `Command.astro`, `src/scripts/copy.ts`. Modify `SetupPage.astro`, `src/scripts/main.ts`, `src/styles/site.css`, both catalogues (`setup` key).

**Interfaces, produces:**
```ts
type SetupId = 'windows' | 'phone' | 'server' | 'relay' | 'terminal' | 'openrig' | 'dictation' | 'noWsl' | 'update' | 'help';
interface SetupDef { id: SetupId; anchor: Record<Locale, string>; commands: Record<string, string>; preview?: true }
export const setups: readonly SetupDef[];   // in the spec's order, anchors from the spec's table
// Copy of one setup; `command` names a key of the same setup's `commands`.
interface SetupCopy { title: string; card: string; gives: string; needs: string[]; steps: { title: string; text: string; command?: string }[]; check: string; checkCommand?: string }
```
`update` and `help` are lists of titled entries in the same `steps` shape, without `needs` or `check` shown.

- [ ] **Step 1:** Write `setups.ts` and `setup.fr.ts` from the approved mockup, then `setup.en.ts` typed against it. A `command` that names no key throws at build time, as `rich()` does for a hole.
- [ ] **Step 2:** Write the components: the « Quel est votre cas ? » cards, the sticky contents list at 1000 px and wider, the sections, « Aperçu » on `noWsl`. Sections get `scroll-margin-top` equal to the top bar's height plus 24 px. Code blocks have `overflow-x: auto` and `tabindex="0"`.
- [ ] **Step 3:** `copy.ts` adds the button (so none without JavaScript), writes with `navigator.clipboard.writeText`, says « Copié » for 2 s on success only, and on refusal selects the command's text.
- [ ] **Step 4:** Build. Then with Playwright on `astro preview`: `/fr/installer/#relais` has its heading inside the viewport and below the bar; at 360 px `document.documentElement.scrollWidth <= innerWidth`; with the clipboard rejected the button never reads « Copié »; with JavaScript off every setup's steps are visible.
- [ ] **Step 5:** In a throwaway container with its own `LEDGE_HOME` and an explicit subnet, run the commands of `terminal` and the server half of `server`, up to `ledge status`. Note what could not run (systemd, real SSH) for the pull request.
- [ ] **Step 6:** Commit `feat(site): the setup page, one section per configuration`.

### Task 4: The home page's text and sections

**Files:** Modify `src/i18n/fr.ts`, `en.ts`, `Hero.astro`, `Showcase.astro`, `OpenRig.astro`, `AgentsTalk.astro`, `AndAlso.astro`, `Security.astro`, `Install.astro`, `src/scripts/showcase.ts` only if five tabs need it, `site.css`.

**Interfaces, consumes:** `setups`, `pathOf`. **Produces** the media names Task 5 records: `browser.mp4` + `desktop-browser.png`, `packs.mp4` + `desktop-packs.png`, `missions.mp4` + `desktop-missions.png`, `mascot-bot-agy.png`.

- [ ] **Step 1:** Put the approved mockup's copy in `fr.ts`, then `en.ts`. `also` becomes `groups` of `{ title, items: { term, text }[] }` for the spec's four groups. `install.notes` goes.
- [ ] **Step 2:** `Showcase`: five moments in the order Lancer, Décider, Relire, Prendre la main, Personnaliser; the first is the one built into the page. The text on the browser says it is for agents on this machine.
- [ ] **Step 3:** `OpenRig` around Missions with the facts Missions, Topologie, Spécifications, Infrastructure. `Install` keeps its three steps and `id="installer"`, then one link per setup built from `setups`.
- [ ] **Step 4:** `grep -rn "ne touche à rien\|touches nothing\|vue Rigs" apps/site/src` returns nothing. Until Task 5, the new media names point to copies of the mockup's posters so the build's link check passes.
- [ ] **Step 5:** Typecheck and build pass. Commit `feat(site): the home page tells Ledge as it is at 0.92`.

### Task 5: Captures

**Files:** Create the four specs listed above and their `run-*.sh` entries. Modify `capture/zz-stills.spec.ts`, `zz-video.spec.ts`, `public/media/**`. Delete `zz-rig-video.spec.ts`, `run-rig.sh`, `rig.mp4` and `desktop-rigs.png` once unused.

- [ ] **Step 1:** Re-run the existing Desktop stills and videos in both languages; repair specs that the current app broke. Compare old and new side by side; replace what changed.
- [ ] **Step 2:** Record Missions, browser and packs from the stories of `docs/whats-up/{0.86.0,0.92.0,0.90.0}/*.spec.ts`, without captions, in both languages.
- [ ] **Step 3:** Record the stills Réglages › Machines, Accès mobile (code to compare) and Dictée, both languages, and the Antigravity mascot as `capture/bots2.mjs` does for the others.
- [ ] **Step 4:** Run the island and phone captures and compare; replace only what differs. Do the same for the TUI sprite.
- [ ] **Step 5:** Open every new image and one frame of every new video: right language, no private data, nothing cut. Check `git status` shows no `zz-*` file left in an `e2e/` folder.
- [ ] **Step 6:** No placeholder poster is left. Build. Commit `chore(site): captures of Ledge 0.92, French and English`.

### Task 6: Proof and documentation

**Files:** Modify `apps/site/AGENTS.md`, `apps/site/README.md`, `docs/guides/multi-machine.md` (settings path; remote updates).

- [ ] **Step 1:** Update the two site files: four pages, the setup data, the link checker, the new mockup reference. Correct the two outdated lines of `multi-machine.md`.
- [ ] **Step 2:** Re-read each command and setting name of `setup.fr.ts` and `setup.en.ts` against its source and the app's catalogues (`apps/desktop/src/i18n/{fr,en}.ts`), so the English page gives the English names.
- [ ] **Step 3:** Screenshots of the four pages at 1440, 820 and 390 px from `astro preview`; compare the French ones with the mockup.
- [ ] **Step 4:** Typecheck, build, `pnpm lint`. Commit `docs(site): the site's guide follows its two pages`.
- [ ] **Step 5: STOP.** Give the owner the local address, what was not replayed, and ask for the go to push and open the pull request.
