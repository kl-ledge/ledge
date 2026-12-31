# Ledge Desktop — commands running, seen from the chat

**Status: proposal, for Guillaume's approval.** Nothing is built.

Guillaume, 2026-12-31 07:22Z: « quand un subagent travaille je le vois au dessus de la barre de chat. mais quand j'ai un shell qui
tourne là je ne vois rien dans le chat du coup j'ai l'impression que mon agent fait rien alors qu'il attend le retour du shell ».
Goal: in the chat, tell « the agent waits on a command » from « the agent does nothing ».

- Page: `ledge-shell-dock.html` (the real Desktop of this checkout, simulated daemon; scenes 1-4, dark/light, FR/EN).
- Sources: `shell-dock/` (`build.mjs` swaps the proposal into Desktop; `shots.mjs` makes the captures).
- What Ledge can know: dev-back, `~/.openrig/shared-docs/rigs/ledge-dev/shell-activity-view/daemon-knows.md` (row 0f8d2f96).

## 1. Two kinds of command

| | Foreground (the agent waits for it) | Background (`run_in_background`, Claude Code) |
|---|---|---|
| Known today | start, description, elapsed, end (all agents but OMP's jobs) | start, description, end (its `<task-notification>`, a TaskStop, the session's end); nothing in between; Claude Code only |
| Shown today | at the thread's foot: spinner, « Commande », its description, elapsed (scene 1) | the sidebar's `>_` line under the task (issue #1); **not in the chat** |

**Guillaume's screenshot is a bug, not a missing view.** Two Bash calls ran in a turn opened by a `<task-notification>` (the « TASK
Done » card), and their rows never showed: the chat said « Reading your message… ». Fixed, the thread's foot shows the foreground
command as in scene 1. That fix needs no mockup (it restores what is approved); it goes to dev-back as a bug.

## 2. The new view: « Commandes » above the reply field

A tray in the subagents dock's look (`ledge-subagents-dock.html`), for the commands the agent left running in the background.

- **Head:** `>_` « Commandes », a blue pill « n en arrière-plan », the chevron. A click folds it to one line, the labels after a « · »
  (scene 4), as the subagents' head does.
- **One row per command,** oldest first: `>_`, the command's description (else its first line, as the sidebar), the time since it
  was launched, ticking. No spinner: Ledge gets no sign of life while it runs, only its start and its end.
- **Tooltip:** the whole description · « lancée à 07:52 ».
- **When it shows:** whenever the agent has a background command, at work (scene 1) or available (scene 2: the case where it looks
  idle). It is what the sidebar's `>_` line says, in the chat.
- **With subagents** (scene 3): both trays stack into one block, « Commandes » on top, « Sous-agents » against the field, each folding
  on its own.
- **When a command ends:** its row leaves; the thread already shows the « TASK » card (done, failed, stopped) as today. Stopped by the
  agent (TaskStop): the row leaves. The last one gone, the tray goes.
- **Detached** like the subagents' tray when a request card sits above the field (same rule).

Captures: `ledge-shell-dock-{work,idle,both,folded}-{dark,light}.png`, their `-zoom-` crops, and `-work-dark-en`, `-idle-zoom-dark-en`.

## 3. Texts

| | FR | EN |
|---|---|---|
| Tray title | Commandes | Commands |
| Pill | n en arrière-plan | n in the background |
| Region (screen reader) | Commandes en arrière-plan | Background commands |
| Row tooltip | <description> · lancée à 07:52 | <description> · running since 07:52 |

## 4. Which agents

- **Claude Code:** the tray (background) and the thread's foot (foreground).
- **Codex, Cursor Agent, Antigravity:** the thread's foot only; they report no background command.
- **OMP:** the thread's foot; its background jobs are not listed by Ledge today, so no tray.

## 5. Questions for Guillaume (« ok » = all (a))

1. **A foreground command:** (a) at the thread's foot, as today, once the bug that hid it is fixed; (b) also a row in the tray while
   it runs.
2. **Background commands:** (a) their own « Commandes » tray, stacked over the subagents' when both; (b) rows inside the subagents'
   tray, renamed « En arrière-plan ».
3. **A click on a command's row:** (a) nothing, the tooltip says the rest; (b) « Voir la sortie »: its output file in the right panel
   (Claude Code, this PC only; one more field for dev-back).

## 6. Not drawn (for the lead)

- **`ledge tui`:** it reads `Session.background` through the fleet; a line above its field would be cheap. Not drawn.
- **The phone:** needs `background` in its snapshot (one optional field). Not drawn.
- **A command whose notification never comes** stays listed until the session ends, as the sidebar line does today (no staleness rule).
