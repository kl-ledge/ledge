# Constellation Atelier Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Desktop's table Atelier with a zoomable constellation of agents, linked by the day's exchanges, with one chat popup beside its agent, arrival / exit / relay / first-contact animations, and animations packs can describe.

**Architecture:** The daemon keeps a per-day counter of messages between sessions and publishes it as one optional message (`links`); `@ledge/fleet` merges it across machines. Desktop computes a pure board model (zones, places, links), draws it on a camera (translate + scale) and mounts the real session page, in a compact form, in a popup outside the scaled layer. The new board is built beside the old one in `apps/desktop/src/atelier/constellation/` and switched on in one task, which removes the tables.

**Tech Stack:** TypeScript, zod, Node 24, React 19, Web Animations API, vitest (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-30-atelier-constellation-design.md`
**Mockup code (exact curves, durations, placement):** `docs/mockups/atelier-constellation/constellation/app.js`, called « the mockup » below. Port its values, not its style.

## Global Constraints

- Read `AGENTS.md` first. Node 24. One worktree per task branch; base is `kl/main`.
- No push, PR, merge, release, daemon restart or change to the real `~/.ledge` without the owner's explicit go.
- A new wire field is a zod schema in `@ledge/protocol` first, optional, tolerated when absent.
- Visible text: French source in `apps/desktop/src/i18n/fr.ts`, English in `en.ts`.
- `packages/ui/src/atelier/*` serves the iPad: do not modify or delete it.
- State is never told by colour alone. Animations stop with the Atelier's pause and with `useMotionPreferences().reduced`: the state then changes at once.
- Zoom 0.3 to 2.5, step ×1.2, wheel `exp(-deltaY * 0.0022)`: use `@ledge/ui/atelier/zoom`.
- A click is a click up to 8 px of movement. An agent, a count or the popup never pans the board.
- No employer name, host or commit email in the repository. No real session data in a fixture or capture.
- Heavy suites (full vitest, Playwright, builds) run one at a time on this machine. Run the named files while working.
- Commits: `type(scope): summary`, English.

## Review Focus

1. A message arrives between mouse down and mouse up on an agent: the chat still opens (Task 7, Task 13).
2. Two unrelated live sessions share a name in one project on two machines: they never merge into one seat (Task 1).
3. The daemon runs past midnight, or the clock goes back: counts restart once and never double (Task 2).
4. The session shown in the popup ends, is archived or its machine goes offline while its reader types: the popup stays, the draft is kept (Task 9).
5. A pack names a strip whose size does not match `frames`: refused with the field at fault, never drawn cut (Task 11).

## File Structure

| File | Responsibility |
|---|---|
| `packages/protocol/src/links.ts` | `links` message, `heirsOf` (who relieves whom) |
| `packages/ledge/src/daemon/dayLinks.ts` | The day's counters, their file, midnight |
| `packages/protocol/src/asks.ts` | `asksUser(text)` |
| `packages/fleet/src/links.ts` | Merge across machines, qualified ids |
| `apps/desktop/src/atelier/constellation/model.ts` | Sessions → zones, agents, states |
| `…/place.ts` | Placement in a zone, zone positions |
| `…/links.ts` | Board links, hot / old / task, curves, chip places |
| `…/useCamera.ts` | Pan, zoom, fit, frame, click slop |
| `…/useAgentDrag.ts` | Dragging an agent to another project |
| `…/Board.tsx`, `AgentNode.tsx`, `Zone.tsx`, `LinkLayer.tsx`, `SpeechLayer.tsx` | Drawing |
| `…/ChatPopup.tsx`, `PairPopup.tsx`, `popupPlace.ts` | The popup |
| `…/motion/changes.ts`, `play.ts`, `packMoves.ts` | What changed, Étoile, pack animations |
| `apps/desktop/src/styles/constellation.css` | Styles, pack slots included |

---

### Task 1: Links and relays in the protocol

**Files:** Create `packages/protocol/src/links.ts`; modify `packages/protocol/src/index.ts`, `messages.ts` (server union, beside `ContextPrefsMessageSchema`); test `packages/protocol/test/links.test.ts`.

**Interfaces — Produces:**
```ts
export const LINKS_MAX = 5000;
/** a < b (string order); `n` messages today, both ways; `at` the last one. */
export const SessionLinkSchema: z.ZodType<{ a: string; b: string; n: number; at: string }>;
export type SessionLink = z.infer<typeof SessionLinkSchema>;
export const LinksMessageSchema; // { type: 'links', day: 'YYYY-MM-DD', links: SessionLink[] }  (max LINKS_MAX)
type Heir = Pick<Session, 'id' | 'name' | 'state' | 'startedAt' | 'machineId' | 'archivedAt' | 'handover' | 'relieves'>;
/** Session id → the id now holding its seat; only relieved sessions are keys. */
export function heirsOf(sessions: readonly Heir[], projectOf: (id: string) => string | null): Map<string, string>;
/** Links under the ids that remain: added up, self links dropped, `a < b` kept. */
export function mergeLinks(links: readonly SessionLink[], heirs: ReadonlyMap<string, string>): SessionLink[];
```

Rules of `heirsOf`, in order: `handover.to` / `relieves.id` when both sessions are known; else an ended session (`exited` or `archivedAt`) goes to the earliest session with the same `projectNameKey(name)`, project and `machineId` whose `startedAt` is later. Followed to the last heir; a cycle leaves its sessions out.

- [ ] **Step 1: Failing tests** in `links.test.ts`:
```ts
it('follows a handover although the name changes', () => expect([...heirsOf([s('a', { name: 'Otto', state: 'exited', handover: done('b') }), s('b', { name: 'Nova', relieves: from('a') })], one)]).toEqual([['a', 'b']]));
it('chains successive sessions of one name', () => expect(heirsOf([ended('b1', 1), ended('b2', 2), live('b3', 3)], one)).toEqual(new Map([['b1', 'b3'], ['b2', 'b3']])));
it('never merges two live sessions of one name', () => expect(heirsOf([live('x', 1), live('y', 2)], one).size).toBe(0));
it('never merges across machines or projects', () => { /* same name, ended then live, other machineId; then other project */ expect(heirsOf(pair, by).size).toBe(0); });
it('leaves a cycle alone', () => expect(heirsOf(cycle, one).size).toBe(0));
it('adds up links under the heir and drops a link to oneself', () => expect(mergeLinks([l('a', 'z', 2, T1), l('b', 'z', 3, T2), l('a', 'b', 1, T1)], new Map([['a', 'b']]))).toEqual([l('b', 'z', 5, T2)]));
it('is one of the server messages', () => expect(ServerMessageSchema.safeParse({ type: 'links', day: '2026-12-30', links: [] }).success).toBe(true));
```
- [ ] **Step 2:** `pnpm --filter @ledge/protocol exec vitest run test/links.test.ts` → FAIL, module not found.
- [ ] **Step 3:** Implement the file and register the message.
- [ ] **Step 4:** Same command → PASS; `pnpm --filter @ledge/protocol typecheck` → 0 errors.
- [ ] **Step 5:** `git commit -m "feat(protocol): add the day's links between sessions"`

### Task 2: The daemon counts the day's messages

**Files:** Create `packages/ledge/src/daemon/dayLinks.ts`; modify `src/paths.ts` (`links: join(dir, 'links.json')`), `daemon/index.ts` (create, load, flush on stop), `daemon/server.ts` (`history.onItem` at `unsubscribeHistory`, `sendSnapshot`); test `packages/ledge/test/day-links.test.ts`, one case in `server.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:**
```ts
export class DayLinks {
  constructor(o: { file: string; now?: () => Date });
  /** Reads today's file; without one, `seed` (each session's items) gives today's start. */
  load(seed: () => Iterable<[id: string, items: ThreadItem[]]>): Promise<void>;
  note(id: string, item: ThreadItem): void;          // counts at most once per message
  message(sessions: readonly Session[], projectOf: (id: string) => string | null): Extract<ServerMessage, { type: 'links' }>;
  onChange(fn: () => void): () => void;              // also at local midnight
  flush(): Promise<void>; stop(): void;
}
```

Counted: a `sent` item with `peer`, status not `failed`; a `received` item with `peer` and no `sent` (a message to several, an OpenRig row). Key of a message: `<session id>/<item id>`. The file holds `{ day, links, seen }`, written through a `.tmp` and `renameRetry` as `store.ts` does, 1 s after the last change. The day is the local date. The server sends the message after `contextMsg()` in `sendSnapshot`, then at most every 500 ms on change or when a session starts, ends or is relieved. An unreadable file is logged and starts empty.

- [ ] **Step 1: Failing tests:** `counts a message once through sending, delivered and read`; `counts one per recipient for a message to several`; `does not count a failed one`; `keeps counts over a restart and a /clear` (new instance on the same file, seed empty → same `n`); `seeds the first day from the histories, today's items only`; `restarts at local midnight and tells it` (fake timers, 23:59:59 → `links: []`, `onChange` called once); `a clock moved back an hour the same day changes nothing`; `adds a relay's messages under the session that remains`. In `server.test.ts`: `sends links after the snapshot and again after a message` (two messages within 500 ms → one `links`).
- [ ] **Step 2:** `pnpm --filter @paradow/ledge exec vitest run test/day-links.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same, plus `test/server.test.ts test/history.test.ts` → PASS.
- [ ] **Step 5:** `git commit -m "feat(daemon): count the day's messages between sessions"`

### Task 3: A reply that ends with a question to the user

**Files:** Create `packages/protocol/src/asks.ts`; modify `session.ts` (`asks: z.literal(true).optional()`, beside `lastReply`), `packages/ledge/src/daemon/store.ts` (`patch` accepts `asks`), `server.ts`; test `packages/protocol/test/asks.test.ts`, cases in `packages/ledge/test/server.test.ts`.

**Interfaces — Produces:** `export function asksUser(text: string): boolean`; `Session.asks?: true`.

`asksUser`: the last paragraph (split on a blank line, outside a code block), stripped of trailing `* _ \` » " )` and spaces, ends with `?` and holds a word addressing the reader: `tu vous toi ton ta tes votre vos je` or `you your should I shall I do I`. Set on a main-thread `Stop` with text when true. Never cleared by a `Stop`. Cleared when the history gets a `prompt` item of the main thread, and when the session exits. A `received` item leaves it.

- [ ] **Step 1: Failing tests** for `asksUser`:
```ts
it.each(['Tout est prêt.\n\n**Tu approuves ce document ?**', 'Done.\n\nShall I merge it?', 'Quel style gardes-tu ?'])('asks: %s', t => expect(asksUser(t)).toBe(true));
it.each(['Pourquoi ce choix ? Parce que c’est plus simple.', 'C’est fait.', '```\nok ?\n```', 'Qui appelle cette fonction ?', ''])('does not: %s', t => expect(asksUser(t)).toBe(false));
```
and in the server: `stays while another agent writes`, `goes with the user's prompt`, `goes when the session exits`, `is not set by a subagent's stop`.
- [ ] **Step 2:** Run both files → FAIL. - [ ] **Step 3:** Implement. - [ ] **Step 4:** → PASS, and `pnpm typecheck` (the phone's field map in `phone.ts` leaves `asks` out).
- [ ] **Step 5:** `git commit -m "feat(daemon): note a reply that ends with a question to the user"`

### Task 4: Links across machines

**Files:** Create `packages/fleet/src/links.ts`; modify `fleet.ts` (beside `context.prefs`), `index.ts`; test `packages/fleet/test/links.test.ts`.

**Interfaces — Produces:** `Fleet.links(): readonly SessionLink[] | null` (`null`: no connected daemon sends them) and `useLinks(fleet): readonly SessionLink[] | null`. Ids are qualified with `qualify(machine, id)`, `a < b` restored; a machine's links go when it goes offline; the same array is returned while nothing changed.

- [ ] **Step 1: Failing tests:** `qualifies both ends`, `joins two machines`, `drops a machine that disconnects`, `null with older daemons`, `same array when a snapshot repeats the same links`.
- [ ] **Step 2:** `pnpm --filter @ledge/fleet exec vitest run test/links.test.ts` → FAIL. - [ ] **Step 3:** Implement. - [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(fleet): merge the day's links across machines"`

### Task 5: Board model and placement

**Files:** Create `…/constellation/model.ts`, `place.ts`; test `apps/desktop/test/constellation-model.test.ts`, `constellation-place.test.ts`.

**Interfaces — Consumes:** `sceneOf` (`../layout`), `heirsOf`. **Produces:**
```ts
export type BoardState = 'work' | 'approval' | 'question' | 'free' | 'starting' | 'error' | 'offline';
export interface BoardAgent { session: Session; /** First session of the relay chain: keeps the place. */ seat: string; zone: string; state: BoardState; topic: string | null; doing: string | null; helpers: readonly Helper[] }
export interface BoardZone { key: string; project: Project | null; rig?: RigRoomInfo; agents: BoardAgent[] }
export function boardOf(scene: AtelierScene, o: { sessions: readonly Session[]; tasks: readonly Task[]; projectIdOf(s: Session): string | null; helpers: boolean; held?: Session | null }): BoardZone[];
export interface Spot { x: number; y: number }
export interface ZonePlan { w: number; h: number; hub: string | null; slots: readonly Spot[]; at: ReadonlyMap<string, number> }   // seat → slot index
export function planZone(seats: readonly string[], weight: (a: string, b: string) => number, prev?: ZonePlan): ZonePlan;
export function placeZones(zones: readonly { key: string; w: number; h: number }[], kept: Readonly<Record<string, Spot>>): Map<string, Spot>;
```

Decided: zones ordered by agent count, « Sans projet » last, `held` (the popup's session) added back to its zone once `order` dropped it. `question` = a waiting question or `asks` while idle; a working agent with `asks` is `work` and keeps the badge (`badgeOf(agent): 'approval' | 'question' | null`). `topic` = the open task given to it, else `taskOf(session)`.
Placement values, from the mockup's `layout()`: up to 3 agents a row, first at (150, 150), step 230, zone 230 n + 70 by 310; from 4, hub at the centre, ellipse `rx = max(270, 56 K)`, `ry = max(230, 36 K)`, zone `2 rx + 280` by `2 ry + 255`, order improved by swapping pairs until no swap lowers `Σ weight × distance`. With `prev`: known seats keep their slot, a leaver frees its slot, a newcomer takes the free slot closest to those it talks to. A full plan is redone only when no slot is free. Zones: the first at (0, 0), the others stacked at its right, gaps 70 and 60; `kept` positions win.

- [ ] **Step 1: Failing tests:** `three agents in a row`; `hub is the one who talks most`; `agents that talk are neighbours` (6 agents, pairs a–b and c–d: both adjacent on the ellipse); `same places whatever the weights once planned`; `a leaver's place goes to the next one, nobody moves`; `a relay keeps its seat's place`; `no two agents closer than 190 px for 1 to 30 agents`; `a zone moved by hand stays`; model: `an idle agent that asks is a question`, `a working one keeps the badge`, `« Sans projet » is last`, `the session read in the popup stays when it ends`, `rigs grouping gives one zone per rig`.
- [ ] **Step 2:** `pnpm --filter desktop exec vitest run test/constellation-model.test.ts test/constellation-place.test.ts` → FAIL. - [ ] **Step 3:** Implement. - [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(desktop): place the Atelier's agents as a constellation"`

### Task 6: Board links

**Files:** Create `…/constellation/links.ts`; test `apps/desktop/test/constellation-links.test.ts`.

**Interfaces — Produces:**
```ts
export const HOT_MS = 600_000;
export interface BoardLink { key: string; a: string; b: string; count: number; at: number; hot: boolean; task: Task | null }  // session ids, key `a\nb`
export function boardLinks(o: { links: readonly SessionLink[] | null; sessions: readonly Session[]; tasks: readonly Task[]; shown: ReadonlySet<string>; heirs: ReadonlyMap<string, string>; now: number }): BoardLink[];
export interface Curve { from: Spot; mid: Spot; to: Spot }
export function curveOf(a: Spot & { r: number }, b: Spot & { r: number }, others: readonly Spot[]): Curve;   // `others`: [] between two zones
export function pointOn(c: Curve, t: number): Spot;
export function chipSpot(c: Curve, taken: readonly { x0: number; y0: number; x1: number; y1: number }[]): Spot;  // tries .5 .42 .58 .34 .66 .27 .73
```
`links: null` falls back on each session's `lastMessage.peer` (count 1). `task`: the latest open task between the two. Curve and chip rules: the mockup's `curve()` and `spot()` (detour when another agent is under 95 px of the line).

- [ ] **Step 1: Failing tests:** `hot under ten minutes, then old`; `an open task has its line without any message`; `a task given back loses it`; `falls back on lastMessage with an older daemon`; `no line to an agent that is not shown`; `the curve passes at least 60 px from an agent in the way`; `a chip never covers a label when one of its seven places is free`.
- [ ] **Step 2–4:** Run `test/constellation-links.test.ts` → FAIL, implement, → PASS.
- [ ] **Step 5:** `git commit -m "feat(desktop): work out the lines between the Atelier's agents"`

### Task 7: Camera, drawing and gestures

**Files:** Create `useCamera.ts`, `useAgentDrag.ts`, `Board.tsx`, `AgentNode.tsx`, `Zone.tsx`, `LinkLayer.tsx`, `styles/constellation.css` (imported in `app.css`); modify `i18n/fr.ts`, `en.ts` (`t.board.*`); test `apps/desktop/test/constellation-camera.test.tsx`, `constellation-board.test.tsx`.

**Interfaces — Consumes:** Tasks 5, 6. **Produces:**
```ts
export interface Camera { x: number; y: number; s: number }
export interface CameraApi { camera: Camera; fitted: boolean; stageRef: RefObject<HTMLDivElement | null>; toScreen(p: Spot): Spot; panBy(dx: number, dy: number): void; zoomTo(s: number, at?: Spot): void; step(d: 1 | -1): void; fit(): void; frame(box: { x: number; y: number; w: number; h: number }): void; keys: ScreenKeyHandler }
export function useCamera(world: { w: number; h: number }): CameraApi;
export const NO_PAN = '[data-agent],.board-chip,.board-popup,.zoom-controls,.ledge-desk,button,a,input,textarea,select';
export interface BoardProps extends AtelierProps { links: readonly SessionLink[] | null; renderChat: RenderChat }   // RenderChat: Task 9
export function Board(p: BoardProps): JSX.Element;
```

Decided: the world is one element under `transform: translate() scale()`; labels and chips carry `scale: max(1, .86 / s)`; under `s < 0.62` only name and badge show. Circle radius 48 px, 36 px when free. State words from the spec's §4 table: « Au travail », « Votre accord », « Une question », « Disponible depuis … ». Zone head: « N au travail » or « au calme ». Hover, focus or selection dims what is not linked to the agent. A zone is dragged by its title, its place kept under `desktop.atelier.zones`. Helpers are small satellites near their parent. Keys kept from `Atelier.tsx`: J K ↓ ↑, Entrée (opens the popup), E, Suppr, F2, T, context menu. `useAgentDrag` starts past 8 px, only for `launcher` sessions that are online, drops on a zone through `filing.file(s, project)`, never on a rig. The pack's `floor`, `clouds`, `zone`, `plaque`, `props`, mascots and icons are worn; `table`, `note`, `ink`, `walls`, `chairs` do nothing.

- [ ] **Step 1: Failing tests:** camera: `wheel keeps the point under the pointer still`, `bounds .3 and 2.5`, `double click on a zone frames it`, `keys + − 0 and Space`; board: `a press moved by 6 px on an agent opens it`, `a press on an agent never pans`, `a render between press and release keeps the click` (rerender with a new `lastMessage` on the agent between `pointerdown` and `pointerup`), `one agent changing redraws only that one` (render counter over 30 agents), `each state says its word`, `hover dims the agents without a link`, `dropping an agent on another project files it`, `dropping on a rig does nothing`, `J, Entrée, E, F2 act on the chosen agent`, `under .62 only name and badge`.
- [ ] **Step 2:** Run both files → FAIL. - [ ] **Step 3:** Implement. - [ ] **Step 4:** → PASS, `pnpm --filter desktop typecheck` → 0 errors.
- [ ] **Step 5:** `git commit -m "feat(desktop): draw the constellation board"`

### Task 8: Speech bubbles and flying messages

**Files:** Create `SpeechLayer.tsx`; reuse `useMessageClock`, `BUBBLE_MS` and the task transmissions of `../MessageLayer.tsx` (export `useRecentTransmissions`); test `apps/desktop/test/constellation-speech.test.tsx`.

**Interfaces — Produces:** `SpeechLayer({ agents, links, camera, clock, tasks, still, ready })`, where `ready(key: string): Promise<void>` resolves once the link's first-contact animation ended (Task 10; resolved at once until then).

Decided: 5 s bubble above the sender at constant screen size, three at most (the oldest leaves). One envelope per recipient, 1300 ms along the curve, the pack's `message` image in its place. A click on a bubble opens the pair popup.

- [ ] **Step 1: Failing tests:** `three bubbles at most`, `a message to two agents flies twice under one bubble`, `no envelope while still, the bubble stays`, `the envelope waits for ready`.
- [ ] **Step 2–4:** Run → FAIL, implement, → PASS. - [ ] **Step 5:** `git commit -m "feat(desktop): show messages travelling on the constellation"`

### Task 9: The chat popup

**Files:** Create `ChatPopup.tsx`, `PairPopup.tsx`, `popupPlace.ts`; modify `session/memory.ts`, `session/Reply.tsx`, `session/SessionPage.tsx` and `Workspace.tsx` (`compact?: true`); test `apps/desktop/test/constellation-popup.test.tsx`, `session-memory.test.ts`, cases in the Reply test file.

**Interfaces — Produces:**
```ts
export type PopupTarget = { kind: 'agent'; id: string; helper?: string } | { kind: 'pair'; a: string; b: string };
export type RenderChat = (o: { session: Session; helper?: string; view: SessionView; onView(v: SessionView): void }) => ReactNode;
export function popupPlace(o: { agent: Spot & { r: number }; view: { w: number; h: number }; width: number; height: number; busier: 'left' | 'right' }): { x: number; y: number; side: 'left' | 'right'; pan: Spot };
// SessionMemory gains: subscribe(key: string, fn: () => void): () => void
```

Decided: 440 px for Fil, 760 px for Terminal, at most the stage minus 28 px. Side: the one with fewer hot links; `pan` moves the board just enough. The popup is drawn outside the scaled layer and follows its agent. Header: logo, name, state, Fil | Terminal, « Ouvrir dans un onglet », close. The view starts at `startViewOf(session)`, lasts until closing, and goes with « Ouvrir dans un onglet ». `compact` hides `SessionBar`, `SidePane` and the right panel, and keeps thread, decisions, questions, plan, reply, `AgentView`. Closing: same agent, floor click without a pan, cross, Escape. Escape closes what the page has open first, and in Terminal goes to the terminal. Focus enters the popup and returns to the agent. `Reply` follows `memory.subscribe` (an equal value changes nothing). `PairPopup` uses `useConversations` and `ConversationTab`, with « Ouvrir le chat de … » for each. The popup is anchored to the seat: when a relay takes it, the popup stays on the session being read, says « Relève » with « Ouvrir le chat de <nouvelle session> », and that seat shows the new session (`held` is then not added a second time).

- [ ] **Step 1: Failing tests:** `opens beside the agent and closes on the same agent, the floor, the cross, Escape`; `panning keeps it open`; `another agent replaces it`; `Escape closes the slash menu first`; `Escape in Terminal does not close it`; `focus goes in and comes back`; `starts on the default view and forgets a change once closed`; `a draft typed in the popup shows in the open tab, and back`; `the session ends while the reader types: the popup and the draft stay`; `a relay arrives while the old session is read: one seat, the popup offers the new one`; `its machine goes offline: the popup says so and stays`; `a terminal shown in a tab offers « Afficher ici »`; `a count opens the exchange of the two`; `popupPlace` stays inside an 800 × 600 stage at each corner.
- [ ] **Step 2–4:** Run → FAIL, implement, → PASS, then `pnpm --filter desktop exec vitest run test/session` → PASS.
- [ ] **Step 5:** `git commit -m "feat(desktop): open one chat beside its agent in the Atelier"`

### Task 10: Étoile animations

**Files:** Create `motion/changes.ts`, `motion/play.ts`; modify `Board.tsx`, `AgentNode.tsx`, `LinkLayer.tsx`; test `apps/desktop/test/constellation-motion.test.tsx`.

**Interfaces — Produces:**
```ts
export type Change = { kind: 'arrive' | 'leave' | 'relay'; seat: string } | { kind: 'connect'; key: string; from: string; to: string };
export function changesOf(before: BoardShot | null, after: BoardShot): Change[];   // BoardShot = { seats: Map<seat, sessionId>; links: Set<key>; talkers: Map<key, senderId> }
export function playChange(c: Change, ctx: PlayContext): { done: Promise<void>; cancel(): void };
```

Decided: `before === null` (opening), a changed filter or grouping, and a zone appearing with the first snapshot give no change. A `connect` is a link between two agents both already shown; the ones of an arriving agent are drawn by its arrival. Values are the mockup's `arrive`, `leave`, `relay`, `connect`: arrival 1 s then its lines 420 ms each, 45 ms apart; exit 1.1 s; relay 800 ms and « Relève » 2.2 s; connect 200 ms + 720 ms, chip pop 360 ms. Arrivals together start 110 ms apart. A leaving node is drawn apart, `aria-hidden`, without pointer events. During an animation the agent's button stays clickable. Without `Element.animate`, or when still, everything is at its final state at once. Every helper element is removed by `done` or `cancel`.

- [ ] **Step 1: Failing tests** (fake `Element.animate`): `opening animates nothing`; `changing the filter animates nothing`; `an arrival with three links gives one arrive, no connect`; `a first message between two shown agents gives one connect, from the sender`; `a second message gives nothing`; `a relay is not a leave and an arrive`; `an agent leaving during its arrival leaves nothing behind`; `an agent leaving during a connect ends it`; `a click during the arrival opens the chat`; `pause and reduced motion: no animation, final state`.
- [ ] **Step 2–4:** Run → FAIL, implement, → PASS. - [ ] **Step 5:** `git commit -m "feat(desktop): animate arrivals, exits, relays and first contacts"`

### Task 11: Animations a pack describes

**Files:** Modify `packages/protocol/src/packs.ts`, `packages/ledge/src/daemon/packs.ts` (strip size), `packages/ui/src/pack.ts`, `docs/guides/packs.md`, `docs/guides/pack-modele/pack.json` (unchanged look: no animation field, one sentence in the guide); create `motion/packMoves.ts`; test `packages/protocol/test/packs.test.ts`, `packages/ledge/test/packs.test.ts`, `packages/ui/test/pack.test.tsx`, `apps/desktop/test/constellation-pack-moves.test.ts`, `packs.test.tsx`.

**Interfaces — Produces:**
```ts
PackMascotSchema += { moving?: PackFile };   PackAtelierSchema += { animations?: PackAnimations };
interface PackEffect { image: PackFile; frames: number /* int 2–24 */; size?: number /* 16–320, 120 */; at?: number /* 0–1 */; loop?: boolean }
interface PackStep { at: number; x?: number; y?: number; scale?: number; rotate?: number; opacity?: number }  // 1–12, `at` increasing; |x| |y| ≤ 400, scale 0–3, |rotate| ≤ 720
interface PackMove { duration?: number /* 150–2000, 800 */; moves: 'walk' | 'hop' | 'flip' | 'fade' | PackStep[]; image?: 'moving'; effect?: PackEffect }
interface PackAnimations { arrive?: PackMove; leave?: PackMove; relay?: PackMove; connect?: { duration?: number; effect?: PackEffect; line?: Hex } }
export function packAnimations(p: Pack | null): PackAnimations | null;             // @ledge/ui/pack, blob URLs only
export function keyframesOf(m: PackMove, moment: 'arrive' | 'leave' | 'relay', side: 1 | -1): Keyframe[];
```
`walk` fits `arrive` and `leave`, `flip` fits `relay`; elsewhere refused. Ledge forces the rest pose (0, 0, scale 1, 0°, opacity 1) at the end of an arrival, at the start of an exit, at both ends of a relay. `x` positive goes outwards. `moving` is drawn to the right and mirrored as needed. The daemon refuses a strip whose width is not `frames × height` with `bad_manifest` and `atelier.animations.<moment>.effect.frames`. A moment without a description plays Étoile. Animations are worn with the scenery (`packWears`). Port the mockup's `checkAnims`, `track`, `strip`, `packPlay`.

- [ ] **Step 1: Failing tests:** protocol: `accepts the spec's example` (the JSON of the spec's §8, verbatim), `refuses` each of: 13 steps, steps out of order, duration 90000, `moves: "boom"`, `flip` on arrive, 25 frames, an image with a folder, `line: "red"`; `packFiles lists strips and moving images`; `a pack without animations is unchanged`. Daemon: `refuses a strip that does not match its frames, naming the field`. UI: `an image that did not come gives no effect`. Desktop: `arrival ends at rest whatever the pack says`, `x is mirrored on the left side`, `a missing moment plays Étoile`, `pause stops a pack too`; store: `nested strips get their blob URL`.
- [ ] **Step 2–4:** Run the five files → FAIL, implement, → PASS. - [ ] **Step 5:** `git commit -m "feat(packs): let a pack describe the Atelier's animations"`

### Task 12: Switch over and remove the tables

**Files:** Modify `apps/desktop/src/App.tsx` (mount `Board` with `links` and `renderChat` from the `SessionPlace` props of the session tab, `compact`), `settings/Appearance.tsx`, `i18n/*`, `styles/pack.css`, `app.css`; delete `Atelier.tsx`, `ProjectRoom.tsx`, `ProjectTable.tsx`, `Unassigned.tsx`, `Plants.tsx`, `plantSpots.ts`, `seats.ts`, `useAtelierView.ts`, the `Wire` part of `MessageLayer.tsx`, `atelier-tree.css`, `atelier-corner.css`, `atelier-skin.css` rules that no one uses, and their tests (`atelier.test.tsx`, `atelier-table.test.tsx`, `atelier-zoom.test.tsx`, `atelier-manage.test.tsx`). Keep `filing.ts`, `layout.ts`, `MoveTo.tsx`, `LedgeDesk.tsx`.

- [ ] **Step 1:** Before deleting a test file, list its cases; port to `constellation-*.test.tsx` each one that still holds (menu, filing, broadcast in the zone's menu, requests on Ledge's desk, empty project, detached window). Write the list in the commit body.
- [ ] **Step 2:** Failing test in `test/ide/`: `the Atelier tab shows the board, opens a chat and keeps the tab`; run → FAIL.
- [ ] **Step 3:** Switch, delete, remove « agents autour d'une table » from the settings.
- [ ] **Step 4:** `git grep -nE "ProjectTable|useSeats|atelier/seats|plantSpots" apps/desktop` → nothing; `pnpm typecheck`; `pnpm --filter desktop test`; `pnpm --filter @ledge/mobile test` → PASS, no file of `packages/ui/src/atelier` in `git diff --stat kl/main`.
- [ ] **Step 5:** `git commit -m "feat(desktop): replace the Atelier's tables with the constellation"`

### Task 13: Real browser proof

**Files:** Rewrite `apps/desktop/e2e/atelier.spec.ts`, `atelier-visual.spec.ts`, `atelier-explorer.spec.ts`, `ide-atelier.spec.ts`, `ide-settings-atelier.spec.ts` against the board; extend `packs.spec.ts`, `pack-fixture.ts`.

- [ ] **Step 1:** Write: `opens the chat of each of ten agents at 30 %, 100 % and 250 %`; `opens it with a message arriving between press and release` (real mouse, 5 px of tremble); `popup inside the window at 1024 × 700`; `keyboard alone: walk, open, reply, close`; `first message of two agents draws its line, then the envelope`; `arrival and exit leave no extra element`; `pack with and without animations`; `terminal in the popup gives the pane its size back once closed`; `30 agents: 60 frames in at most 1200 ms while panning`.
- [ ] **Step 2:** `pnpm --filter desktop exec playwright test e2e/atelier*.spec.ts e2e/ide-atelier.spec.ts e2e/ide-settings-atelier.spec.ts e2e/packs.spec.ts --workers=2` → PASS.
- [ ] **Step 3:** Zoomed captures, light and dark, French and English, worn pack; compare with the mockup and list each difference for the owner.
- [ ] **Step 4:** `git commit -m "test(desktop): prove the constellation in a real browser"`

### Task 14: Guides, clip, site and the red panda pack

**Files:** `docs/guides/ledge-guide.md` (Atelier sections), `docs/guides/packs.md` (a table for the four moments), `docs/whats-up/<version>/` (one clip: board, chat, first contact, pack), `apps/site` captures of the Atelier. Outside the repository: `~/Workspace/ledge-packs/panda-roux`.

- [ ] **Step 1:** Guides; `pnpm --filter @ledge/protocol exec vitest run test/packs.test.ts` (it reads `packs.md`) → PASS.
- [ ] **Step 2:** Record the clip and the site's captures as `docs/whats-up/README.md` and `apps/site/README.md` say, fictional sessions only.
- [ ] **Step 3:** « Pandas roux »: draw the leaves and firefly strips in the pack's style and `claude-marche` as `moving`; show them to the owner. Copy to `~/.ledge/packs/panda-roux` or the gallery only with the owner's go.
- [ ] **Step 4:** `git commit -m "docs: present the constellation Atelier"`

### Task 15: Owner's trial

- [ ] **Step 1:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, one after another → PASS.
- [ ] **Step 2:** With the owner's go, build the Windows installer and have the owner try: the real team, a real terminal in the popup, full screen, detached window, light and dark, pack. The daemon must also be the new one for the day's counts.
- [ ] **Step 3:** Correct what comes back, then ask for the go to open the pull request.
