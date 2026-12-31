import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { newWatch } from '../packages/ledge/src/daemon/issues/state.js';
import { commands, issueSettings } from '../apps/site/src/data/setups.ts';

const cli = readFileSync('packages/ledge/src/cli/issues.ts', 'utf8');

it('documents every option of `ledge issues add` and `edit`, and no other', () => {
  const taken = [...cli.matchAll(/flag === '(--[a-z-]+)'/g)].map(m => m[1]);
  expect(Object.values(issueSettings).map(s => s.flag).sort()).toEqual([...new Set(taken)].sort());
});

it('says the values a watch really has when nothing is set', () => {
  const usual = newWatch({ origin: 'github.com/you/your-repo', seat: 'orch-lead@web-dev' });
  expect(issueSettings.authors.usual).toBe(usual.authors);
  expect(issueSettings.features.usual).toBe(usual.featureLabels.join(','));
  expect(issueSettings.grace.usual).toBe(String(usual.graceMinutes));
  expect(issueSettings.perPass.usual).toBe(String(usual.perPass));
  expect(issueSettings.stale.usual).toBe(String(usual.staleHours));
  expect(issueSettings.wake.usual).toBe(usual.wake);
});

it('gives commands whose options the CLI takes', () => {
  for (const id of ['issues', 'issuesEdit'] as const) for (const text of Object.values(commands[id])) {
    for (const [flag] of text.matchAll(/--[a-z-]+/g)) expect(cli).toContain(`flag === '${flag}'`);
  }
});
