# GitHub issues on the Missions board, and what Telegram still did

Status: mockup approved by the owner on 2026-12-30 (`docs/mockups/ledge-issue-cards.html`), with a card for the issues held while the
team is stopped, and notifications « Problèmes seulement » (6 A). Follows `2026-12-30-issue-watch-design.md`.

## Why

An issue the watch gave to a team had no card: the person saw nothing until the team asked something. The Telegram bridge stayed only
for three things Ledge did not do: images in a question, news of a problem on the phone, and pushes that arrive.

## Issue cards

- `BoardCard.issue` (optional): number, url, author, and `held` when no row of OpenRig has the issue yet.
- What a card says of its issue comes from the watch's own state, by queue row id (`issues/board.ts`). A row that only claims to come
  from the watch gets nothing.
- An issue held because its team is stopped is a card made by the watch, id `issue:<origin>#<n>`. Its row's card replaces it once given.
- A team's question goes on its issue's card when the row waits on it, or when the question carries `issue:<n>`, `issue-<n>` or
  `mission:…issue-<n>` and comes from the same rig. Two repositories that share the number in one rig: the question keeps its own card.
  The brief now asks the team for that tag. Work handed on keeps its issue: the root of its chain says which.
- Several issues under one mission each keep their card; the mission's own card has the rest of its work.
- A watch removed keeps the cards of the issues it gave.
- « Demande » shows the issue's own text, taken from between the brief's two marks.
- A delivered issue is not pushed (6 A).

Limits: a team that closes its row before its question is answered leaves the question on a card of its own. The time a held issue has
waited starts again with the daemon.

## Images in questions

- `HumanAsk.images` (optional, 12 at most): each stored image with the path the question cites. The fronts show 4, then « + n ».
- The daemon reads the paths of the body, detail and evidence. An agent wrote them, so a file is opened once, must be a regular file
  and an image by its bytes, and goes through the capture reducer (400 kB at most, with a preview). It is shown to the person alone.
- The stored image outlives its file while the question is listed, and a day after. A daemon that restarts reads the files again.
- The question is listed at once; its images follow in a second push.
- A line that only gives the path of an image shown is left out by the front. An older front gets the text whole.

## Notifications

- The start of a problem of the issue watch is pushed to the phone once OpenRig has its news. Its end is not. While the relay
  cannot be reached it is tried again, for ten minutes. Each repository has its own tag, so one problem does not replace another's.
- A push's `Topic` is padded to whole groups of four characters. RFC 8030 allows any length, but a length of 4n + 1 is no Base64, and
  Apple documents a 400 (`BadWebPushTopic`) for a topic it cannot decode. `board-evening` has 13 characters, and its push failed with a
  400 on 2026-12-28. That this was the cause is not proven: the relay dropped Apple's answer.
- The relay now returns the refusal's `reason` (one plain word, 1 kB read at most) and the daemon logs it.

## Out of scope

Stopping the Telegram bridge: after a release, a test on the owner's phone, and their go.
