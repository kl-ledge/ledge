# 0005 — Ledge follows the release contract shared with Berth and Hold

Status: accepted (2026-12-21), merged in kl-ledge/ledge#173. Amended the same day, on the owner's decision: the notes come from `CHANGELOG.md`, as in Berth.

## Context

Berth, Hold and Ledge each had their own release workflow. Ledge's stamped the version from the tag into the repository during the release, so the tagged commit did not hold the version it published, and the signing key sat in the same job that published.

## Decision

- **The version lives in the repository.** A `chore: release X.Y.Z` pull request runs `pnpm version:set X.Y.Z`; once merged, an annotated `vX.Y.Z` tag on that commit starts the release. The workflow refuses a tag that differs from `packages/ledge/package.json`.
- **A tag with a `-` is a pre-release**: the repository stays at `X.Y.Z`, only the packed npm packages get `X.Y.Z-rc.N`, published under `next`; the GitHub release is marked pre-release and never latest, writes no `latest-desktop.json`, and `production` does not move.
- **The signing key stays in a read-only job** (the Windows build); the jobs that publish (npm, GitHub release) never see it.
- **The notes come from `CHANGELOG.md`.** `pnpm version:set X.Y.Z` prepends a `## X.Y.Z - <date>` section built from the Conventional Commit subjects since the last final tag (Features, Fixes, Other; `scripts/changelog.mjs`, ported from Berth), and refuses a version that already has one; the `chore: release` pull request is where it is read and fixed. The workflow publishes that section as the GitHub release's notes and as `latest-desktop.json`'s, titles the release « Ledge vX.Y.Z », and refuses a tag whose version has no section before npm publishes. A pre-release reads its base version's section. The history before 0.81.0 stays on the GitHub releases.
- **Actions are pinned by commit**, checkouts use `persist-credentials: false` (except the `production` push, which needs its token), one run per ref at a time.
- **`workflow_dispatch` is a dry run**: everything is built and signed, nothing is published.
- After publishing, the workflow reads `latest-desktop.json` back and checks the installer URL it points to.

## Consequences

- A release needs a merged pull request before its tag.
- The URL check reports a broken manifest; it does not prevent it.
- The three projects can share one release checklist (CONTRIBUTING.md › Releasing).

## Amendment (2026-12-30): a release is proved by its pull request

Approved by the owner on 2026-12-30 (design `docs/superpowers/specs/2026-12-30-ci-release-light-design.md`), on Hold's model.

- **The release pull request builds and proves everything.** It comes from a branch `release/vX.Y.Z`. `release-build.yml` builds both Windows installers there, unsigned and without the key; CI, Windows panes and the whole E2E run beside it. Each workflow that passes keeps an artifact `tested-tree-<tree>`.
- **The tag builds no installer and runs no test suite.** `release.yml` asks `scripts/release-gate.mjs` for the four pull request runs that tested the tag's own tree, and refuses the tag without them; a run on `main` never stands in. It signs the release build's two installers for the version (`--app-version`: installed Desktops require a signed version), checks each signature with `scripts/verify-signature.mjs` before npm publishes, and publishes. The npm packages and the phone app are still built on the tag, so npm's provenance names the run that built them.
- **A release pull request is merged by `pnpm release-merge <n>`**, only when GitHub's trial merge starts from `main` as it is now and the gate passes on it, and always with a merge commit: the proof is read through the merge commit's second parent, which a squash or a rebase drops.
- **The signing key** is in the job `sign` alone, on Ubuntu, with a token that reads the repository and its runs and writes nothing.
- **`workflow_dispatch` of `release.yml` is a rehearsal**: it needs the same proofs, so it runs on `main` just after a release merge; it signs with the real key and publishes nothing. To build a branch, `release-build.yml` runs by hand.

Consequences: a release is published a few minutes after its tag instead of about twenty; a Windows build failure shows on the pull request, before any tag; a tag on a commit that is not a proved release merge publishes nothing. The installers wait 14 days in the pull request's run.
