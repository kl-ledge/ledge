# Phone ↔ daemon: what the mobile rework adds

Spec: `docs/superpowers/specs/2027-01-01-mobile-rework-design.md`. Schemas: `packages/protocol/src/phoneWork.ts` (§1, §3, §4)
and `phoneMockups.ts` (§2), joined to
`PhoneClientMessageSchema` and `PhoneServerMessageSchema`. This file fixes names and behaviour; the schema is the reference for bounds.

Rules for all: client messages are `.strict()`; server messages are **not** strict and read an unknown enum value as a neutral one;
each server message fits `PLAIN_MAX` whole, its texts clipped rather than refused, and it says so (`cut: true` on the entry, `partial`
or `more` on the whole); no tmux name or token goes out;
a read answers its asker alone and has a timeout; `rid` (1–64 characters) ties an answer to its request.

Paths: each text this rework adds (§1, §3, §4) goes through `withoutPlaces` (`packages/ledge/src/mobile/places.ts`), which leaves an absolute path its
last name (`…/a.md`) and a path relative to the project as it is. It takes away the person's home folders, any account's folder, the
system's usual roots and those of the projects Ledge knows. This is best effort on free text, not a guarantee: a path written in a form it
does not know goes out. The thread and `lastReply.text` are not masked: they are the agent's own words, which
the person comes to read, as before the rework.

## 1. The question in plain text

`PhoneSession.asks?: { text }` (≤ 400 characters): the question the agent asks while `Session.asks` is set. It is read from
`Session.question`, kept and cleared with that flag, so it stays when the agent then answers another one; a state saved without it is read
from `lastReply`. No flag: absent from an
older PC. No push, no badge.

`PhoneSession.lastReply.tail?` (≤ 600 characters): how the whole reply ends, when `lastReply.text` is cut (2,048 characters, from its start).
It starts at the first line or sentence of those last characters when there is one, and its paths are masked in the whole reply before the
cut; `text` itself is sent as the agent wrote it, as before. Absent when `text` is whole, from an older PC, and for the least recent sessions
of a snapshot that would not fit `PLAIN_MAX` with it. An older phone drops it.

## 2. Mockups (`daemon.mockups`)

- `mockups.list { rid, of: { session } | { card }, all? }` → `mockups.listing { rid, items, more, error? }`.
  `item`: `{ key, name, title, kind: 'html' | 'png', source: 'session' | 'project' | 'evidence', by?, ref?, givers?: { by, ref }[], at?, missing?, size?, shots?: { key, name }[] }`.
  A canvas is listed through its standalone export, else through its screenshots, else left out. `error`: `unknown` | `read_failed`.
  `ref` is a keyed digest of the row's evidence, which is a path; a question (`openrig.asks`) and an `evidence` proof
  (`mission.detail`) carry the same one as `evidenceKey`: it is taken from the evidence as its row gives it, before any path in it is hidden.
  Two seats may name the same relative path from two worktrees, so a question's mockup is the one whose `ref` **and** `by` are the question's
  `evidenceKey` and `from.seat`; a proof names no seat. When several are left, show them all, each with its seat.
  Several rows may also give one same file: it is listed once, and `givers` then holds each seat with its own `ref`, the first being `by` and `ref`.
  A question's or a proof's match is looked for in `givers` when it is there. Absent: one row gives it, or an older PC.
  The key is the daemon's, drawn at each start: the app compares digests of one connection, and keeps none for the next.
- `mockup.open { rid, key, as: 'page' | 'thumb' }` → `mockup.head { rid, mime, size, parts, sha256 }` or `mockup.failed { rid, error }`,
  `error`: `gone` | `too_large` | `expired` | `busy` | `read_failed`. `expired`: a key or an open file this channel does not have (any more):
  list again. `mime`: `text/html` or `image/png`.
- `mockup.part { rid, n }` → `mockup.data { rid, n, data }` (base64). A piece is 489,600 bytes, the last one shorter. The phone asks for one piece at a time, and checks size and hash at the end.
- `mockup.close { rid }` frees it. The daemon also frees it after 60 s without a request, and when the channel goes.
- Limits: 8 MiB for a page once its files are inside it, 1 MiB for a thumb, two opened at once per device, 2000 addresses of its own files per
  page (past it, `too_large`). Pieces take 2.75 MiB of every 10 s at most, all devices together: a page of 8 MiB takes about 50 s, and the other
  messages go past them.
- A file beside the page goes inside it only where its type belongs (image, style, script, font), never with a name or a folder that starts with a dot.
- `key`: 16 random bytes, known to that device's channel only.
- The frame's headers are `MOCKUP_FRAME_HEADERS` (`packages/protocol/src/mockupFrame.ts`), set by the relay and by the service worker. Accepted limit: Safari
  and Firefox ignore `Connection-Allowlist`, so there a mockup can send out its own content, what is typed in it and the phone's network address,
  never the app's data nor its keys.
- The app's side: `apps/mobile/src/mockups/client.ts` (list, open, cancel) and `frame.ts` (`showMockup`).

`size` and a thumb are best effort. A thumb is the mockup's own screenshot; without one the app draws a plain tile.

## 3. Between agents (`daemon.pairs`)

- `pairs.watch {}` → `pairs.state { day, links: { a, b, n, at, open }[] }`, then again on each change (at most one a second). `a < b`, ids
  the phone knows, relieved sessions under their heir. `open`: the open tasks between the two; a pair with tasks and no message has `n: 0`.
  `partial: true`: the oldest links are left out.
- `pair.show { rid, a, b }` → `pair.detail { rid, messages, tasks, more?, error? }`. Messages newest first, at most 50:
  `{ id, from, to, at, summary?, text, cut? }`. Tasks, open ones first, at most 50: `{ id, title, giver, giverName, owner, ownerName,
  state, text?, result?, at, updatedAt, log: { at, op?, by }[], cut? }`. `n` also counts what Desktop's line counts and its conversation does not
  show (OpenRig's messages, work handed over), so `messages` may be empty under a link: Desktop then says « Aucun message entre A et B pour
  l’instant. »

## 4. Missions (`daemon.missions`)

- `missions.watch {}` → `missions.board { openrig, cards, missions, coordinator?, partial?, readAt? }`, then on each change, at most one every
  3 s (the latest wins and always goes). `cards` are
  Desktop's `BoardCard`, without `denied.earlier` and with texts clipped (`partial: true` on the card), read with `parseBoardCards`.
  While the first board or a later one is awaited, the phone keeps the last one it showed: an answer to `missions.watch` may take those 3 s,
  and a slow OpenRig up to 30 s before `unreachable`.
  An unchanged board is not sent again, so `readAt` may be older than the last read.
- `mission.show { rid, id }` → `mission.detail { rid, id, thread, tasks, request?, reports, seats, proofs, error? }`. `seats`:
  `{ seat, session? }[]`, `session` being the id of the phone's session in that seat. Its mockups
  are read apart (`mockups.list { of: { card } }`, where `ref` is the evidence a question names). Reading it marks the card's
  news seen, as on Desktop.
- `mission.request { op, id, text }` (to the coordinator), `mission.note { op, card, mode: 'say_now' | 'relaunch', to?, text, noteId }` →
  `operation.result` and `mission.done { op, ok, error?, message? }`, in either order. No passkey, so the daemon limits them; they are not
  the equal of `rigs.goal.send`, which only reaches the operator:
  - text: line breaks and tabs are kept (`\r\n` becomes `\n`), any other character of `UNTYPABLE` is refused, `untypable`;
  - `mission.note`: `card` must be on the last board OpenRig gave the daemon (read first if there is none), and the seat written to, `to`
    or the one the daemon finds itself, must be one of that card's `seats`, as the daemon reads them at that moment; else `not_found`. A
    board or a card that cannot be read refuses the note, `unreachable`. Never a person's seat;
  - `say_now`: a `noteId` already said by that device is not said again and gets the first one's end; with other words, `conflict`.
    Words that did not go may be sent again under the same id;
  - `uncertain`: OpenRig did not answer in time, the words may have gone. The phone says so, never « not sent ». Sent again under the
    same `noteId`, `say_now` gets the same end without saying them (a new id says them again; the daemon remembers its last 200 notes, until
    it restarts), and `relaunch` makes no second row.
- An answer stays `openrig.answer`, with its passkey. Permission choices keep Desktop's rule: once or refuse, never « always ».
