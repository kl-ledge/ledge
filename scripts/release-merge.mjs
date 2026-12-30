#!/usr/bin/env node
// Ported from kl-ledge/hold, tools/release/merge-release.mjs (read at a2f15bc1), with this repository's release branch
// (release/v*) and the four workflows of release-gate.mjs.

// `pnpm release-merge <pull request>`: merges a release pull request, only if a tag on the merge can be published.
// GitHub's own trial merge of the pull request says what the merge would hold: it must start from main as it is now, and
// release-build, CI, Windows panes and E2E must each have passed on that very tree, as release.yml will ask. Otherwise
// nothing is merged. Never GitHub's merge button: a squash or a rebase leaves the commit without the second parent the
// proof goes through, and a merge after main moved holds a tree nothing tested.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { gate } from './release-gate.mjs';
import { gh } from './release-proof.mjs';

/** Why the pull request must not be merged now (empty: it may), and its head. */
export function obstacles(api, { repository, number }) {
  const pr = api(`repos/${repository}/pulls/${number}`);
  const why = [];
  if (pr.state !== 'open') why.push(`#${number} is not open`);
  if (pr.base.ref !== 'main') why.push(`#${number} goes into ${pr.base.ref}, not main`);
  if (!pr.head.ref.startsWith('release/v')) why.push(`${pr.head.ref} is not a release branch (release/v*)`);
  if (why.length > 0) return { why, head: pr.head.sha };
  if (pr.mergeable !== true || !pr.merge_commit_sha) {
    return { why: ['GitHub has no trial merge yet, or there is a conflict: try again in a moment'], head: pr.head.sha };
  }
  const trial = api(`repos/${repository}/commits/${pr.merge_commit_sha}`);
  const main = api(`repos/${repository}/commits/main`).sha;
  if (trial.parents[0]?.sha !== main || trial.parents[1]?.sha !== pr.head.sha) {
    return { why: ["GitHub's trial merge is not of main and the branch as they are now: try again in a moment"], head: pr.head.sha };
  }
  why.push(...gate(api, { repository, commit: pr.merge_commit_sha }).missing);
  if (why.length > 0) why.push('if main moved since, merge it into the release branch and wait for every check again');
  return { why, head: pr.head.sha };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const number = process.argv[2];
  if (!/^\d+$/.test(number ?? '')) {
    console.error('usage: pnpm release-merge <pull request number>');
    process.exit(2);
  }
  const repository = process.env.GITHUB_REPOSITORY ?? 'kl-ledge/ledge';
  const { why, head } = obstacles(gh, { repository, number });
  if (why.length > 0) {
    console.error(`#${number} is not merged:\n${why.map(w => `- ${w}`).join('\n')}`);
    process.exit(1);
  }
  // A merge commit, and only of the head that was checked: a push to the branch since makes GitHub refuse.
  execFileSync('gh', ['pr', 'merge', number, '--repo', repository, '--merge', '--match-head-commit', head], { stdio: 'inherit' });
  // main may have moved in the seconds between the check and the merge: the merge commit is asked again, as the tag will be.
  const merged = gh(`repos/${repository}/pulls/${number}`).merge_commit_sha;
  const { missing } = gate(gh, { repository, commit: merged });
  if (missing.length > 0) {
    console.error(`#${number} is merged as ${merged}, but its tree is not the one tested: do not tag it.\n${missing.map(m => `- ${m}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`#${number} is merged as ${merged}: tag that commit now, before anything else enters main.`);
}
