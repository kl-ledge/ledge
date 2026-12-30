// Ported from kl-ledge/hold, tools/release/pr-proof.test.mjs (read at a2f15bc1), to vitest.
// Copyright (c) 2026 kl-ledge. MIT License: see https://github.com/kl-ledge/berth/blob/main/LICENSE.
import { describe, it, expect } from 'vitest';
// @ts-expect-error plain ESM script without types
import { proof } from '../scripts/release-proof.mjs';

const REPO = 'kl-ledge/ledge';
const MAIN = '1'.repeat(40);
const HEAD = '2'.repeat(40);
const COMMIT = '3'.repeat(40);
const TREE = 'a'.repeat(40);
const OTHER_TREE = 'b'.repeat(40);

const RUNS = `repos/${REPO}/actions/workflows/ci.yml/runs?head_sha=${HEAD}&event=pull_request&status=success&per_page=20`;
const ARTIFACTS = `repos/${REPO}/actions/runs/7/artifacts?per_page=100`;

type Run = { id: number; html_url: string; head_sha: string; status: string; conclusion: string | null; head_repository: { full_name: string } | null };
type Proof = { run?: number; url?: string; says: string };

function run(id: number, over: Partial<Run> = {}): Run {
  return { id, html_url: `https://github.com/${REPO}/actions/runs/${id}`, head_sha: HEAD, status: 'completed', conclusion: 'success', head_repository: { full_name: REPO }, ...over };
}

/** A GitHub that answers these paths, and fails on any other. */
function github(answers: Record<string, unknown>) {
  const base: Record<string, unknown> = {
    [`repos/${REPO}/commits/${COMMIT}`]: { sha: COMMIT, commit: { tree: { sha: TREE } }, parents: [{ sha: MAIN }, { sha: HEAD }] },
    [RUNS]: { workflow_runs: [run(7)] },
    [ARTIFACTS]: { artifacts: [{ name: `tested-tree-${TREE}` }] }
  };
  const all = { ...base, ...answers };
  return (path: string) => {
    if (!(path in all)) throw new Error(`unexpected ${path}`);
    if (all[path] instanceof Error) throw all[path];
    return all[path];
  };
}

const prove = (api: (path: string) => unknown): Proof => proof(api, { repository: REPO, workflow: 'ci.yml', commit: COMMIT });

describe('release-proof: a pull request run that proves a commit of main', () => {
  it('a pull request run that tested the commit\'s own tree proves it', () => {
    const got = prove(github({}));
    expect(got.run).toBe(7);
    expect(got.url).toBe(`https://github.com/${REPO}/actions/runs/7`);
    expect(got.says).toMatch(/tested the same tree/);
  });

  it('a run that tested another tree (main moved since) proves nothing', () => {
    const got = prove(github({ [ARTIFACTS]: { artifacts: [{ name: `tested-tree-${OTHER_TREE}` }] } }));
    expect(got.run).toBeUndefined();
    expect(got.says).toMatch(/no pull request run tested tree a{40}/);
  });

  it('a run without the artifact (made before this workflow wrote it) proves nothing', () => {
    expect(prove(github({ [ARTIFACTS]: { artifacts: [] } })).run).toBeUndefined();
  });

  // An ordinary pull request's release-build run succeeds with every job skipped: it kept no artifact.
  it('a successful run whose jobs were all skipped (no artifact) proves nothing', () => {
    const got = prove(github({ [RUNS]: { workflow_runs: [run(7)] }, [ARTIFACTS]: { artifacts: [] } }));
    expect(got.run).toBeUndefined();
    expect(got.says).toMatch(/no pull request run tested tree/);
  });

  it('the second run may prove it when the first does not', () => {
    const got = prove(github({
      [RUNS]: { workflow_runs: [run(8), run(7)] },
      [`repos/${REPO}/actions/runs/8/artifacts?per_page=100`]: { artifacts: [{ name: `tested-tree-${OTHER_TREE}` }] }
    }));
    expect(got.run).toBe(7);
  });

  it('a run that did not succeed, or not on this head, or from a fork, proves nothing', () => {
    for (const over of [
      { conclusion: 'failure' },
      { status: 'in_progress', conclusion: null },
      { head_sha: MAIN },
      { head_repository: { full_name: 'someone/ledge' } },
      { head_repository: null }
    ]) {
      expect(prove(github({ [RUNS]: { workflow_runs: [run(7, over)] } })).run, JSON.stringify(over)).toBeUndefined();
    }
  });

  it('no run of the pull request proves nothing', () => {
    expect(prove(github({ [RUNS]: { workflow_runs: [] } })).run).toBeUndefined();
  });

  it('a commit that is not a merge of two parents proves nothing', () => {
    for (const parents of [[{ sha: MAIN }], [{ sha: MAIN }, { sha: HEAD }, { sha: COMMIT }]]) {
      const got = prove(github({ [`repos/${REPO}/commits/${COMMIT}`]: { sha: COMMIT, commit: { tree: { sha: TREE } }, parents } }));
      expect(got.run).toBeUndefined();
      expect(got.says).toMatch(/not a merge/);
    }
  });

  it('a tree that is not a commit id proves nothing', () => {
    const got = prove(github({ [`repos/${REPO}/commits/${COMMIT}`]: { sha: COMMIT, commit: { tree: { sha: 'x y' } }, parents: [{ sha: MAIN }, { sha: HEAD }] } }));
    expect(got.run).toBeUndefined();
  });

  it('GitHub failing to answer proves nothing, and says so', () => {
    const got = prove(github({ [RUNS]: new Error('HTTP 502') }));
    expect(got.run).toBeUndefined();
    expect(got.says).toMatch(/HTTP 502/);
  });
});
