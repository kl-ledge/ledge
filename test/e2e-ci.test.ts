import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { affected, folders, workspace } from '../scripts/e2e-changes.mjs';
// @ts-expect-error plain ESM script without types
import { failures, issueBody, readReports, TITLE } from '../scripts/e2e-issue.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const ws = workspace(root);
const touched = (...files: string[]) => affected(files, ws);

describe('e2e-changes', () => {
  it('follows each app to the workspace packages it depends on, directly or not', () => {
    expect(folders(ws, 'apps/overlay')).toEqual(['apps/overlay', 'packages/fleet', 'packages/protocol', 'packages/ui']);
    expect(folders(ws, 'apps/desktop')).toEqual(['apps/desktop', 'packages/fleet', 'packages/protocol', 'packages/ui']);
    // The phone reaches the fleet through the UI package.
    expect(folders(ws, 'apps/mobile')).toEqual(['apps/mobile', 'packages/fleet', 'packages/protocol', 'packages/seal', 'packages/ui']);
  });

  it('runs the island for what it can see, and only that: Desktop and the phone wait for the night and the release', () => {
    for (const f of ['apps/overlay/src/main.tsx', 'packages/ui/src/bots/useBotMotion.ts', 'packages/fleet/src/index.ts', 'packages/protocol/src/messages.ts',
      'pnpm-lock.yaml', '.github/workflows/e2e.yml']) expect(touched(f), f).toBe(true);
    for (const f of ['apps/desktop/src/App.tsx', 'apps/mobile/src/copy.ts', 'packages/seal/src/box.ts', 'apps/relay/src/server.ts', 'README.md',
      'packages/ledge/src/daemon/server.ts', 'apps/site/src/pages/index.astro', 'docs/mockups/x.html']) expect(touched(f), f).toBe(false);
    expect(touched('README.md', 'apps/overlay/src/main.tsx')).toBe(true);
  });

  it('runs all three suites on a release pull request, at night and by hand, and Desktop and the phone nowhere else', () => {
    const e2e = readFileSync(join(root, '.github/workflows/e2e.yml'), 'utf8');
    const changes = e2e.slice(e2e.indexOf('\n  changes:\n'), e2e.indexOf('\n  island:\n'));
    expect(changes).toContain('HEAD_REF: ${{ github.head_ref }}');
    // The branch name comes through env, never pasted into the script: a branch may be named to run code.
    expect(changes).not.toMatch(/run: \|[\s\S]*\$\{\{ github\.head_ref/);
    expect(changes).toMatch(/pull_request:release\/v\*\)\n\s+printf 'island=true\\ndesktop=true\\nphone=true\\n'/);
    expect(changes).toMatch(/\*\)\n\s+printf 'island=true\\ndesktop=true\\nphone=true\\n'/);
    expect(changes.match(/printf 'desktop=false\\nphone=false\\n'/g)).toHaveLength(1);
  });
});

// The shape of Playwright's JSON report (a file's suite titled with the file, `describe` suites inside), as a real run writes it.
const report = {
  suites: [{
    title: 'tablet.spec.ts', file: 'tablet.spec.ts', line: 0, column: 0,
    specs: [
      { title: 'on an iPad', file: 'tablet.spec.ts', line: 21, tests: [
        { projectName: 'chromium', status: 'expected' },
        { projectName: 'webkit', status: 'unexpected' },
      ] },
      { title: 'upright', file: 'tablet.spec.ts', line: 78, tests: [{ projectName: 'webkit', status: 'flaky' }] },
    ],
    suites: [{ title: 'lot 10', file: 'tablet.spec.ts', line: 90, specs: [
      { title: 'the palette', file: 'tablet.spec.ts', line: 133, tests: [{ projectName: '', status: 'unexpected' }, { projectName: 'x', status: 'skipped' }] },
    ] }],
  }],
};
const jobs = { island: { result: 'success' }, desktop: { result: 'skipped' }, phone: { result: 'failure' } };

describe('e2e-issue', () => {
  it('keeps the tests that failed on every try, with their describe titles', () => {
    expect(failures(report)).toEqual([
      { file: 'tablet.spec.ts', line: 21, title: 'on an iPad', project: 'webkit' },
      { file: 'tablet.spec.ts', line: 133, title: 'lot 10 › the palette', project: '' },
    ]);
  });

  it('lists the failed tests of the failed jobs only, under the issue title', () => {
    expect(TITLE).toBe('E2E rouge sur main');
    // The workflow finds the open issue by that title.
    expect(readFileSync(join(root, '.github/workflows/e2e.yml'), 'utf8')).toContain(`TITLE: ${TITLE}\n`);
    const body = issueBody({ jobs, reports: { phone: [report], island: [report] }, runUrl: 'https://github.com/o/r/actions/runs/7', sha: '0123456789abcdef' });
    expect(body).toBe([
      'Le E2E de la nuit a échoué sur main (commit 01234567).',
      '',
      'Run : https://github.com/o/r/actions/runs/7',
      '',
      '### Téléphone',
      '',
      '- `apps/mobile/e2e/tablet.spec.ts:21` on an iPad (webkit)',
      '- `apps/mobile/e2e/tablet.spec.ts:133` lot 10 › the palette',
      '',
    ].join('\n'));
  });

  it('says a failed job with no failed test broke elsewhere, and lists a test seen in two shards once', () => {
    const body = issueBody({ jobs: { desktop: { result: 'failure' }, phone: { result: 'failure' } }, reports: { phone: [report, report] }, runUrl: 'u' });
    expect(body).toContain('### Desktop\n\nAucun test en échec dans le rapport Playwright');
    expect(body.match(/tablet\.spec\.ts:21/g)).toHaveLength(1);
  });

  const dirs: string[] = [];
  afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

  it('reads the reports from the downloaded artifacts, by app and shard', () => {
    const d = mkdtempSync(join(tmpdir(), 'e2e-issue-'));
    dirs.push(d);
    for (const name of ['e2e-json-desktop-1', 'e2e-json-desktop-3', 'e2e-json-phone', 'e2e-desktop-2', 'e2e-json-other']) {
      mkdirSync(join(d, name));
      writeFileSync(join(d, name, 'e2e-results.json'), JSON.stringify(report));
    }
    const reports = readReports(d);
    expect(Object.keys(reports).sort()).toEqual(['desktop', 'phone']);
    expect(reports.desktop).toHaveLength(2);
    expect(readReports(join(d, 'missing'))).toEqual({});
  });
});
