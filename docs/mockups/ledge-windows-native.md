# Ledge Desktop on Windows without WSL: the native mode (lot 3)

Status: **approved by Guillaume on 2026-12-22 at 11:08Z, all (a)** (via pilot-lead, row `7ebf02e0`). His answers: « Tout ce qui
marche (Atelier, routines, tâches, dictée…) » · « Absentes » · « Absent pour l'instant » · « En premier dans Réglages › Général ».
Lot 3 is built from it after lots 1 and 2; a scene that changes on the way goes back to him.

Interactive page: `ledge-windows-native.html`. It runs the real Desktop of this branch on two simulated daemons: this PC (Windows,
no WSL) and an EC2 machine with OpenRig, reached over SSH. The bar on top switches between the 8 scenes, the theme and the language.
Sources: `windows-native/` (`build.mjs` lists every change swapped into Desktop). Captures: `ledge-windows-native-*.png`.

Who it is for: a product owner on a locked-down Windows PC, with no WSL and no admin rights. They install Ledge Desktop, launch and
follow Claude Code and Codex, answer them, type in their terminal, and see the EC2 machine's OpenRig seats.

References: the approved design `docs/superpowers/specs/2026-11-03-windows-native-design.md` and PRs #196 to #201 on
`archive/windows-native`; dev-back's split (`shared-docs/rigs/ledge-dev/windows-native/split.md`, approved by Guillaume: Desktop's
native mode is lot 3, the installer lot 4) and his answer on what runs natively (row `5ed81717`). All names, paths and texts in
the page are made up.

## 1. What changes, and what does not

Native mode starts when Windows has no WSL distribution. There is no setting. Desktop then starts Ledge itself on this PC (the
« daemon ») and keeps it running. Everything else is today's Desktop, with Windows paths (`C:\Users\…`).

The new French texts say « tu », as Desktop does.

Unchanged: the sidebar, the projects, the thread, the reply field, the decision cards, the « À toi » requests, the Atelier, the
routines, the tasks, the dictation, the usage, the notes. dev-back's reading of main says they work once lots 1 and 2 are done.

## 2. The scenes

| # | Scene | What it shows |
|---|---|---|
| 1 | Premier lancement | The notice above the editor while Ledge starts on this PC |
| 2 | Accueil | Today's home, with this PC's sessions (Claude Code, Codex) and the EC2's seats in « Récentes » |
| 3 | Une session | Rex's thread; the « Nouveau terminal » menu offers PowerShell, Invite de commandes, Git Bash and the EC2 over SSH |
| 4 | Agents | Réglages › Général opens with the Agents card: Claude Code installed, Codex not |
| 5 | Lancer | The launch form on this PC offers Claude Code and Codex only; Codex missing is said, « Lancer » is disabled |
| 6 | Machines | « Ce PC · Local · Windows » and the EC2 over SSH, with Windows wording |
| 7 | OpenRig de l'EC2 | The Rigs view on the EC2: its rig and seats, as for any remote machine |
| 8 | Ledge arrêté | Ledge stopped on this PC: Desktop restarts it, the sessions keep running |

## 3. Ledge's own state on this PC

Desktop starts Ledge at launch, restarts it after a crash (2 s, doubling up to 60 s), and leaves it running when Desktop closes. The
next launch finds it. A notice sits above the editor, where today's « Ledge Desktop ne trouve pas le démon dans WSL » sits:

- **Starting** (scene 1), with a turning arrow:
  « **Ledge démarre sur ce PC** · Au premier lancement, Ledge Desktop prépare Ledge, Node et Git dans ton dossier utilisateur.
  Cela peut prendre une minute. »
  EN: « **Ledge is starting on this PC** · On first launch, Ledge Desktop sets up Ledge, Node and Git in your user folder. This can
  take a minute. »
  The copy of Ledge, Node and Git comes with the installer (lot 4). Until then the notice shows only for the start itself.
- **Stopped** (scene 8), amber, with the seconds counting down:
  « **Ledge s'est arrêté sur ce PC** · Ledge Desktop le relance dans 28 s. Tes sessions continuent : elles ne dépendent pas de lui.
  Le détail est dans le journal : `%USERPROFILE%\.ledge\desktop.log` » and the button « Relancer maintenant ».
  EN: « **Ledge stopped on this PC** · Ledge Desktop restarts it in 28 s. Your sessions keep running: they do not depend on it. The
  details are in the log: … » · « Restart now ».
  The sessions stay in the sidebar as Desktop last saw them, read-only, as when the daemon drops today.
- **Restarted**: the usual notice at the bottom, « Ledge a redémarré sur ce PC. Tes sessions ont continué. » / « Ledge restarted
  on this PC. Your sessions kept running. » An update (lot 4) restarts Ledge the same way, with the same notice.

## 4. Agents (Réglages › Général, first card)

Only on this PC in native mode. One row per agent, with its logo:

- installed: green tag « Installé · 2.4.1 » / « Installed · 2.4.1 »;
- missing: « Non installé » / « Not installed » and « Installer » / « Install »;
- installing: « Installation… » / « Installing… », button disabled, turning arrow;
- installed just now: green tag, and the row's hint « Codex est installé. Au premier lancement, connecte-toi dans le terminal de
  la session. » / « Codex is installed. On first launch, sign in from the session's terminal. »;
- failed: an amber box under the row, « L'installation de Codex a échoué (code 1). » / « Installing Codex failed (code 1). », the
  last lines of the installer's output, then « Pour l'installer toi-même, lance dans PowerShell : » / « To install it yourself,
  run in PowerShell: » and the command; the button reads « Réessayer » / « Try again ».

Card hint: « Claude Code et Codex sur ce PC, installés dans ton compte, sans droits administrateur. » / « Claude Code and Codex on
this PC, installed in your account, without admin rights. »

### 4 bis. An agent installed with npm (complement, approved by Guillaume on 2026-12-22: « ok », via pilot-lead)

Asked by dev-front (row `d8515379`, 2026-12-22) after the approval: someone installed Codex (or Claude Code) with npm. Windows then
has only a `codex.cmd` shim, which Ledge never runs (no shell), so today's card would read « Non installé » while `codex` works in
their PowerShell. `agents.status` says so with an optional field (`shim: 'npm'`, protocol first, dev-back).

- Card: the tag reads « Version npm » / « npm version » (grey) instead of « Non installé »; the row's hint: « Ledge ne peut pas
  lancer le Codex installé avec npm. « Installer » ajoute la version officielle, sans toucher à celle de npm. » / « Ledge cannot
  launch the Codex installed with npm. « Install » adds the official version, leaving npm's in place. » « Installer » as before.
- Launch form: « Ledge ne peut pas lancer le Codex installé avec npm. **L'installer** » / « Ledge cannot launch the Codex installed
  with npm. **Install it** »; « Lancer » disabled, as for a missing agent.
- After « Installer », the row reads as any installed agent (the official one is found first).

Captures: `ledge-windows-native-agents-npm-*`, `ledge-windows-native-lancer-npm-*`; page: `?scene=agents&agents=codex-npm`.

## 5. Launching (scene 5)

On this PC the form offers Claude Code and Codex only. On the EC2 it offers every agent, as today. When the chosen agent is missing
on this PC: « Codex n'est pas installé sur ce PC. **L'installer** » / « Codex is not installed on this PC. **Install it** » under
the agents, in the form's alert colour; the link opens Réglages › Général; « Lancer » is disabled.

The default agent (Réglages › Général) offers Claude Code and Codex only, as the launch form on this PC: no Cursor Agent, OMP or
Antigravity on Windows this round (dev-back's split). A session on the EC2 still picks any agent in the launch form.

## 6. Windows wording

- Machines: « Ledge rejoint vos serveurs par SSH, depuis ce PC. » · « Local · Windows » · alias hint « Nom d'un bloc Host de
  `%USERPROFILE%\.ssh\config`. » · first check « L'alias fonctionne depuis ce PC, sans mot de passe. » · the three SSH errors name
  `%USERPROFILE%\.ssh\config` and « depuis ce PC » instead of WSL. English likewise (« from this PC », « Local · Windows »).
- Terminal: the local shell's tag reads `windows` instead of `wsl`.
- This PC's machine is named « Ce PC » / « This PC » when it has no name.

## 7. Absent in native mode (lot 3)

What does not run natively yet (dev-back, row `5ed81717`) is absent, with nothing in its place:

- the PR view (it needs `gh` as Linux finds it);
- « Ouvrir dans… » an editor, in the session and tab menus (it assumes a WSL distribution);
- « Ledge » in « Nouveau terminal » (`ledge`, `rig`: it goes through WSL);
- documents and the browser captures (paths and process reads are Linux-only today);
- the island (Réglages › Île, the footer's « Île active »);
- the phone (Réglages › Accès mobile).

The local OpenRig needs nothing new: with no OpenRig on the PC, the Rigs view of « Ce PC » reads as today when it is not installed.
The Rigs view opens on the machine it was last on; scene 7 shows it on the EC2.

## 8. Questions for Guillaume

Answered 2026-12-22: all (a).

1. **What native mode shows.** (a) Everything that works after lots 1 and 2 (Atelier, routines, tasks, dictation…), absent only
   what cannot run yet (§7). (b) Your 2026-11-03 bar: only launching, following and answering Claude Code and Codex, their
   terminal, and the EC2; the rest absent until a later round. I recommend (a): you test all of it on your PC after lot 3 anyway.
2. **The absent features.** (a) Absent, nothing in their place. (b) Shown greyed, « Pas encore sous Windows sans WSL ». I
   recommend (a).
3. **« Ledge » in « Nouveau terminal ».** (a) Absent in lot 3. (b) A PowerShell where `ledge` works (no `rig` on the PC). I
   recommend (a): nobody asked for it on that PC.
4. **Where the Agents card sits.** (a) First card of Réglages › Général. (b) A section « Agents » of its own. I recommend (a).

## 9. Two installers (lot 4, #221) — approved by Guillaume on 2026-12-22: « ok », all (a), via pilot-lead

His choices: the name « sans WSL » / `no-wsl` everywhere; the site's link waits until he has tried the version on his PC.

Guillaume chose two Windows installers (2026-12-22): the normal one (about 16 MB, needs WSL) and one « sans WSL » that carries Node,
Ledge and Git (about 121 MB; about 593 MB once unpacked at first launch). Worked out with dev-back (row `33c24672`). Each build
follows its own update feed, so an update never swaps kinds; installing one kind over the other switches the feed with it.

- **Files** (release assets): `Ledge.Desktop_x.y.z_x64-setup.exe` (unchanged) and `Ledge.Desktop_x.y.z_x64-no-wsl-setup.exe`;
  latest aliases `Ledge.Desktop_x64-setup.exe` / `Ledge.Desktop_x64-no-wsl-setup.exe`; manifests `latest-desktop.json`
  (unchanged) / `latest-desktop-no-wsl.json`.
- **Release page** (English, as today), after the two install steps: « **Windows without WSL**: skip steps 1 and 2 and run
  `Ledge.Desktop_x.y.z_x64-no-wsl-setup.exe`. It carries Node, Ledge and Git (about 121 MB); its updates come the same way. »
  and its SHA-256.
- **Site** (it says « vous », as the rest of the site), under « Télécharger pour Windows », a quieter link: « Pas de WSL sur ce
  PC ? Version sans WSL (121 Mo) » / « No WSL on this PC? Version without WSL (121 MB) », to the no-wsl latest alias.
- **Desktop, Réglages › À propos** (scene 10): the app line reads « Ledge Desktop · sans WSL » / « Ledge Desktop · without WSL »
  in that build only (`native_info.kind`, dev-back); the normal build is unchanged. Captures `ledge-windows-native-a-propos-sans-wsl-*`.
- **The normal installer on a PC without WSL** (scene 9): today a dead end (« Ledge s'est arrêté » retried forever). Instead, an
  amber notice above the editor: « **Ce PC n'a pas WSL** · Cette version de Ledge Desktop a besoin de WSL. Sans WSL, installe la
  version sans WSL : elle apporte Ledge, Node et Git. » and the button « Télécharger la version sans WSL » (opens the no-wsl latest
  alias). EN: « **This PC has no WSL** · This version of Ledge Desktop needs WSL. Without WSL, install the version without WSL: it
  brings Ledge, Node and Git. » · « Download the version without WSL ». Captures `ledge-windows-native-sans-wsl-manquant-*`.
- **The « sans WSL » installer on a PC with WSL**: WSL mode as today, the runtime unused; only À propos says « sans WSL ». No new text.
