import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { gate, RELEASE_WORKFLOWS } from '../scripts/release-gate.mjs';

const REPO = 'kl-ledge/ledge';
const HEAD = '2'.repeat(40);
const COMMIT = '3'.repeat(40);
const TREE = 'a'.repeat(40);
const IDS: Record<string, number> = { 'release-build.yml': 11, 'ci.yml': 12, 'windows.yml': 13, 'e2e.yml': 14 };

/** A GitHub where each workflow of `proved` has a pull request run that tested the commit's tree. */
function github(proved: string[]) {
  return (path: string) => {
    if (path === `repos/${REPO}/commits/${COMMIT}`) return { commit: { tree: { sha: TREE } }, parents: [{ sha: '1'.repeat(40) }, { sha: HEAD }] };
    const workflow = Object.keys(IDS).find(w => path.includes(`/workflows/${w}/`));
    if (workflow) {
      const run = { id: IDS[workflow], html_url: `run ${IDS[workflow]}`, head_sha: HEAD, status: 'completed', conclusion: 'success', head_repository: { full_name: REPO } };
      return { workflow_runs: proved.includes(workflow) ? [run] : [] };
    }
    return { artifacts: [{ name: `tested-tree-${TREE}` }] };
  };
}
const check = (proved: string[]): { missing: string[]; build?: number } => gate(github(proved), { repository: REPO, commit: COMMIT });

describe('release-gate: a tag publishes only a tree its release pull request proved four times', () => {
  it('names the four workflows', () => {
    expect(RELEASE_WORKFLOWS).toEqual(['release-build.yml', 'ci.yml', 'windows.yml', 'e2e.yml']);
  });

  it('four proofs: nothing missing, and the build is the release build\'s run', () => {
    expect(check(Object.keys(IDS))).toEqual({ missing: [], build: 11 });
  });

  it('each workflow absent in turn is the one line missing', () => {
    for (const w of RELEASE_WORKFLOWS as string[]) {
      const got = check(Object.keys(IDS).filter(x => x !== w));
      expect(got.missing, w).toHaveLength(1);
      expect(got.missing[0], w).toMatch(new RegExp(`^${w.replace('.', '\\.')}: `));
    }
  });

  it('a GitHub that does not answer is missing everything', () => {
    const got = gate(() => { throw new Error('HTTP 502'); }, { repository: REPO, commit: COMMIT });
    expect(got.missing).toHaveLength(4);
    expect(got.build).toBeUndefined();
  });
});
