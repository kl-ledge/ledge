import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

// A workflow with path filters proves nothing on a pull request it does not run on: a release pull request must reach
// every one of the four. `pnpm version:set` always writes these files.
describe('every release pull request runs the four workflows', () => {
  const STAMPED = ['packages/ledge/package.json', 'apps/desktop/src-tauri/tauri.conf.json', 'Cargo.lock'];
  for (const w of ['release-build.yml', 'ci.yml', 'windows.yml', 'e2e.yml']) {
    it(w, () => {
      const text = readFileSync(resolve(__dirname, '..', '.github/workflows', w), 'utf8');
      const pr = text.match(/^ {2}pull_request:\n((?: {4}.+\n)*)/m);
      expect(pr, `${w} runs on pull requests`).toBeTruthy();
      const paths = [...(pr![1]!.match(/^ {6}- (.+)$/gm) ?? [])].map(l => l.replace(/^ {6}- /, ''));
      if (paths.length === 0) return;
      const glob = (p: string) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`);
      expect(STAMPED.some(f => paths.some(p => glob(p).test(f))), `${w}'s paths reach a file version:set writes`).toBe(true);
    });
  }
});
