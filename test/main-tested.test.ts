// Ported from kl-ledge/hold, tools/release/main-tested.test.mjs (read at a2f15bc1), to vitest. Hold's Rust cache cases
// are gone with that logic: here the one file that makes main's cache stale is pnpm-lock.yaml.
import { describe, it, expect } from 'vitest';
// @ts-expect-error plain ESM script without types
import { decide } from '../scripts/main-tested.mjs';

const REPO = 'kl-ledge/ledge';
const HEAD = '2'.repeat(40);
const COMMIT = '3'.repeat(40);
const TREE = 'a'.repeat(40);

/** A GitHub whose pull request run tested `tested`. */
function api(tested: string) {
  return (path: string) => {
    if (path.endsWith(`/commits/${COMMIT}`)) return { commit: { tree: { sha: TREE } }, parents: [{ sha: '1'.repeat(40) }, { sha: HEAD }] };
    if (path.includes('/workflows/')) return { workflow_runs: [{ id: 7, html_url: 'run 7', head_sha: HEAD, status: 'completed', conclusion: 'success', head_repository: { full_name: REPO } }] };
    return { artifacts: [{ name: `tested-tree-${tested}` }] };
  };
}

const push = (over: Record<string, unknown> = {}): { skip: boolean; says: string } =>
  decide({ api: api(TREE), repository: REPO, workflow: 'ci.yml', commit: COMMIT, changed: () => ['packages/ledge/src/a.ts'], ...over });

describe('main-tested: whether a push on main can skip a workflow', () => {
  it('a tree its pull request tested is not tested again', () => {
    expect(push().skip).toBe(true);
  });

  it('a tree no pull request tested is tested', () => {
    expect(push({ api: api('b'.repeat(40)) }).skip).toBe(false);
  });

  it('a tested tree that changes pnpm-lock.yaml runs, so main refreshes the pnpm cache', () => {
    const d = push({ changed: () => ['pnpm-lock.yaml'] });
    expect(d.skip).toBe(false);
    expect(d.says).toMatch(/pnpm-lock\.yaml/);
  });

  it('what the merge changes not being known runs, and says why', () => {
    const d = push({ changed: () => { throw new Error('bad revision'); } });
    expect(d.skip).toBe(false);
    expect(d.says).toMatch(/bad revision/);
  });
});
