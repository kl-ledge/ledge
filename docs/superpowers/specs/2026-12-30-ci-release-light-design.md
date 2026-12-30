# Lighter CI and releases

Status: approved by the owner on 2026-12-30 (all five points). Model: `kl-ledge/hold`, `tools/release/` and its workflows.

## Why

- From tag to published release: 18 to 24 min, of which the Windows build is about 15. Hold takes about 90 s.
- A release runs much of the same tests three times: on its pull request, on `main`, then on the tag.
- The Windows installer is first built after the tag, when it is too late to fix without a new version.
- Nothing links a release to its checks: v0.91.0 was tagged 25 s after its pull request's CI started, and that CI failed.
- An ordinary pull request waits 11 to 15 min for Desktop's and the phone's Playwright, which failed in none of the last 100 runs.

## What changes

1. **The release pull request builds and proves everything.** A new workflow, `release-build.yml`, builds both Windows
   installers, unsigned, on a pull request from a `release/v*` branch. CI, Windows panes and the whole E2E run beside it.
2. **The tag builds no installer.** `release.yml` finds the pull request runs that tested the tag's very git tree, takes
   the installers from there, signs them, checks the signature, and publishes. Target: 3 to 5 min.
3. **`pnpm release-merge <n>`** merges a release pull request only if the tag could then be published.
4. **`main` does not retest** a tree its pull request already tested.
5. **Ordinary pull requests run the island's E2E only.** Desktop's and the phone's run every night on `main`, on release
   pull requests, and by hand (`workflow_dispatch`, on any branch).

## Rules

- **Proof.** A run proves a commit when all of this holds: the commit is a merge of two parents; the run is a successful
  `pull_request` run of the second parent's sha, from this repository; it kept an artifact `tested-tree-<tree>` whose
  tree is the commit's own. Any doubt, an API error included, is no proof.
- **A release needs four proofs:** `release-build.yml`, `ci.yml`, `windows.yml`, `e2e.yml`. Without all four, nothing is
  published. Unlike Hold, a run on `main` does not replace a missing proof: one rule, no waiting.
- **The npm packages and the phone app are still built on the tag**: about 2 min, and npm's provenance then names the run
  that really built them.
- **The signing key** stays in a job with a read-only token. The jobs of `release-build.yml` never see it.
- **A skipped run on `main` must not starve the pnpm cache:** when the merge changes `pnpm-lock.yaml`, `main` runs even if proved.
- **`release.yml` by hand** is a rehearsal: it signs with the real key and publishes nothing. It needs the same proofs, so it
  runs on `main` just after a `release/v*` merge. To try a branch on a PC, run `release-build.yml` by hand on it.

## Unchanged

Asset names, both update feeds, release notes, pre-releases, npm Trusted Publishing, `production` and Railway, the version
living in the repository (ADR 0005), the updater key (ADR 0004).

## Not in this work

Hold's smoke test (installing the app and driving it), code signing, required checks in GitHub's settings, dependency upgrades.

## Approaches

- **Promote what the release pull request built (chosen).** The Windows build runs beside the E2E, which already takes about as
  long, and breaks before the tag. Cost: a proof script and a rule for merging.
- **Only drop the tag's duplicate tests.** Saves about 4 min and leaves the Windows build after the tag.
- **Build the installers on every merge to `main`.** 15 min of Windows per merge, nearly always for nothing.

## Accepted trade-off

A Desktop or phone regression that only Playwright sees shows at night or on the release pull request, no longer on the
pull request that causes it.
