# Roles in the daemon and CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (one Ledge session per plan, reviewed by the Ledge session Relecteur after each lot). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents launch other sessions with a reusable role, and propose better role texts the owner accepts or refuses.

**Architecture:** `packages/ledge/src/roles/` owns the files (read, assemble, write, history), used by the daemon, the hook and the CLI. `packages/protocol/src/roles.ts` holds the wire types. The `SessionStart` hook reads the texts on its machine, as it does for notes; the daemon chooses the tool, launches and applies accepted proposals.

**Tech Stack:** Node, TypeScript, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-roles-design.md` §5.1 to §5.4.

**Branch:** `feat/roles-daemon`.

## Global Constraints

- Spec approved 2026-12-31 by the owner; a point it settles is not reopened. Reference code: `kl/main` 495c008ba.
- Read `AGENTS.md` and the `AGENTS.md` of each folder touched. Node 24. No new dependency.
- Code, comments and commits in English (Conventional Commits, ending with the Co-Authored-By line of your harness). UI strings in `src/i18n/{fr,en}.ts`; French uses « vous » in Settings, correct accents and typographic apostrophes.
- Commit on your own branch only. No push, PR, merge, release, `git stash`, or write outside your worktree. Never touch the real `~/.ledge` or restart the owner's daemon: tests use a temporary `LEDGE_HOME`-style dir as the existing ones do.
- One heavy suite (full vitest, e2e, build) at a time on this PC: ask Brainstorrming for the token (`ledge send`), run with `--maxWorkers=3`, give it back. Targeted test files need no token.
- Role id `/^[a-z0-9][a-z0-9-]{0,39}$/`. Role + complement + project rules: 5,000 characters at most together. A hook answer: 10,000 at most. Roles told to a session: 20 at most. History: 20 versions per file. Open proposals: 3 per session.
- Never change a tool silently, never truncate a role, never write a file without the owner's yes. A text that looks like a secret (`redact`) is refused.
- Session-facing texts are in French, as in `identityContext`.
- Files are written by temp file + rename, in `~/.ledge` (`paths().dir`), mode 0600, folders 0700. Never follow a path from a message: build it from validated ids.

## Review Focus

- Two proposals on one role accepted in turn: the second is compared with the file as it is now, never overwrites the first.
- A role file with CRLF, a BOM, or a typo in its front matter: read when it can be, else listed with its error; running sessions keep their last text.
- A role named in a mission that contains quotes, `$`, newlines or a leading `-`: the mission reaches the agent unchanged.
- A project on two machines, or a session in no project: the launch answer says which texts were given.
- `ledge start` run from an agent whose shell is sandboxed (Codex, Antigravity): the hook runs it, as `ledge task`.

---

### Task 1: Wire types

**Files:** Create `packages/protocol/src/roles.ts`; modify `index.ts`, `session.ts`, `messages.ts`, `tasks.ts`. Test create `packages/protocol/test/roles.test.ts`.

**Interfaces — Produces:**
```ts
export const RoleIdSchema: z.ZodString;                                  // the regex above
export const AutonomySchema = z.enum(['demander', 'modifs', 'auto']);    export type Autonomy
export const ROLE_TEXT_MAX = 5000; export const ROLE_SOURCE_MAX = 8000; export const ROLES_TOLD = 20;
export const RoleTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('role'), role: RoleIdSchema }), z.object({ kind: z.literal('complement'), role: RoleIdSchema, project: z.string().min(1).max(200) }),
  z.object({ kind: z.literal('rules'), project: z.string().min(1).max(200) })]);
export interface RoleHead { label?: string; quand?: string; outils?: Tool[]; raison?: string; autonomie?: Autonomy; modeles?: Partial<Record<Tool, string>> }
export interface RoleFile { target: RoleTarget; source: string; fingerprint: string; head: RoleHead; body: string; modifiedAt: string; error?: string; old?: true; orphan?: true }
export interface RoleVersion { at: string; by: string; source: string }
export interface RoleProposal { target: RoleTarget; source: string; why: string; base: string | null /* null: a new file */ }
export function parseRole(source: string): { head: RoleHead; body: string; error?: string }   // pure, so Desktop reads and writes the same format
export function formatRole(head: RoleHead, body: string): string
// client → daemon, each with rid; answered by role.result { rid, reason?, code?: 'stale'|'invalid'|'unknown', files?, versions?, current?: RoleFile | null, result? }
'role.list' {} · 'role.save' { target, source, base: string|null } · 'role.delete' { target, base } · 'role.history' { target } · 'role.answer' { task, choice: { yes: boolean, source?: string }, base: string|null }
'role.launch' { role, tool?, model?, name?, cwd, prompt?, by? } → 'role.launched' { rid, reason?, id?, name?, tool?, why?: string, texts?: ('role'|'complement'|'rules')[] }
'tool.default' { tool } (Desktop to its local daemon) · 'role.changed' {} (broadcast: reload)
```
`Session` gains `role?: string; roleLabel?: string; autonomy?: Autonomy`; `session.launch` gains `role?`; `Task` and `task.cmd` gain `role?: RoleProposal`; the snapshot's daemon info gains `roles?: boolean`.

- [ ] **Step 1: Failing tests:** ids `relecteur`, `dev-rust` pass; `../x`, `Relecteur`, ``, 41 characters fail; a `rules` target with `role` is stripped or refused; an older message without the new fields still parses; `parseRole(formatRole(head, body))` gives `head` and `body` back, with a colon, a quote and an accent in `quand`. The parser takes plain values, `[a, b]` and `{ k: v }`, nothing more.
- [ ] **Step 2:** `pnpm --filter @ledge/protocol test` → FAIL. **Step 3:** Implement. **Step 4:** → PASS, and `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(protocol): roles, their proposals and launches`. Send Desktop's session the commit: plan 3 depends on it.

### Task 2: Reading and assembling

**Files:** Create `packages/ledge/src/roles/files.ts`, `roles/assemble.ts`. Test create `packages/ledge/test/roles-files.test.ts`.

**Interfaces — Produces:** `rolesHome(): string`; `pathOf(t: RoleTarget, home?): string`; `fingerprint(source: string): string` (sha256 hex); `readRoleFiles(home?): RoleFile[]`; `resolveRole(role: string, project: string | null, home?): { head: RoleHead; parts: { kind: 'role'|'complement'|'rules'; text: string }[] } | { error: string }`; `offeredRoles(project: string | null, home?): { id: string; quand: string; tools?: Tool[]; raison?: string }[]`; `roleText(parts): string`.

- [ ] **Step 1: Failing tests** on a temp home: the spec's « Messager Teams » front matter parses to its head; `outils` without `raison`, an unknown tool, an unknown `autonomie` each give an `error` naming the field; CRLF and BOM read the same; no `quand` → `old: true`, not offered; a complement's `outils` replaces the role's; a complement with `label` and `quand` and no role of that name is a project role offered only there; without them, `orphan: true`; parts are ordered role, complement, rules; 5,001 characters together → error with the total; no project → role only.
- [ ] **Step 2:** `pnpm --filter @paradow/ledge exec vitest run test/roles-files.test.ts` → FAIL.
- [ ] **Step 3:** Implement. `roleText` opens each part with its name and says the project's rules win over the role, and the mission over both.
- [ ] **Step 4:** → PASS. **Step 5:** Commit `feat(ledge): read roles, complements and project rules`.

### Task 3: Tool choice and autonomy

**Files:** Create `roles/launch.ts`. Test create `test/roles-launch.test.ts`.

**Interfaces — Produces:** `chooseTool(o: { asked?: Tool; head: RoleHead; installed: readonly Tool[]; preferred?: Tool; launcher?: Tool }): { tool: Tool; why: 'asked'|'role'|'default'|'launcher'|'fallback' } | { reason: string }`; `autonomyArgs(tool: Tool, a: Autonomy | undefined): { args: string[]; approval?: OmpApproval } | { reason: string }`.

- [ ] **Step 1: Failing tests:** asked and not allowed → « Messager Teams ne tourne que sur Codex (besoin du connecteur Teams). »; asked, not installed → refusal naming it; role list → first installed; none → refusal naming them; free → preferred, launcher, then claude. Autonomy table, exact:

| | demander | modifs | auto |
|---|---|---|---|
| claude | `--permission-mode manual` | `--permission-mode acceptEdits` | `--permission-mode auto` |
| codex | `-a on-request -s read-only` | `-a on-request -s workspace-write` | `-a never -s workspace-write` |
| agy | refused | `--mode accept-edits` | `--mode auto` |
| cursor | refused | refused | `--force` |
| omp | approval `always-ask` | `write` | `yolo` |

undefined → no argument. A refusal lists the levels the tool takes.
- [ ] **Step 2–4:** FAIL, implement, PASS. Check each option against the installed tool's `--help`; if one differs, follow the tool and say so in the task's result.
- [ ] **Step 5:** Commit `feat(ledge): choose a role's tool and autonomy`.

### Task 4: Launch, resume and relief with a role

**Files:** Modify `daemon/server.ts` (`launch`, `launchTmux`, `launchOmp`, `respawn`, `respawnOmp`, message cases), `daemon/handover.ts`, `daemon/omp/host.ts` (`ompArgs`: `appendSystemPrompt?: string`). Create `roles/texts.ts`: `keepText(session: string, text: string)`, `keptText(session: string): string | undefined` in `~/.ledge/role-texts/<id>.md`, removed with the session. Test create `test/roles-daemon.test.ts`.

- [ ] **Step 1: Failing tests** with the fake tmux the launch tests use: `role.launch` answers name, tool, why and texts, and the pane's argv holds the autonomy options and the prompt untouched (`"-a $x\n'y'"`); `session.launch` with a role applies the same checks to its tool; the record keeps `role`, `roleLabel`, `autonomy`; a resume, a model change and a relief pass the recorded autonomy even after the role's file changed; an unreadable or unknown role refuses and creates no session; Cursor gets role then mission in its first prompt; OMP gets `--append-system-prompt`; model is asked, else `modeles[tool]`, else none; `tool.default` survives a restart; two launches in flight get two names.
- [ ] **Step 2–4:** FAIL, implement, PASS, with `launch`, `handover`, `openrig-launch`, `mobile-launch` test files. An OpenRig seat never gets a role.
- [ ] **Step 5:** Commit `feat(ledge): launch, resume and relieve sessions with a role`.

### Task 5: What the agent is told

**Files:** Modify `cli/hook.ts`. Create `roles/context.ts`: `sessionRoles(o: { session?: string; role?: string; cwd: string }): { text?: string; warning?: string; list: string }` and `fitContext(parts: { text: string; short?: string }[], max = 10_000): string`. Test `test/hook.test.ts`, create `test/roles-context.test.ts`.

- [ ] **Step 1: Failing tests:** identity, then role, complement, rules, then the rest; the texts are read again at each `SessionStart`; the file gone or broken → the kept text plus one line saying so; no kept text → a line telling the agent to stop and say it; a session without a role gets no project rules but gets the list (id, `quand`, imposed tools, `ledge start <rôle> -- "<mission>"`), 20 at most then `ledge role list`; over 10,000 characters the role list then the notes index shrink to their command, the role is whole; no role on the machine → no list; how and when to propose a correction is told only to a session with a role.
- [ ] **Step 2–4:** FAIL, implement, PASS, with the hook's existing tests.
- [ ] **Step 5:** Commit `feat(ledge): give a session its role when it starts`.

### Task 6: `ledge role` and `ledge start`

**Files:** Create `cli/role.ts`. Modify `cli/main.ts` (usage, dispatch), `cli/send.ts` (`parseLedgeCommand`: `start` and `role propose` for sandboxed agents), `cli/who.ts` (role before the subject; `--json` too), `docs/guides/ledge-guide.md` and the brain guide. Test create `test/role-cli.test.ts`; `test/who.test.ts`.

- [ ] **Step 1: Failing tests:** `role list` and `--json` for the current folder's project; `role show relecteur` prints the assembled text; `start relecteur --tool codex --name Rex --cwd ~/x -- "Relis la branche feat/lot-2"` prints « Rex · Relecteur · codex (demandé) · ~/x · rôle et règles de Berth » and returns at once, exit 0; a refusal prints its reason, exit 1; a missing `--` or mission explains the usage; `ledge who` shows « Relecteur ».
- [ ] **Step 2–4:** FAIL, implement, PASS. **Step 5:** Commit `feat(ledge): launch a role from the command line`.
- [ ] **Step 6: Live check** on a scratch home and a scratch tmux socket, never the owner's: one launch per installed tool that needs no sign-in, asking the agent to quote its role's first line. Report each tool as seen, or not checked and why. Then ask for the lot 1 review.

### Task 7: Writing, history, deleting

**Files:** Create `roles/write.ts`. Modify `daemon/server.ts`. Test create `test/roles-write.test.ts`.

**Interfaces — Produces:** `saveRole(o: { target; source; base: string | null; by: string; at: string }, home?): { file: RoleFile } | { reason: string; code: 'stale'|'invalid'; current: RoleFile | null }`; `deleteRole(...)` same shape; `roleHistory(target, home?): RoleVersion[]` newest first.

- [ ] **Step 1: Failing tests:** save writes and copies the former version to `.historique/<rôle>/<date>.md` (rules and complements in their project's own `.historique`), its author in a sidecar or header the reader strips; a wrong `base` writes nothing and returns `current`; `base: null` on an existing file is `stale`; invalid, too long together with **any** project's texts, or secret-looking → `invalid` and no write; the 21st version drops the oldest; restoring is a save; deleting a role archives it with its complements and closes its open proposals, their authors told; every change broadcasts `role.changed`.
- [ ] **Step 2–4:** FAIL, implement, PASS. **Step 5:** Commit `feat(ledge): save roles with their history`.

### Task 8: Proposals

**Files:** Create `roles/propose.ts`. Modify `daemon/tasks.ts`, `daemon/server.ts`, `cli/role.ts`. Test create `test/roles-propose.test.ts`.

- [ ] **Step 1: Failing tests:** `ledge role propose relecteur --file f --why "…"` makes a decision for `ledge` with `role` set and title « Changer le rôle Relecteur ? »; `--project`, `--new`, `--instructions` pick the target; unchanged text, a fourth open proposal, a secret, an invalid text are refused with their reason; `role.answer` yes with the fingerprint shown writes and tells the author; with an older one → `stale` and `current`, the task still open; yes with `source` writes the owner's text; no writes nothing and tells the author; `ledge decide <id> "oui"` works only while `base` is current; a wider autonomy is named in the decision's text; a session cannot answer its own proposal (only a local front or `ledge decide` outside a session, as for notes).
- [ ] **Step 2–4:** FAIL, implement, PASS, with `tasks`, `task-cli`, `brain-*` test files. **Step 5:** Commit `feat(ledge): let sessions propose role changes`.

### Task 9: Lot check

- [ ] `pnpm typecheck`; with the token, the full `@paradow/ledge` and `@ledge/protocol` suites. Finish the Ledge task with the head commit, the exact results and what was not checked live.
