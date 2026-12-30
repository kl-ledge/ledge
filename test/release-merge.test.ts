// Ported from kl-ledge/hold, tools/release/merge-release.test.mjs (read at a2f15bc1), to vitest, with this repository's
// release branch (release/v*) and its four workflows.
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { obstacles } from '../scripts/release-merge.mjs';

const REPO = 'kl-ledge/ledge';
const MAIN = '1'.repeat(40);
const HEAD = '2'.repeat(40);
const TRIAL = '3'.repeat(40);
const TREE = 'a'.repeat(40);
const IDS: Record<string, number> = { 'release-build.yml': 1, 'ci.yml': 2, 'windows.yml': 3, 'e2e.yml': 4 };
const ALL = Object.fromEntries(Object.keys(IDS).map(w => [w, TREE]));

/** A GitHub with pull request 9; `tested` gives the tree each workflow tested, none if absent. */
function github({ pr = {}, main = MAIN, tested = ALL }: { pr?: Record<string, unknown>; main?: string; tested?: Record<string, string> } = {}) {
  return (path: string) => {
    if (path === `repos/${REPO}/pulls/9`) {
      return { state: 'open', base: { ref: 'main' }, head: { ref: 'release/v1.2.3', sha: HEAD }, mergeable: true, merge_commit_sha: TRIAL, ...pr };
    }
    if (path === `repos/${REPO}/commits/main`) return { sha: main };
    if (path === `repos/${REPO}/commits/${TRIAL}`) return { commit: { tree: { sha: TREE } }, parents: [{ sha: MAIN }, { sha: HEAD }] };
    const workflow = Object.keys(IDS).find(w => path.includes(`/workflows/${w}/`));
    if (workflow) {
      const run = { id: IDS[workflow], html_url: 'url', head_sha: HEAD, status: 'completed', conclusion: 'success', head_repository: { full_name: REPO } };
      return { workflow_runs: tested[workflow] ? [run] : [] };
    }
    const id = Number(path.match(/runs\/(\d+)\/artifacts/)?.[1]);
    return { artifacts: [{ name: `tested-tree-${tested[Object.keys(IDS).find(w => IDS[w] === id) ?? '']}` }] };
  };
}
const why = (over?: Parameters<typeof github>[0]): string[] => obstacles(github(over), { repository: REPO, number: '9' }).why;

describe('release-merge: a release pull request is merged only if its tag can be published', () => {
  it('a release tested on the tree it would merge may be merged', () => {
    expect(why()).toEqual([]);
    expect(obstacles(github(), { repository: REPO, number: '9' }).head).toBe(HEAD);
  });

  it('main moved since the tests: not merged', () => {
    expect(why({ main: '4'.repeat(40) }).join()).toMatch(/trial merge is not of main/);
    const old = 'b'.repeat(40);
    const got = why({ tested: Object.fromEntries(Object.keys(IDS).map(w => [w, old])) });
    expect(got).toHaveLength(5);
    expect(got[0]).toMatch(/^release-build\.yml: no pull request run tested tree/);
    expect(got[4]).toMatch(/merge it into the release branch/);
  });

  it('a workflow that did not run: not merged', () => {
    const { 'windows.yml': _, ...rest } = ALL;
    const got = why({ tested: rest });
    expect(got[0]).toMatch(/^windows\.yml: /);
  });

  it('another pull request, a closed one or a conflict: not merged', () => {
    expect(why({ pr: { head: { ref: 'feat/x', sha: HEAD } } }).join()).toMatch(/not a release branch/);
    expect(why({ pr: { state: 'closed' } }).join()).toMatch(/not open/);
    expect(why({ pr: { base: { ref: 'production' } } }).join()).toMatch(/not main/);
    expect(why({ pr: { mergeable: false } }).join()).toMatch(/conflict/);
  });
});
