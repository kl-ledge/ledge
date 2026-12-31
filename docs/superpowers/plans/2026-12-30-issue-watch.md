# Issue Watch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Ledge daemon watches a GitHub repository's issues and gives each new one, once, to an OpenRig seat, so the bot's timer can be removed.

**Architecture:** A new `packages/ledge/src/daemon/issues/` folder: pure modules (what an issue is, its brief, its problems) around one service that runs a pass every 2 minutes. GitHub goes through `forge/run.ts`, OpenRig through `RigRun` and `SeatForwarder`. Settings and state live in `~/.ledge/issues.json`; the CLI drives it over `issues.cmd`.

**Tech Stack:** TypeScript (NodeNext, `.js` imports), zod, vitest, `gh`, `rig` 0.8.4.

**Spec:** `docs/superpowers/specs/2026-12-30-issue-watch-design.md`

**Source to port:** `scripts/issue-bot.mjs` and `test/issue-bot.test.ts` on branch `feat/github-issue-bot`. The branch is not on this PC: on Legion, `~/development/ledge-wt-issue-bot`. « The bot's X » below means that function there.

## Global Constraints

- Pass every 2 min; `graceMinutes` 15; `perPass` 3; `staleHours` 2; wake timeout 30 min; `gh` failure told after 30 min; `/tmp` told at 60 %, cleared under 50 %; sign-in end told 3 days ahead; at most 5 pages of 50 issues; issue text cut at 8,000 characters; title at `TASK_TITLE_MAX` (200).
- Row id of an issue: `rowId('ext:github-issues', 'ext:github-issues:issue:<owner>:<name>:<n>')`. #283 of `kl-ledge/ledge` gives `qitem-ledge-task-4dae726c72fa082fcb565710`.
- Source of every row: `github-issues@external`. Every row to `ledge@external` has `--summary` and `--evidence-ref`.
- No shell: argument lists only. No network in tests: fake `gh` (`ForgeRun`) and fake `rig` (`RigRun`), and the isolated `LEDGE_HOME` tests already get.
- Never restart or replace the installed daemon, never touch the real `~/.ledge`.
- Text the owner sees exists in French (the typed source) and English. Code and comments in English, comments as prose.
- New wire fields are optional. The phone and other machines' daemons cannot send `issues.*`.
- Errors shown or logged pass through `redact` (`forge/run.ts`).
- Commit messages: `type(scope): summary`, ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. No push without the owner's go.

## Review Focus

1. A label, a login or a title holding hidden or bidirectional characters, or a line break: shown as `[U+XXXX]` or folded into one line, in the brief and in asks (Task 3).
2. `~/.ledge/issues.json` present but unreadable or half-written: the watch stops and says so; it never takes a new baseline, which would drop issues silently (Task 1).
3. The clock jumps back, or the PC sleeps for hours: no negative age, and an issue is neither given early nor told stale at the first pass after waking (Task 6).
4. The repository is renamed or made private: `gh` answers 301 or 404. The owner is told after 30 minutes, and nothing is marked handled (Task 6).
5. The target seat was removed or renamed in the rig: absent from a readable `rig ps`. Held and told as « siège introuvable », never sent to the coordinator to wake (Task 4).

## Files

| File | Holds |
|---|---|
| `packages/protocol/src/issues.ts` | wire schemas and types |
| `packages/ledge/src/daemon/issues/state.ts` | the kept state, its file, instruction files |
| `…/issues/reader.ts` | reading issues from `gh` |
| `…/issues/related.ts` | existing work that names an issue |
| `…/issues/brief.ts` | title, brief, ask and wake texts (pure) |
| `…/issues/health.ts` | seat state and problems (pure, plus three probes) |
| `…/issues/rig.ts` | every `rig` call |
| `…/issues/service.ts` | the pass, the timer, the commands |
| `…/issues/importBot.ts` | the bot's state to a watch's state |
| `packages/ledge/src/cli/issues.ts` | `ledge issues …` |

---

### Task 1: Schemas and kept state

**Files:** Create `packages/protocol/src/issues.ts`, `packages/ledge/src/daemon/issues/state.ts`. Modify `packages/protocol/src/index.ts`, `packages/protocol/src/messages.ts` (both unions beside the routine schemas, `DaemonInfoSchema`), `packages/ledge/src/paths.ts`. Test `packages/protocol/test/issues.test.ts`, `packages/ledge/test/issues-state.test.ts`.

**Interfaces — produces:**

```ts
// protocol/src/issues.ts
IssueWatchSchema = { origin: string /* github.com/owner/name */; seat: string; checkout?: string;
  authors: 'all' | 'collaborators'; featureLabels: string[]; graceMinutes: number; perPass: number;
  staleHours: number; wake: 'coordinator' | 'no'; state: 'on' | 'paused' }
IssueStatusSchema = z.enum(['giving', 'given', 'proposed', 'skipped', 'closed'])
IssueEntrySchema = { status: IssueStatus; at: string; title?: string; author?: string; association?: string;
  qitem?: string; ask?: string; answer?: 'do' | 'later'; feature?: true; review?: number[]; settled?: true;
  brief?: { title: string; text: string } /* daemon only, stripped from the wire */ }
IssueProblemSchema = { key: string; text: string; since: string }
IssueWatchViewSchema = { watch: IssueWatch; baseline?: number; lastReadAt?: string; held: number[];
  issues: Record<string, IssueEntry>; problems: IssueProblem[]; instructions: { file: string; own: boolean; error?: string }[] }
issues.cmd = { type: 'issues.cmd'; rid; op: 'add'|'edit'|'pause'|'resume'|'rm'|'give'|'preview'|'list'|'import';
  repo?: string; watch?: Partial<IssueWatch>; number?: number; confirm?: true; imported?: unknown; dryRun?: true; by?: string }
issues.result = { type: 'issues.result'; rid; views?: IssueWatchView[]; brief?: { title; text }; related?: string;
  reason?: string; code?: 'forbidden'|'unknown'|'exists'|'invalid'|'unreadable'|'failed' /* .catch('invalid') */ }
DaemonInfoSchema.issues?: boolean
// daemon/issues/state.ts
interface KeptWatch { watch: IssueWatch; baseline?: number; issues: Record<string, IssueEntry>;
  told: Record<string, { at: string; cleared?: string }>; wake?: { id: string; at: string }; removed?: true }
interface KeptState { v: 1; watches: Record<string /* origin */, KeptWatch> }
type Loaded = { ok: true; state: KeptState } | { ok: false; error: string }
loadIssues(path: string): Loaded            // ENOENT is { ok: true } and empty; bad JSON or shape is { ok: false }
issuesJournal(path: string): Journal<KeptState> & { flush(): Promise<void> }
newWatch(input: Partial<IssueWatch> & { origin: string; seat: string }): IssueWatch   // defaults of spec §5
normalOrigin(s: string): string | null      // repositoryId + forgeOf; GitHub only; owner/name exactly
instructions(dir: string, origin: string): Promise<{ bug: string; feature: string; review: string; files: IssueWatchView['instructions'] }>
paths().issues      // ~/.ledge/issues.json
paths().issuesDir   // ~/.ledge/issues
```

- [ ] **Step 1: Failing tests.** Protocol: a watch round-trips; an unknown `code` reads `invalid`; an unknown extra key is dropped, not refused. State: `newWatch` gives `collaborators`, `['enhancement','feature']`, 15, 3, 2, `coordinator`, `on`; `normalOrigin` accepts `https://github.com/kl-ledge/ledge.git` and `git@github.com:kl-ledge/ledge.git`, refuses a GitLab URL and `github.com/a`; no file loads empty; `{"v":1,` loads `{ ok: false }`; a missing `feature.md` gives the default with `own: false`, an unreadable one gives the default with an `error`.
- [ ] **Step 2:** `pnpm --filter @ledge/protocol test issues` and `pnpm --filter @paradow/ledge exec vitest run test/issues-state.test.ts`. Expected: FAIL, modules missing.
- [ ] **Step 3: Implement.** Default instruction texts ship in `state.ts`, in French and English, four lines each: check existing work, reproduce (bug) or read and split (feature) or review the PR (review), report to the owner, change nothing before their go.
- [ ] **Step 4:** Run both again, then both packages' typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(protocol): describe issue watches and keep their state`.

### Task 2: Read issues and existing work

**Files:** Create `reader.ts`, `related.ts`. Test `packages/ledge/test/issues-reader.test.ts`, `issues-related.test.ts`.

**Interfaces — consumes:** `ForgeRun`, `errorText`, `classify` from `forge/run.ts`. **Produces:**

```ts
interface Issue { number: number; title: string; body: string; url: string; author: string; association: string;
  createdAt: string; labels: string[]; closed: boolean }
type Read<T> = { ok: true; value: T } | { ok: false; kind: 'missing' | 'unauthenticated' | 'error'; error: string }
readIssues(run: ForgeRun, origin: string, reached: (n: number) => boolean): Promise<Read<{ issues: Issue[]; truncated: boolean }>>
readIssue(run: ForgeRun, origin: string, n: number): Promise<Read<Issue>>
interface RelatedPr { number: number; title: string; state: string; branch: string; url: string; author?: string }
interface Related { prs: RelatedPr[]; remote: string[]; local: string[]; worktrees: string[]; errors: string[] }
namesIssue(name: string, n: number): boolean
prNamesIssue(pr: { title?: string; body?: string; headRefName?: string }, n: number): boolean
findRelated(run: ForgeRun, o: { origin: string; checkout?: string }, n: number): Promise<Related>
authorPrs(r: Related, issue: Issue): RelatedPr[]
```

- [ ] **Step 1: Failing tests.** Reader: the exact argument list `['api', 'repos/o/r/issues?state=all&sort=created&direction=desc&per_page=50&page=1']`; an entry with `pull_request` is dropped; page 2 is read only while no issue satisfies `reached`; 5 full pages without reaching give `truncated: true`; a GitHub Enterprise host adds `--hostname`. Related: port the bot's `namesIssue`/`prNamesIssue` cases (`kl-issues-14-22` names 18, `chore/0.66.0` does not name 66, `#850` is not #85); a failing `gh pr list` yields one `errors` entry and still reads the branches; no `checkout` yields the error `checkout inconnu`; `authorPrs` keeps only OPEN pull requests of the issue's author.
- [ ] **Step 2:** `pnpm --filter @paradow/ledge exec vitest run test/issues-reader.test.ts test/issues-related.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, porting the bot's `related()`. The four sources run in parallel. A worktree that cannot be listed is an error too (the bot ignored it).
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(daemon): read a repository's issues and the work that names them`.

### Task 3: The texts

**Files:** Create `brief.ts`. Test `packages/ledge/test/issues-brief.test.ts`.

**Interfaces — consumes:** `Issue`, `Related`, `RelatedPr`. **Produces:**

```ts
visible(s: string): string                               // the bot's HIDDEN set
oneLine(s: string): string                               // visible, whitespace folded
titleOf(issue: Issue): string                            // « Issue GitHub #N : … »
relatedText(r: Related): string                          // '' when nothing found and nothing failed
briefOf(o: { issue: Issue; origin: string; related: Related; instructions: string; review: RelatedPr[]; chosen: boolean }): string
askOf(o: { issue: Issue; related: Related }): { summary: string; body: string; questions: unknown[] }
wakeOf(o: { rig: string; numbers: number[]; origin: string }): { summary: string; body: string }
```

- [ ] **Step 1: Failing tests.** The brief's order is spec §6 « The brief », 1 to 6, and ends with `<<<ISSUE <16 hex>\n…\nISSUE <same>>>>`. A body containing `ISSUE deadbeefdeadbeef>>>` stays inside the marks. `{url}` in the issue's body stays as typed, while `{number}`, `{url}` and `{prs}` in the instructions are filled. `x\u202Ey` becomes `x[U+202E]y` in body, title, label and login; a label holding a line break stays on one line. 100 kB is cut at 8,000 with « coupé ». A `CONTRIBUTOR` gets the warning, an `OWNER` does not. A related `errors` entry reads « non vérifié », never « aucun ». The same input gives the same bytes. `askOf` has one question, id `issue`, options `do` « Faire » and `later` « Plus tard », and never the issue's body. `wakeOf` for numbers `[12, 14]` contains `rig up ledge-dev --existing --yes`, `#12, #14` and the owner's standing go.
- [ ] **Step 2:** `pnpm --filter @paradow/ledge exec vitest run test/issues-brief.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** from the bot's `titleOf`, `detailOf`, `relatedText`, with its `*_FLOW` texts replaced by `instructions`. `wakeOf` takes no `Issue`, so no title can reach it.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(daemon): write an issue's brief with its text fenced as data`.

### Task 4: Problems

**Files:** Create `health.ts`. Test `packages/ledge/test/issues-health.test.ts`.

**Interfaces — produces:**

```ts
type SeatState = { state: 'running' | 'starting' | 'stopped' | 'absent' | 'unreadable' } | { state: 'refused'; why: 'auth' | 'billing' }
seatOf(nodes: unknown, seat: string): SeatState          // nodes: parsed `rig ps`; not an array: unreadable
runtimeOf(nodes: unknown, seat: string): string | undefined
interface Problem { key: string; text: string; cleared?: string }
loginProblems(status: unknown, now: number): Problem[] | null   // null: unreadable
tmpProblems(i: { size: number; used: number }, o: { alerted: boolean; top: string[] }): Problem[]
diffProblems(told: Record<string, unknown>, current: Problem[], read: (key: string) => boolean): { raise: Problem[]; clear: string[] }
```

Keys: `seat`, `wake`, `login`, `login-expiry:<iso>`, `stale:<n>`, `tmp`, `gh`, `pages`, `state`.

- [ ] **Step 1: Failing tests.** Port the bot's four health cases, with its thresholds. `seatOf`: `sessionStatus: 'running'` with `startupStatus: 'ready'` is `running`; `running` with another `startupStatus` is `starting`; `exited` is `stopped`; not listed in a readable answer is `absent`; an unknown `sessionStatus` is `unreadable`; `agentActivity` `{ rawEvent: 'StopFailure', reason: 'provider_auth_error' }` is `refused`/`auth` even when `exited`, and is ignored when `stale: true`. `diffProblems` does not clear a key whose source was not read.
- [ ] **Step 2:** `pnpm --filter @paradow/ledge exec vitest run test/issues-health.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, no machine name in a text (the bot wrote « Legion »).
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(daemon): tell a stopped seat from one that cannot sign in`.

### Task 5: The `rig` calls

**Files:** Create `rig.ts`. Test `packages/ledge/test/issues-rig.test.ts`.

**Interfaces — consumes:** `SeatForwarder.task`, `rowId`, `FORWARD_MS`, `RigRun`, `answerOf` (`openrigHuman.ts`), `COORDINATOR_SEAT`. **Produces:**

```ts
interface IssueRig {
  nodes(rig: string): Promise<unknown>                          // undefined when unreadable
  give(origin: string, n: number, seat: string, brief: { title: string; text: string }): Promise<{ ok: true; qitem: string } | { ok: false; reason: string }>
  ask(origin: string, n: number, ask: ReturnType<typeof askOf>, url: string): Promise<{ ok: true; qitem: string } | { ok: false; reason: string }>
  row(qitem: string): Promise<{ state: string; pickup?: string; seat?: string; answer?: 'do' | 'later' } | null>
  news(text: string, url: string, key: string): Promise<boolean>
  wake(id: string, text: ReturnType<typeof wakeOf>): Promise<boolean>
}
createIssueRig(run: RigRun, forward: SeatForwarder, tmp?: string): IssueRig
issueRid(origin: string, n: number): string                     // ext:github-issues:issue:<owner>:<name>:<n>
```

- [ ] **Step 1: Failing tests.** `rowId('ext:github-issues', issueRid('github.com/kl-ledge/ledge', 283))` is `qitem-ledge-task-4dae726c72fa082fcb565710`. `give` answered `reused`: reads the row; same seat is `ok`, another seat is `{ ok: false }` naming it. `ask` passes `--destination ledge@external --human-questions-file <path> --evidence-ref <url> --id <id>`, and its temporary file is gone afterwards, also on failure. `row` reads `humanAnswers: { issue: 'do' }` as `do`, a typed reply as `later`, no answer as undefined. `news` passes `--human-intent update` and an evidence ref. `wake` targets `coord-agent@ledge` with `--tags ledge-wake`. A `rig` exit code of null gives `undefined`, `null` or `false`, and never throws.
- [ ] **Step 2:** `pnpm --filter @paradow/ledge exec vitest run test/issues-rig.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Long bodies go through `--body-file` in a private temporary folder, except `give`, which keeps the forwarder's own form.
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(daemon): hand an issue to a seat, ask the owner, wake a rig`.

### Task 6: The pass

**Files:** Create `service.ts`. Test `packages/ledge/test/issues-service.test.ts`.

**Interfaces — consumes:** everything above. **Produces:**

```ts
interface IssueService { start(): void; stop(): Promise<void>; pass(origin?: string): Promise<void>;
  views(): IssueWatchView[]; run(cmd: IssuesCmd): Promise<IssuesResult> }
createIssueService(deps: { forge: ForgeRun; rig: IssueRig; journal: ReturnType<typeof issuesJournal>; loaded: Loaded; dir: string;
  signedIn: () => Promise<Set<string>>; checkoutOf: (origin: string) => string | undefined;
  claudeAuth: () => Promise<unknown>; tmp: () => Promise<{ size: number; used: number; top: () => Promise<string[]> } | null>;
  now?: () => number }): IssueService
PASS_MS = 120_000
```

One pass, in order: read; first pass sets `baseline` and stops; settle answers of `proposed` asks; classify new issues; check the seat; give, or hold and wake; check problems and tell. State is flushed before each `rig` call that creates a row.

- [ ] **Step 1: Failing tests, reading.** First pass gives nothing and sets `baseline` to the highest issue number. An issue 14 min old waits, 15 min old is given. Four ready: three given, the fourth next pass. Closed during its grace: `closed`. Two overlapping `pass()` calls read once. `gh` failing: nothing marked handled; `gh` told once after 30 minutes and cleared once; the next read waits 2, 4, 8, then 10 minutes. A 404 behaves the same. A host not in `signedIn()` is never called.
- [ ] **Step 2: Failing tests, exactly once.** Throwing before, during and after `rig.give`, then a new service on the saved file: one row id, the same bytes. An issue edited between two tries sends the first bytes. `loaded: { ok: false }`: no read, no baseline, problem `state`, and the file is not rewritten.
- [ ] **Step 3: Failing tests, features.** A labelled issue is asked once and not given. `do` gives it with `feature.md` after a new `findRelated`; reading `do` twice gives once. `later` is never asked again. Closed while it waits: not given even on `do`. A failed `ask` is tried again under the same id.
- [ ] **Step 4: Failing tests, held work.** Seat `stopped` with one ready issue: one `wake`, no `give`, no news; nine more passes make no second `wake`. Seat back: given, and a later stop with a new issue wakes again. Still stopped after 30 min: news once with « 1 issue attend ». Coordinator seat not `running`, or `wake: 'no'`: no wake, news at once. `absent`: news « siège introuvable », no wake. `refused` or signed out: news, no wake. `starting` or `unreadable`: held, nothing sent. Stopped with nothing ready: nothing sent. `rig.news` returning false: told again next pass. A row `unclaimed` after 2 h is told as `stale:<n>`; a `terminal` one is marked `settled` and no longer read. The clock set back one day, or forward ten hours: no issue younger than its grace is given and no `stale` is raised before the row was read at that pass.
- [ ] **Step 5:** `pnpm --filter @paradow/ledge exec vitest run test/issues-service.test.ts`. Expected: FAIL.
- [ ] **Step 6: Implement.** `wake.id` is `rowId('ext:github-issues', 'wake:<origin>:<ISO time of the request>')`, saved before the call and removed when the seat is seen `running`. `claudeAuth` is read only when `runtimeOf` says `claude-code`. The timer is `unref`'d. `stop()` waits for the running pass.
- [ ] **Step 7:** Same command. Expected: PASS.
- [ ] **Step 8: Commit** `feat(daemon): watch a repository's issues and give each new one once`.

### Task 7: Commands, import and wiring

**Files:** Create `importBot.ts`. Modify `service.ts` (`run`), `packages/ledge/src/daemon/server.ts` (option `issues?: IssueService`, case `issues.cmd` beside `routine.cmd`, `issues: true` in the snapshot's daemon info), `packages/ledge/src/daemon/index.ts` (create, start after `forge.start()`, stop and flush in `stop()`). Test `packages/ledge/test/issues-commands.test.ts`, `issues-server.test.ts`.

**Interfaces — produces:** `importBot(raw: unknown): { ok: true; repo: string; baseline: number; issues: Record<string, IssueEntry> } | { ok: false; reason: string }`

- [ ] **Step 1: Failing tests, commands.** `add` refuses an origin already watched (`exists`), a seat `absent` from a readable `rig ps`, and a repository `gh` cannot read (`unreadable`). `rm` then `add` keeps the given issues and the baseline. `give` without `confirm` returns `related` and gives nothing; with it, gives a `proposed`, `skipped` or older issue once; on a stopped seat it is refused with the reason. `preview` returns the brief and calls no `rig queue`. Any command that changes something with `by` set is `forbidden`; `list` and `preview` are not.
- [ ] **Step 2: Failing tests, import.** `sent` becomes `given` with the `qitem-…` id read from `answer`, `closed: true` becomes `settled`; `skipped` becomes `skipped`; `features` becomes `proposed` with no ask, and the next pass sends none. Importing twice changes nothing. A repository that differs from the watch's is refused. `dryRun` returns the view and saves nothing.
- [ ] **Step 3: Failing tests, server.** `issues.cmd` is answered over a real local socket. A server without the service answers `failed`. The phone gateway and a peer link refuse `issues.cmd` as an unknown operation.
- [ ] **Step 4:** `pnpm --filter @paradow/ledge exec vitest run test/issues-commands.test.ts test/issues-server.test.ts`. Expected: FAIL.
- [ ] **Step 5: Implement.** In `index.ts`: `execForge(forgeEnv)`; `execRun` with `forwardEnv`, as `server.ts:418`; `checkoutOf` from the projects' local folders by origin. Native Windows has no `rig`: do not create the service there.
- [ ] **Step 6:** Same command, then `pnpm --filter @paradow/ledge typecheck`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(daemon): drive issue watches by command and take over the bot's state`.

### Task 8: `ledge issues`

**Files:** Create `packages/ledge/src/cli/issues.ts`. Modify `packages/ledge/src/cli/main.ts` (`USAGE`, `case 'issues'`). Test `packages/ledge/test/issues-cli.test.ts`.

**Interfaces — produces:** `issuesArgs(args: string[]): Parsed | undefined`, `issuesOnClient(client: Client, args: string[], o: { env: NodeJS.ProcessEnv; ms: number; lang: Lang; confirm: (q: string) => Promise<boolean>; readFile: (p: string) => Promise<string> }): Promise<{ line: string; code: number }>`, `runIssues(args: string[]): Promise<{ line: string; code: number }>`

- [ ] **Step 1: Failing tests.** Every form of spec §9 parses, plus `add --paused` and `--wake no|coordinator`; `--grace -1` and an unknown flag print the usage with code 1. With `LEDGE_SESSION`, `LEDGE_CODEX_HOOK_SESSION` or `OPENRIG_SESSION_NAME` set, `add`, `edit`, `pause`, `resume`, `rm`, `give` and `import-bot` are refused before anything is sent; `list`, `show` and `preview` are not. `give` prints the existing work, asks, and sends `confirm` only on yes; `--yes` skips the question. `list --json` prints the views. A daemon whose snapshot lacks `issues` gets « mets Ledge à jour ». `add` says to watch a repository from one machine only.
- [ ] **Step 2:** `pnpm --filter @paradow/ledge exec vitest run test/issues-cli.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** on the model of `cli/routine.ts` (`TEXT` in `fr` and `en`, `langOf`, `daemonDown`).
- [ ] **Step 4:** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ledge): add ledge issues`.

### Task 9: The coordinator's role, the docs, the whole check

**Files:** Modify `packages/ledge/assets/openrig/coordinator/agents/coordinator/guidance/role.md`, `README.md`, `docs/guides/ledge-guide.md`. Create `openrig/issues/bug.md`, `feature.md`, `review.md` (the `ledge-dev` flow, word for word from the bot's `BUG_FLOW`, `FEATURE_FLOW`, `REVIEW_FLOW` and `MERGE`, with « Telegram » replaced by « Ledge »). Test `packages/ledge/test/openrig-coordinator.test.ts`.

- [ ] **Step 1: Failing test.** The shipped role contains `ledge-wake`.
- [ ] **Step 2: Implement.** Under « Ce que tu fais seul »: « Relancer une équipe arrêtée quand une ligne étiquetée `ledge-wake` le demande : la personne l'a autorisé en réglant la surveillance des issues. Lance la commande de la ligne, vérifie que le lead tourne, puis clos la ligne. Ne traite pas les issues : Ledge les donne lui-même. » The line about starting a team gains « (sauf une ligne `ledge-wake`) ».
- [ ] **Step 3:** Guide section « La surveillance des issues » and one README line: what it does, the commands, the three files, `--wake no`.
- [ ] **Step 4:** Run in parallel: `pnpm --filter @ledge/protocol test`, `pnpm --filter @paradow/ledge exec vitest run test/issues-*.test.ts test/openrig-coordinator.test.ts test/seat-forward.test.ts test/server.test.ts`, `pnpm typecheck`, `pnpm lint`. Then `pnpm --filter @paradow/ledge test` alone: timing-bound tests fail beside other suites. Expected: PASS.
- [ ] **Step 5: Commit** `docs(ledge): explain issue watches and let the coordinator wake a rig`.

### Task 10: Cut over on Legion

Each step changes the owner's machine or sends them something: **ask for their go first**, and do it only once a release carrying Tasks 1 to 9 runs there.

- [ ] **Step 1: One test question.** `rig queue create --source github-issues@external --destination ledge@external` with a two-option question. Expected: buttons in Ledge, and the choice in `rig queue show <id> --json` under `humanAnswers`. If it is refused, stop: spec §7 needs another road.
- [ ] **Step 2:** Follow spec §10, 1 to 5. Before resuming, the dry run must show baseline 85 and every issue of the bot's `sent` as given.
- [ ] **Step 3:** Remove `/fonctionnalites` from the bridge's copy in `~/.local/lib/ledge-issue-bot/`, after saving that copy beside it, and restart `ledge-telegram-bridge.service`.
- [ ] **Step 4: Prove it** with the spec's « Done when »: one bug, one feature, and one issue opened while `ledge-dev` is stopped. Expected: one row each, one `ledge-wake` row, the timer still off.
