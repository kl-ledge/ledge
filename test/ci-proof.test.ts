import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// A pull request run keeps `tested-tree-<tree>` (scripts/release-proof.mjs reads it) and main skips a tree its pull request
// tested (scripts/main-tested.mjs). Read as text, like test/release-publish.test.ts: no YAML parser in the repo's dependencies.

const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

/** The workflow's jobs by name, each with its text. */
function jobs(file: string): Map<string, string> {
  const text = read(`.github/workflows/${file}`);
  const block = text.slice(text.indexOf('\njobs:\n') + '\njobs:\n'.length);
  const out = new Map<string, string>();
  for (const part of block.split(/\n(?=  [\w-]+:\n)/)) {
    const name = part.match(/^ {2}([\w-]+):\n/)?.[1];
    if (name) out.set(name, part);
  }
  return out;
}

/** A job's `needs`, whether written as one name or a list. */
function needs(job: string): string[] {
  const m = job.match(/^ {4}needs: (.+)$/m);
  if (!m) return [];
  return m[1]!.replace(/^\[|\]$/g, '').split(',').map(s => s.trim()).filter(Boolean);
}

const ifOf = (job: string) => job.match(/^ {4}if: (.+)$/m)?.[1] ?? '';

describe('the three test workflows keep a proof and skip what it proves', () => {
  for (const file of ['ci.yml', 'windows.yml', 'e2e.yml']) {
    describe(file, () => {
      const all = jobs(file);

      it('ask main-tested.mjs on a push, with the commit\'s parent and the right to read runs', () => {
        const t = all.get('tested') ?? '';
        expect(t, 'job tested').not.toBe('');
        expect(t).toContain(`node scripts/main-tested.mjs ${file} "$GITHUB_SHA"`);
        expect(ifOf(t)).toBe("github.event_name == 'push'");
        expect(t).toMatch(/fetch-depth: 2\n/);
        expect(t).toMatch(/actions: read\n/);
        expect(t).toMatch(/skip: \$\{\{ steps\.\w+\.outputs\.skip \}\}/);
      });

      it('keep tested-tree after every other job, so that a job added later cannot be forgotten', () => {
        const t = all.get('tested-tree') ?? '';
        expect(t, 'job tested-tree').not.toBe('');
        expect(t).toContain('uses: ./.github/actions/keep-tested-tree');
        const others = [...all.keys()].filter(n => !['tested', 'tested-tree', 'report'].includes(n)).sort();
        expect(needs(t).sort()).toEqual(others);
        // A skipped job (the island's on a pull request that does not reach it) keeps it; a failed or cancelled one does not.
        expect(ifOf(t)).toBe("${{ !cancelled() && github.event_name == 'pull_request' && !contains(needs.*.result, 'failure') && !contains(needs.*.result, 'cancelled') }}");
      });

      it('run every test job unless main-tested said skip, and when it failed too', () => {
        const direct = [...all.entries()].filter(([n, j]) => !['tested', 'tested-tree', 'report'].includes(n) && !needs(j).includes('changes'));
        expect(direct.length).toBeGreaterThan(0);
        for (const [name, job] of direct) {
          expect(needs(job), name).toEqual(['tested']);
          expect(ifOf(job), name).toBe("${{ !cancelled() && needs.tested.outputs.skip != 'true' }}");
        }
      });
    });
  }

  it('let e2e\'s suites follow changes, even though tested, two jobs up, is skipped on a pull request', () => {
    // A job whose condition has no status function is skipped when any job up its chain was skipped, not only the one it
    // needs: without one, `tested` skipped on every pull request would skip the island too.
    const all = jobs('e2e.yml');
    for (const [name, output] of [['island', 'island'], ['desktop', 'desktop'], ['phone', 'phone']]) {
      const job = all.get(name) ?? '';
      expect(needs(job), name).toEqual(['changes']);
      expect(ifOf(job), name).toBe(`\${{ !cancelled() && needs.changes.result == 'success' && needs.changes.outputs.${output} == 'true' }}`);
    }
  });

  it('keep the tree in an artifact a run started again can write over, kept 14 days', () => {
    const action = read('.github/actions/keep-tested-tree/action.yml');
    expect(action).toContain("tree=\"$(git rev-parse 'HEAD^{tree}')\"");
    expect(action).toMatch(/name: tested-tree-\$\{\{ steps\.\w+\.outputs\.tree \}\}/);
    expect(action).toMatch(/if-no-files-found: error\n/);
    expect(action).toMatch(/retention-days: 14\n/);
    expect(action).toMatch(/overwrite: true\n/);
  });
});
