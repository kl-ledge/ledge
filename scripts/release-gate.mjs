#!/usr/bin/env node
// Whether a commit of main may be released: its release pull request proved its very tree in all four workflows
// (release-proof.mjs). release.yml asks it before anything is signed or published, and release-merge.mjs asks it of the
// trial merge before merging. Unlike Hold, a run on main never stands in for a missing proof: one rule, no waiting.
//
// The proof goes through the commit's second parent, so a release pull request is merged with a merge commit, never
// squashed nor rebased: those leave one parent, and nothing would be published.
//
// Usage: GH_TOKEN=… GITHUB_REPOSITORY=owner/name node scripts/release-gate.mjs <commit>
// Exits 1 listing what is missing; otherwise writes `run=<release-build run id>` to $GITHUB_OUTPUT, the run whose
// unsigned installers the tag signs.

import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gh, proof } from './release-proof.mjs';

/** The workflows a release pull request must pass on the tree it merges. */
export const RELEASE_WORKFLOWS = ['release-build.yml', 'ci.yml', 'windows.yml', 'e2e.yml'];

/** `{ missing, build }`: a line per workflow with no proof, and the release build's run when it has one. */
export function gate(api, { repository, commit }) {
  const missing = [];
  let build;
  for (const workflow of RELEASE_WORKFLOWS) {
    const p = proof(api, { repository, workflow, commit });
    if (p.run === undefined) missing.push(`${workflow}: ${p.says}`);
    else if (workflow === 'release-build.yml') build = p.run;
  }
  return { missing, build };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [commit] = process.argv.slice(2);
  const repository = process.env.GITHUB_REPOSITORY;
  if (!commit || !repository) {
    console.error('usage: GITHUB_REPOSITORY=owner/name node scripts/release-gate.mjs <commit>');
    process.exit(2);
  }
  const { missing, build } = gate(gh, { repository, commit });
  if (missing.length > 0 || build === undefined) {
    console.error(`${commit} is not released: its release pull request did not prove it in every workflow.\n${missing.map(m => `- ${m}`).join('\n')}`);
    console.error('A release pull request is merged with `pnpm release-merge <n>`, which checks this first, and with a merge commit.');
    process.exit(1);
  }
  console.log(`${commit}: proved by the four workflows; installers from release-build run ${build}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `run=${build}\n`);
}
