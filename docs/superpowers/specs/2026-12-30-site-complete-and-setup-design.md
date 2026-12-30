# The site tells all of Ledge, and how to set it up

Date: 2026-12-30. Status: approved by the owner on 2026-12-30. Target: `apps/site` (https://kl-ledge.dev), at Ledge 0.92.1.

## Intent

The owner's words: « il faudrait update la page web du site avec toutes les dernières updates », then « je veux une page plus
complete pour tout savoir sur ledge et savoir comment faire les différents setup ».

A visitor must be able to learn everything Ledge does, and set up each configuration by following the site alone. Today the
copy and most captures date from early December 2026. Installing is three steps and six notes; the rest is spread over
`README.md`, `docs/guides/` and `apps/relay/README.md`, partly in English only, partly in French only.

## Goals

1. The home page is true at 0.92.1 and names every major capability of Ledge.
2. A setup page covers each configuration from requirements to a check that it works.
3. Both pages exist in English and French, with the same content.
4. Each setup has its own address to send to someone.

## Non-goals

- A documentation site with a menu, search and a page per topic (approach C). The user guide stays on GitHub, linked.
- A changelog on the site: « Nouveautés » keeps opening the GitHub releases.
- Building Ledge from source, developing Ledge, publishing the relay, accounts mode with Postgres, Railway: they stay in the READMEs.
- Any change to Ledge itself.

## Anti-goals

- Promising what does not work or was not tried.
- A home page so long that installing gets lost at the bottom.
- Commands retyped from memory. Every command and setting name comes from the sources listed below.

## Approaches

- **A. Everything on the current page.** One link, but the page is already about 9,000 px high and would roughly double.
- **B. A fuller home page and one setup page.** Each has one job, and each setup has a link. Two pages to keep true.
- **C. A documentation site.** The most complete; too heavy to translate and maintain at the current pace of releases.

The owner picked **B** (2026-12-30). B can grow into C later.

## Home page (`/`, `/fr/`)

Same sections, same order, same design language (the Atelier's floor, coloured rooms, the tan table).

| Section | Change |
| --- | --- |
| Top bar | « Installer » opens the setup page. |
| Hero | Copy kept. Video and phone re-recorded. Agents shown: Claude Code, Codex, Cursor Agent, Antigravity CLI, OMP (Antigravity CLI is missing today and needs its mascot captured). |
| States | Unchanged. |
| « Une journée dans Ledge » | Five moments instead of three: Lancer, Décider, Relire, **Prendre la main** (the agent's browser, 0.92: only for agents on this machine, while the live view is on, and the copy says so) and **Personnaliser** (packs and their gallery). « Décider » shows the decision card and the agent's mode; « Lancer » mentions dictation. |
| OpenRig | Rewritten around **Missions**: ask for something, one card follows it from « À toi » to « Livré », answer from the card. Facts: Missions, Topologie, Spécifications, Infrastructure. New video on Missions. The phone still shows its Rigs tab, which is current. The note that OpenRig installs separately stays. |
| « Vos agents se parlent » | Kept; adds that an agent also writes to an agent on another machine (`ledge send VM:Otto`). |
| « Ledge s'occupe du reste » | Becomes the complete list, in four groups (below). |
| « La demande arrive là où vous êtes » | Texts checked against the guide; captures re-recorded only where the screen changed. |
| Security | Kept; adds that dictation stays on the PC. |
| « Installez-vous » | The three steps stay, for the common case. The six notes move to the setup page; in their place, one link per setup. |

The complete list:

- **Sessions**: archive and resume; context handoff; move and rename; sub-agents above the reply field; several windows and splits; readable terminals; dictation.
- **Le travail**: MR and PR; mockups opened in Ledge; tasks and decisions; routines; notes.
- **Vos machines**: servers over SSH; projects of another machine, one repository on two machines being one project; quotas of Claude Code, Codex, Cursor and Antigravity CLI.
- **À votre goût**: packs and gallery; themes and languages; sounds and Do not disturb.

The sentence « Vous regardez, Ledge ne touche à rien » about the browser is false since 0.92 and goes away.

## Setup page (`/install/`, `/fr/installer/`)

It opens on « Quel est votre cas ? »: one card per setup, each leading to its section. On a wide screen a table of contents
stays beside the text; on a phone the cards play that part. The page reads and works without JavaScript; copying a command
by a button is the only thing a script adds.

Every setup has the same four parts: **what you get, what you need, the steps, how to check it works**. Its main failure, when
there is one, links to « Ça ne marche pas ».

| # | Setup (anchor en / fr) | Content | Source of truth |
| --- | --- | --- | --- |
| 1 | Windows PC with WSL (`#windows` / `#windows`) | The common case. WSL2 with systemd, Node 22.13+, tmux, Git, an agent, Windows Terminal; `npm i -g @paradow/ledge && ledge setup`; the installer and its SmartScreen warning; `ledge claude`. Codex asks to trust the new hooks. Corporate proxy. Check: `ledge status`, « Local » online in Réglages › Machines. | `README.md`, How to install |
| 2 | Phone or tablet (`#phone` / `#telephone`) | Réglages › Accès mobile, choose the relay, sign in with GitHub; open the relay's address on the phone with the same account; compare the six-digit code; add to the home screen. Said first: the hosted relay is by invitation, otherwise setup 4. The phone acts on the PC it is linked to. | `docs/guides/ledge-guide.md`, Ledge mobile |
| 3 | A server over SSH (`#server` / `#serveur`) | Node 22.13+, tmux and Ledge on the server, `ledge setup` there; test `ssh <alias> 'bash -lc "command -v ledge"'` from WSL; Réglages › Machines › Ajouter une machine. SSH must already work without a question: a key that needs no typing and the server's host key accepted once (`BatchMode=yes`, `StrictHostKeyChecking=yes`). No port to open. | `docs/guides/multi-machine.md`, except its settings path and its line on remote updates, both out of date |
| 4 | Your own relay (`#relay` / `#relais`) | Domain, HTTPS proxy (Caddy example), GitHub OAuth App, `ledge-relay launch`, systemd unit, letting someone else in. | `apps/relay/README.md`, Run your own relay |
| 5 | Linux alone, in a terminal (`#terminal` / `#terminal`) | A Linux server without Windows: the same install command, then `ledge tui`; the phone can be linked from it. | guide, Ledge dans un terminal |
| 6 | OpenRig (`#openrig` / `#openrig`) | OpenRig is installed separately (link to openrig.dev), then `ledge setup` is run again so it gets its own service; the Missions connection needs OpenRig 0.8.1 or later; Ledge finds it, starts it, then « Connecter Ledge à OpenRig » in Missions, and optionally Ledge as coordinator. Updates and backups from Infrastructure. | guide, page OpenRig |
| 7 | Dictation (`#dictation` / `#dictee`) | Réglages › Dictée, model « Précis » 1.6 GB or « Léger » 490 MB, `Ctrl+Espace`. Needs a processor with AVX2; a graphics card helps. | guide, Dictée; `CHANGELOG.md` 0.82.x |
| 8 | Windows without WSL, preview (`#no-wsl` / `#sans-wsl`) | The second installer, for Claude Code and Codex. Labelled « Aperçu », with what the changelog says: not yet tried on a real PC without WSL. | `CHANGELOG.md` 0.84.0 |

Then two sections that are not setups:

- **Mettre à jour et désinstaller** (`#update` / `#mise-a-jour`): Desktop's button, which also updates the older daemons it is connected to, servers included; by hand, for a git clone or a machine without systemd; `ledge uninstall` and what it leaves.
- **Ça ne marche pas** (`#help` / `#aide`): Ledge Desktop does not find the daemon (wrong default distribution, WSL opened as root, port blocked), no systemd, corporate proxy, a server that does not connect, a session shown read-only.

Setup 1 is written for someone who has never opened Ledge. Setup 4 assumes someone who runs a server.

## Captures

Only real captures of the current app, never edited images, recorded with fake data through `apps/site/capture`, in French and
English. The « What's up ? » clips are not reused: their French captions are burned in.

- Re-record: the Atelier, session, launch and changes captures of Desktop, and the OpenRig video.
- New: Missions, taking control in the browser, choosing a pack.
- Island, phone and TUI: compared with the current app first, re-recorded only if they differ.
- The setup page shows three stills: Réglages › Machines, Réglages › Accès mobile with the code to compare, Réglages › Dictée.

## Constraints

- **Mockup first.** The site follows an owner-approved mockup. This work starts with a mockup of both pages in French, approved by
  the owner before any site code. It replaces `apps/site/mockup/Main.dc.html` as the reference.
- French is the typed source, English is typed against it; same keys in both. The site says « vous ».
- Static Astro, no React at runtime, no import from the daemon or the apps. Works with JavaScript off.
- On phones, Desktop captures show the whole window with a sideways scroll, never zoomed.
- Existing addresses keep working, `/#installer` included. The sitemap, canonical and `hreflang` tags cover the four pages.
- No private machine name, account or address in a text or a capture.
- Work happens on `feat/site-setup-page`, in its own worktree. Push, pull request and `production` each need the owner's go.
  Amplify publishes the site from `production`, so it goes live with a release, or when the owner asks.

## Done when

- `pnpm --filter @ledge/site typecheck` and `build` pass, and every internal link and anchor resolves in the four pages.
- Every command and setting name on the setup page was compared with its source of truth, and with the code where they disagree.
- Setups 1, 3 and 5's commands were run in a throwaway environment where possible; what could not be run is listed in the pull request.
- The setups that need a real phone, domain, PC or account (2, 4, 6, 7, 8, and the Windows half of 1) are compared with their sources, not
  replayed. They do not hold back publication; the owner gets the list and can try any of them.
- Screenshots at phone, tablet and desktop widths were checked, and the owner approved the pages locally.

## Left to the builder

Component split, how the setup copy is organised in the catalogues, the exact wording within the approved mockup, the order of
capture work, the length of videos (as short as the story allows).

## Calls made for the owner, to correct if wrong

1. Two pages, with setups as sections of one page rather than one page each.
2. Five moments in « Une journée dans Ledge », packs and the browser being the two new ones.
3. Mockups, dictation and routines are in the list, without a large capture of their own on the home page.
4. Setups that need real hardware or accounts are checked against the sources only.
5. The installer without WSL is on the setup page as a preview, not on the home page.

## Open, with the default used until the owner says otherwise

- How to get invited to the hosted relay: no contact is known, so the page says « sur invitation » first and points to setup 4.
- Whether the installer without WSL was tried on a real PC: not confirmed, so it stays « Aperçu ».
