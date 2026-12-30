#!/usr/bin/env node
// Ported from kl-ledge/hold, tools/release/main-tested.mjs (read at a2f15bc1), without its Rust cache logic.

// Whether a push on main can skip a workflow's jobs: its pull request already tested the very same tree
// (release-proof.mjs), and main's pnpm cache does not have to be made again.
//
// Only main writes the pnpm store cache that pull requests restore. A merge that changes pnpm-lock.yaml runs the jobs even
// when it is proved, or no later pull request would find its dependencies cached.
//
// Usage: GH_TOKEN=… GITHUB_REPOSITORY=owner/name node scripts/main-tested.mjs <workflow> <commit>
// from a checkout that has the commit and its first parent. Writes `skip=true` or `skip=false` to $GITHUB_OUTPUT.
// Any doubt is `false`: the jobs run.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { gh, proof } from './release-proof.mjs';

/** The file whose change makes main's cache stale. */
const STALE = 'pnpm-lock.yaml';

/** `{ skip, says }` for a commit of main. `changed()` lists the files the merge changes. */
export function decide({ api, repository, workflow, commit, changed }) {
  const p = proof(api, { repository, workflow, commit });
  if (p.run === undefined) return { skip: false, says: p.says };
  try {
    if (changed().includes(STALE)) return { skip: false, says: `${p.says}, but ${STALE} changes the pnpm cache` };
  } catch (e) {
    return { skip: false, says: `${p.says}, but what it changes is not known: ${String(e?.message ?? e).trim()}` };
  }
  return { skip: true, says: p.says };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [workflow, commit] = process.argv.slice(2);
  const repository = process.env.GITHUB_REPOSITORY;
  if (!workflow || !commit || !repository) {
    console.error('usage: GITHUB_REPOSITORY=owner/name node scripts/main-tested.mjs <workflow> <commit>');
    process.exit(2);
  }
  const d = decide({
    api: gh, repository, workflow, commit,
    changed: () => execFileSync('git', ['diff', '--name-only', `${commit}^1`, commit], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean)
  });
  console.log(`${d.skip ? 'skipped' : 'run'}: ${d.says}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `skip=${d.skip}\n`);
}
