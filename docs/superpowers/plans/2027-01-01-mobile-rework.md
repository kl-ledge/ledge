# Mobile rework: plan

Spec: `../specs/2027-01-01-mobile-rework-design.md`. Contract: `docs/contracts/mobile-rework-contract.md`.

**How it runs.** One builder per task, in its own worktree and branch from `feat/mobile-rework`; a reviewer who wrote none of it; then a
local merge into `feat/mobile-rework` by the coordinator. Nothing is pushed without the owner's go. Tests first. One heavy suite at a
time on this PC (Playwright, a whole vitest suite, a build): `flock /tmp/ledge-heavy.lock <command>`. A targeted test file needs no lock.

**To keep parallel work apart.** New texts go in a catalogue per area (`src/copy.agents.ts`, `copy.chat.ts`, `copy.mockups.ts`,
`copy.pairs.ts`, `copy.missions.ts`, `copy.settings.ts`, each with its `.en.ts`), new screens in a folder per area, new store parts in
`src/state/<area>.ts`. `App.tsx`, `router.ts`, `styles.css` and `store.ts` get small additions only.

| # | Task | Branch | After |
|---|---|---|---|
| 1 | Foundation: mockup's colours, type and controls; three tabs and the rail; routes; Agents by project; MR/PR and checklist out | `feat/mobile-rework-base` | – |
| 2 | Daemon and protocol: contract §1, §3, §4 | `feat/mobile-rework-daemon` | – |
| 3 | Daemon and relay: contract §2 and `/mockup-frame.html` | `feat/mobile-rework-mockups` | – |
| 4 | Chat | `feat/mobile-rework-chat` | 1 |
| 5 | Réglages, and today's secondary screens in the new style | `feat/mobile-rework-settings` | 1 |
| 6 | Mockups in the app: cards in the chat, library, reader | `feat/mobile-rework-reader` | 3, 4 |
| 7 | Atelier | `feat/mobile-rework-atelier` | 1, 2 |
| 8 | OpenRig: missions, then teams | `feat/mobile-rework-openrig` | 1, 2 |
| 9 | Made-up mockup in `docs/mockups/`, « What's up ? » clip, guide, whole-app captures | `feat/mobile-rework-clip` | all |

Reviews: after 1; after 2; a security review after 3 and again after 6; after 4 and 5 together; after 7; after 8; a last one of the
whole branch. At most two rounds each.

## What each task must prove

1. Order and words of each row (waiting, at work, free, raw command, `asks`, permission, form, error, ended); badge counts; an old
   `#/prs`, `#/pr/…` or notification address lands on a real screen; an older PC without `projects` still lists its agents.
2. `asks` follows the daemon's flag and never pushes; no path in any message; the largest board and detail fit a frame; an older phone
   gets nothing new; a relieved session's links move to its heir.
3. A key of another device, a guessed or expired key, `..`, a symlink out, an unknown type, a huge file: each refused. The page runs its
   inline script in the frame and can neither read the app, fetch, navigate the app, nor open a window. The relay's logs hold no name.
4. Opens on the last message's start or the open question, and stays there while new items come; folds keep their state; a cut
   message says so; the reply, images, slash commands, shell mode, model, close, adopt and terminal still work.
5. Every setting of today is reachable: a table old place → new place in the task's result.
6. Loading, too large, gone, offline, older PC; replying sends to the agent and returns to its chat; the phone asks one piece at a time.
7. 1, 7 and 20 agents on a phone without overlapping names; a link's count; back from a chat returns to the map where it was.
8. The four columns; several questions, answered with the passkey; agent → session → back to the Agents tab; OpenRig stopped or absent.
9. No real name, conversation or project anywhere in the branch (`git diff kl/main` read for it).
