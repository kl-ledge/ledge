# Lighter CI and releases Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish a release 3 to 5 min after its tag, and stop testing the same tree several times.

**Architecture:** Pull request runs leave an artifact naming the git tree they tested. `main` skips a tree already tested. A tag publishes only a tree whose release pull request passed four workflows, and signs the installers built there.

**Tech Stack:** GitHub Actions, Node 24 ESM scripts, vitest (`vitest.scripts.config.ts`), Tauri CLI 2.13.1.

**Spec:** `docs/superpowers/specs/2026-12-30-ci-release-light-design.md`

## Global Constraints

- Two pull requests: tasks 1 to 3 on `chore/ci-light`; tasks 4 to 7 on `release/v0.92.0-light`. The second branch must start with `release/v`: that is what makes its own pull request run the release build.
- If a version newer than 0.92.0 is out by then, name the second branch after it. It changes no version.
- Start the second branch from `main` after the first is merged.
- Actions in `release.yml` and `release-build.yml` are pinned by commit with the version in a comment; checkouts use `persist-credentials: false`. Reuse the pins already in `release.yml`.
- Asset names, `latest-desktop.json`, `latest-desktop-no-wsl.json`, `NO_WSL_NAME: no-wsl` do not change.
- `TAURI_SIGNING_*` appear in one job only, whose token can only read.
- Scripts ported from Hold (`git@github.com:kl-ledge/hold.git`, `tools/release/`, read at `a2f15bc1`) say so in their header and keep the notice of the file they come from. Their tests are ported to vitest under `test/`.
- Comments are full sentences in English saying why. No version bump, no new dependency.
- Merge, tag and any run that signs need the owner's go.

## Review Focus

- `main` moved between the checks and the merge: the tree differs, so `release-merge` refuses, and so does the tag. (Task 4)
- An ordinary pull request's `release-build` run is a success with every job skipped: it must prove nothing. (Tasks 1 and 5)
- A failed job run again: the run becomes a success and its artifact must exist. (Task 2: `overwrite: true`)
- The skipped island job must not stop `tested-tree` from being kept, and a failed one must. (Task 2)
- An installer signed for another version or by another key: refused before npm publishes. (Task 6)

---

## Pull request 1: CI

### Task 1: The proof and the skip on main

**Files:**
- Create: `scripts/release-proof.mjs`, `scripts/main-tested.mjs`
- Test: `test/release-proof.test.ts`, `test/main-tested.test.ts`

**Interfaces:**
- Produces: `proof(api, { repository, workflow, commit }): { run?: number, url?: string, says: string }` and `gh(path): unknown` in `release-proof.mjs`; `decide({ api, repository, workflow, commit, changed }): { skip: boolean, says: string }` in `main-tested.mjs`. CLI: `node scripts/main-tested.mjs <workflow> <commit>` appends `skip=true|false` to `$GITHUB_OUTPUT`.

- [ ] **Step 1:** Port Hold's `pr-proof.test.mjs` to `test/release-proof.test.ts`, every case kept, repository `kl-ledge/ledge`. Add « a successful run whose jobs were all skipped (`artifacts: []`) proves nothing ».
- [ ] **Step 2:** Write `test/main-tested.test.ts`:
  - proved, `changed: () => ['packages/ledge/src/a.ts']` → `skip` is `true`
  - no proof → `false`
  - proved, `changed: () => ['pnpm-lock.yaml']` → `false`, `says` matches `/pnpm-lock\.yaml/`
  - `changed` throws `bad revision` → `false`, `says` matches `/bad revision/`
- [ ] **Step 3:** Run `pnpm exec vitest run --config vitest.scripts.config.ts test/release-proof.test.ts test/main-tested.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 4:** Port `pr-proof.mjs` as `release-proof.mjs`, module only: drop its CLI, nothing here calls it. Port `main-tested.mjs` without its Rust cache logic (`outsidePackages`, `staleCache`, `read`): the one stale file is `pnpm-lock.yaml`.
- [ ] **Step 5:** Run the same command. Expected: PASS. Commit `chore(ci): prove which tree a pull request tested`.

### Task 2: ci.yml, windows.yml and e2e.yml keep and use the proof

**Files:**
- Create: `.github/actions/keep-tested-tree/action.yml`
- Modify: `.github/workflows/ci.yml`, `.github/workflows/windows.yml`, `.github/workflows/e2e.yml`
- Test: `test/ci-proof.test.ts`

**Interfaces:**
- Consumes: `node scripts/main-tested.mjs <workflow> <commit>` (Task 1).
- Produces: the artifact `tested-tree-<tree>`, kept 14 days, on every successful pull request run of the three workflows; the composite action `./.github/actions/keep-tested-tree`, no input, used after a checkout.

- [ ] **Step 1:** Write `test/ci-proof.test.ts`, reading the workflows as text like `test/release-publish.test.ts` does. For each of `ci.yml`, `windows.yml`, `e2e.yml`:
  - a job `tested` runs `node scripts/main-tested.mjs <that file's name> "$GITHUB_SHA"`, with `if: github.event_name == 'push'`, `fetch-depth: 2` and `actions: read`
  - a job `tested-tree` uses `./.github/actions/keep-tested-tree`, and its `needs` names every job of the file except `tested`, itself and e2e's `report`: compare with the job names read from the file, so that a job added later cannot be forgotten
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Write the composite action: `tree="$(git rev-parse 'HEAD^{tree}')"`, a file `tested-tree.txt` holding it, `actions/upload-artifact` with name `tested-tree-$tree`, `if-no-files-found: error`, `retention-days: 14`, `overwrite: true`.
- [ ] **Step 4:** Edit the three workflows.
  - Every test job (and e2e's `changes`) gets `needs: tested` and `if: ${{ !cancelled() && needs.tested.outputs.skip != 'true' }}`. If `tested` fails, they run.
  - e2e's `island`, `desktop` and `phone` keep `needs: changes` and their own condition: with `changes` skipped they are skipped too.
  - `tested-tree`: `if: ${{ !cancelled() && github.event_name == 'pull_request' && !contains(needs.*.result, 'failure') && !contains(needs.*.result, 'cancelled') }}`.
- [ ] **Step 5:** Run the test. Expected: PASS. Commit `chore(ci): main does not retest what its pull request tested`.

### Task 3: Desktop's and the phone's E2E leave ordinary pull requests

**Files:**
- Modify: `.github/workflows/e2e.yml`, `scripts/e2e-changes.mjs`, `test/e2e-ci.test.ts`, `AGENTS.md` (Commands, Commits), header comments of `ci.yml` and `e2e.yml`

**Interfaces:**
- Produces: `e2e-changes.mjs` prints `island=true|false` only; `affected(files, byName): boolean`. `APPS` goes away. `folders` and `workspace` keep their signatures.

- [ ] **Step 1:** Update `test/e2e-ci.test.ts`. The island is touched by `apps/overlay/`, `packages/ui/`, `packages/fleet/`, `packages/protocol/`, `pnpm-lock.yaml` and `e2e.yml`; not by `apps/desktop/src/App.tsx`, `apps/mobile/src/copy.ts` nor `packages/seal/src/box.ts`. Assert too that the `changes` job names `release/v*` with all three suites.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Reduce the script to the island. In `changes`:

  | Event | island | desktop, phone |
  |---|---|---|
  | `pull_request` from `release/v*` (`github.head_ref`, passed through `env`) | true | true |
  | other `pull_request`, `push` | from the changed files | false |
  | `schedule`, `workflow_dispatch` | true | true |

- [ ] **Step 4:** Update `AGENTS.md` and the headers: what runs where, and `gh workflow run e2e.yml --ref <branch>` for a change to a Desktop or phone screen.
- [ ] **Step 5:** Run `pnpm exec vitest run --config vitest.scripts.config.ts`, `pnpm lint` and `pnpm typecheck` side by side. Expected: PASS. Commit `chore(ci): Desktop's and the phone's e2e run at night and on releases`.
- [ ] **Step 6:** On the pull request, check that the three workflows each kept a `tested-tree-*` artifact and that E2E ran only the island. After the owner merges it, note what `main` does: it must skip if `main` had not moved, and run otherwise. Report the run times.

---

## Pull request 2: releases

### Task 4: The gate and release-merge

**Files:**
- Create: `scripts/release-merge.mjs`, `scripts/release-gate.mjs`
- Modify: `package.json` (script `"release-merge": "node scripts/release-merge.mjs"`)
- Test: `test/release-merge.test.ts`, `test/release-gate.test.ts`

**Interfaces:**
- Consumes: `proof`, `gh` (Task 1).
- Produces: in `release-gate.mjs`, `RELEASE_WORKFLOWS = ['release-build.yml', 'ci.yml', 'windows.yml', 'e2e.yml']` and `gate(api, { repository, commit }): { missing: string[], build?: number }`, where `build` is the run id of `release-build.yml`. CLI `node scripts/release-gate.mjs <commit>`: exits 1 listing what is missing, else appends `run=<build>` to `$GITHUB_OUTPUT`. In `release-merge.mjs`, `obstacles(api, { repository, number }): { why: string[], head: string }`.

- [ ] **Step 1:** Port Hold's `merge-release.test.mjs`: branch `release/v1.2.3`, the four workflows, « main moved » expecting five lines (four and the advice). Write the gate's tests: four proofs → `missing` is `[]` and `build` is the release build's id; each workflow absent in turn → `missing` has one line starting with its name.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Write both scripts. `obstacles` calls `gate` on the trial merge commit. The merge is Hold's: `gh pr merge <n> --merge --match-head-commit <head>`.
- [ ] **Step 4:** Run them. Expected: PASS. Commit `feat(release): merge a release only if its tag can be published`.

### Task 5: release-build.yml

**Files:**
- Create: `.github/workflows/release-build.yml`, `apps/desktop/src-tauri/tauri.unsigned.conf.json`
- Modify: `test/windows-runtime.test.ts` (the « builds one Desktop » and « keeps both installers » cases read `release-build.yml`)

**Interfaces:**
- Consumes: `./.github/actions/keep-tested-tree` (Task 2).
- Produces: artifacts `desktop-unsigned` (`Ledge.Desktop_X.Y.Z_x64-setup.exe`) and `desktop-unsigned-no-wsl` (`Ledge.Desktop_X.Y.Z_x64-no-wsl-setup.exe`), kept 14 days, and `tested-tree-<tree>`.

- [ ] **Step 1:** Update the tests: the order of assemble, build, save, bundle, save as today; the unsigned configuration equals `{ bundle: { createUpdaterArtifacts: false } }`; the file does not contain `TAURI_SIGNING`; the build job carries the `release/v` condition. Run. Expected: FAIL.
- [ ] **Step 2:** Move the steps of `windows-build` from `release.yml` as they are, `cargo test --workspace` and the two engine checks included. Differences:
  - triggers `pull_request` on `main` and `workflow_dispatch`; job condition `github.event_name != 'pull_request' || startsWith(github.head_ref, 'release/v')`
  - concurrency by ref, cancelling the older run
  - no secret; `VERSION` read from `packages/ledge/package.json`
  - `pnpm tauri build --config src-tauri/tauri.unsigned.conf.json`, then `pnpm tauri bundle --bundles nsis --config src-tauri/tauri.runtime.conf.json --config src-tauri/tauri.unsigned.conf.json`
  - `Save-Installer` no longer looks for a `.sig`
  - `BUILD_COMMIT: ${{ github.event.pull_request.head.sha || github.sha }}`: a pull request's `github.sha` is a trial merge that disappears
  - the step « Show the updater manifests of a dry run » stays in `release.yml` (Task 6)
  - `Swatinem/rust-cache` gets `save-if: ${{ github.ref == 'refs/heads/main' }}`
- [ ] **Step 3:** Add the job `tested-tree`, `needs` the build, on pull requests, only when the build succeeded: a skipped build must leave no artifact.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit `feat(release): the release pull request builds the installers`.

### Task 6: release.yml promotes instead of building

**Files:**
- Create: `scripts/verify-signature.mjs`, `test/verify-signature.test.ts`
- Modify: `.github/workflows/release.yml`, `test/release-publish.test.ts`, `test/windows-runtime.test.ts`

**Interfaces:**
- Consumes: `release-gate.mjs`' `run` output (Task 4), the two `desktop-unsigned*` artifacts (Task 5).
- Produces: artifacts `ledge-desktop-installer` and `ledge-desktop-installer-no-wsl`, each an `.exe` and its `.sig`, as `github-release` reads them today. `checkSignature({ file, signature, pubkey, version }): void` throws when refused; CLI `node scripts/verify-signature.mjs <exe>...` takes the key and version from `tauri.conf.json`.

- [ ] **Step 1:** Port Hold's `verify-signature.test.mjs`. Cases: right key and version pass; another key, another file and another version each throw.
- [ ] **Step 2:** Extend `test/release-publish.test.ts`: `TAURI_SIGNING_PRIVATE_KEY` is only in job `sign`; `sign` has no `write` permission; `npm` and `github-release` need `sign`; `release.yml` contains neither `tauri build` nor `pnpm --filter @paradow/ledge test`. Run both. Expected: FAIL.
- [ ] **Step 3:** Rework the jobs. `github-release` and `production` keep their steps.

  | Job | Needs | Does |
  |---|---|---|
  | `version` | | as today, then `node scripts/release-gate.mjs "$GITHUB_SHA"` (add `actions: read`); outputs `run` too |
  | `pack` (was `checks`) | `version` | `checks` without its tests: builds the daemon, the phone app and the relay, checks and packs them |
  | `sign` | `version` | Ubuntu, `contents: read` and `actions: read`: downloads both artifacts from `run`, signs, verifies, uploads |
  | `npm` | `version`, `pack`, `sign` | as today |
  | `github-release` | `version`, `pack`, `sign` | as today |

  - Sign each installer from `apps/desktop` with `pnpm exec tauri signer sign --app-version "$VERSION" <exe>`. The version is mandatory: installed Desktops have `requireSignedVersion`. Checked on 2026-12-30 with CLI 2.13.1 and a throwaway key: the trusted comment carries `version:0.92.0`.
  - Verify in the step after, before the upload.
  - « Show the updater manifests of a dry run » moves to the end of `sign`, in bash.
- [ ] **Step 4:** Rewrite the file's header for the new path. Run `pnpm exec vitest run --config vitest.scripts.config.ts`. Expected: PASS. Commit `feat(release): the tag signs and publishes what the pull request built`.

### Task 7: Documentation and rehearsal

**Files:**
- Modify: `CONTRIBUTING.md` (Pull request, Releasing, Versions and releases), `AGENTS.md` (Commands, Commits), `docs/adr/0005-shared-release-contract.md` (dated amendment)

- [ ] **Step 1:** Rewrite the release steps: `pnpm version:set` on `release/vX.Y.Z`; pull request; wait for its checks; `pnpm release-merge <n>`, never GitHub's button; tag the merge commit. Say what to do when `main` moved (merge it into the branch, wait again) and when an E2E failed for a passing reason (run the failed job again). Dependabot's Cargo updates and trying a branch on a PC now use `gh workflow run release-build.yml --ref <branch>`.
- [ ] **Step 2:** Commit `docs: a release is proved by its pull request`. Open the pull request from `release/v0.92.0-light`: its own checks run the new release build.
- [ ] **Step 3:** Check on that pull request: four successful workflows, each with `tested-tree-*`, and both installers. Report the time of the longest one.
- [ ] **Step 4:** With the owner's go, merge with `pnpm release-merge <n>`, then rehearse with `gh workflow run release.yml --ref main`. Expected: signed, verified, manifests shown, « already published (dry run: skipped) » for npm, nothing published. Report its duration.
- [ ] **Step 5:** Ask the owner to install the rehearsal's installer on a PC. The first real tag follows the normal release, with the owner's go.
