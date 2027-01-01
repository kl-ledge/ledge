// Ported from kl-ledge/hold, tools/release/pr-proof.mjs (read at a2f15bc1), as a module only: nothing here runs it alone.
// Copyright (c) 2026 kl-ledge. MIT License: see https://github.com/kl-ledge/berth/blob/main/LICENSE.

// Whether a pull request run of a workflow already proved a commit of main (main-tested.mjs skips main's own run of it).
//
// A pull request run tests the merge of the pull request's head into main as main was then. Its workflow uploads an
// artifact `tested-tree-<tree>` naming the tree it tested (.github/actions/keep-tested-tree). The commit is proved when it
// merges a head (its second parent) whose run succeeded, from this repository, with the commit's own tree: then the files
// tested are the files released, whatever main was when the run started. Anything else, a GitHub that does not answer
// included, proves nothing.

import { execFileSync } from 'node:child_process';

const OBJECT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/**
 * The pull request run of `workflow` that proves `commit`: `{ run, url, says }`, or `{ says }` alone when none does.
 * `api(path)` answers a GitHub REST path with its JSON, or throws.
 */
export function proof(api, { repository, workflow, commit }) {
  try {
    const c = api(`repos/${repository}/commits/${commit}`);
    const tree = c?.commit?.tree?.sha;
    if (!OBJECT_ID.test(tree ?? '')) return { says: `no proof: no tree for ${commit}` };
    if (c.parents?.length !== 2) return { says: `no proof: ${commit} is not a merge of two parents` };
    const head = c.parents[1].sha;
    const runs = api(`repos/${repository}/actions/workflows/${workflow}/runs?head_sha=${head}&event=pull_request&status=success&per_page=20`)?.workflow_runs ?? [];
    for (const run of runs) {
      const passed = run.status === 'completed' && run.conclusion === 'success';
      if (!passed || run.head_sha !== head || run.head_repository?.full_name !== repository) continue;
      // A run whose jobs were all skipped succeeds too, but keeps no artifact: it proves nothing.
      const names = (api(`repos/${repository}/actions/runs/${run.id}/artifacts?per_page=100`)?.artifacts ?? []).map(a => a.name);
      if (names.includes(`tested-tree-${tree}`)) return { run: run.id, url: run.html_url, says: `pull request run ${run.html_url} tested the same tree ${tree}` };
    }
    return { says: `no pull request run tested tree ${tree} of ${commit}` };
  } catch (e) {
    return { says: `no proof: ${String(e?.message ?? e).trim()}` };
  }
}

/** A GitHub REST path's JSON, asked with the `gh` command. Node's own limit is 1 MiB, which a large merge's commit goes over. */
export function gh(path) {
  return JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }));
}
