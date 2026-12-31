import { describe, expect, it } from 'vitest';
import type { FleetForgeStatus, FleetPullRequest } from '@ledge/fleet';
import type { PrReviewer } from '@ledge/protocol';
import { canMerge, firstTab, forgeLines, loginCommand, mergeConditions, noForgeReadable, opinionsOf, reachOf, sameTicket, ticketOf } from '../../src/forge/states';
import { foldForge } from '../../src/forge/useForge';

// docs/mockups/ledge-ide-prs-states.html (validated by jde, 2026-11-09).
const AT = '2026-11-09T10:42:00.000Z';
const fs = (o: Partial<FleetForgeStatus>): FleetForgeStatus => ({ forge: 'github', host: 'github.com', status: 'ok', at: AT, machineId: 'local', ...o });
const pr = (o: Partial<FleetPullRequest>): FleetPullRequest => ({
  id: 'github.com/ledge#225', forge: 'github', host: 'github.com', repo: 'ledge', number: 225, ref: '#225', url: 'https://example.invalid/225', title: 't',
  state: 'open', branch: 'b', target: 'main', headSha: '3f9c2ab', pipeline: 'ok', approvals: { given: 1, required: 1 }, mergeable: true, openThreads: 0,
  updatedAt: AT, sessions: [], machineId: 'local', ...o
});

describe('reachOf', () => {
  it('open with forge: ok; open without it: outdated; down: daemonDown (local) or offline (another)', () => {
    expect(reachOf({ id: 'local', status: 'open', daemon: { forge: true } })).toBe('ok');
    expect(reachOf({ id: 'build-02', status: 'open', daemon: {} })).toBe('outdated');
    expect(reachOf({ id: 'local', status: 'unreachable' })).toBe('daemonDown');
    expect(reachOf({ id: 'srv-build', status: 'connecting' })).toBe('offline');
  });
});

describe('forgeLines (states 1, 3, 4)', () => {
  const machines = [
    { id: 'local', status: 'open' as const, daemon: { forge: true } },
    { id: 'srv-build', status: 'unreachable' as const },
    { id: 'build-02', status: 'open' as const, daemon: {} },
    { id: 'never', status: 'unreachable' as const }
  ];
  const readAt = (m: string) => (m === 'srv-build' ? 1000 : null);
  it('machines first (offline only when read before, too old), then each forge not ok on a reachable machine', () => {
    const lines = forgeLines([
      fs({ status: 'unauthenticated', forge: 'gitlab', host: 'gitlab.corp.lan' }),
      fs({ status: 'missing' }),
      fs({ status: 'error', message: 'HTTP 502' }),
      fs({ status: 'ok', forge: 'gitlab' }),
      fs({ status: 'missing', machineId: 'srv-build' })
    ], machines, readAt);
    expect(lines).toEqual([
      { kind: 'offline', machine: 'srv-build', at: 1000 },
      { kind: 'outdated', machine: 'build-02' },
      { kind: 'unauthenticated', machine: 'local', forge: 'gitlab', host: 'gitlab.corp.lan' },
      { kind: 'missing', machine: 'local', forge: 'github', host: 'github.com' },
      { kind: 'error', machine: 'local', forge: 'github', host: 'github.com', since: AT, message: 'HTTP 502' }
    ]);
  });
  it('the exact sign-in command, per CLI; no forge readable', () => {
    expect(loginCommand('gitlab', 'gitlab.corp.lan')).toBe('glab auth login --hostname gitlab.corp.lan');
    expect(loginCommand('github', 'github.com')).toBe('gh auth login --hostname github.com');
    expect(noForgeReadable([fs({ status: 'unauthenticated' })])).toBe(true);
    expect(noForgeReadable([fs({ status: 'unauthenticated' }), fs({ forge: 'gitlab' })])).toBe(false);
    expect(noForgeReadable([])).toBe(false);
  });
});

describe('mergeConditions', () => {
  const of = (o: Partial<FleetPullRequest>, mergeBlockers: string[] = [], reviewers: PrReviewer[] = []) => mergeConditions(pr({ conflict: false, ...o }), { mergeBlockers, reviewers });
  it('every reason at once, always in the same order', () => {
    const c = of({ pipeline: 'fail', state: 'draft', conflict: true, blocked: 'need_rebase', approvals: { given: 0, required: 2 } }, ['forge', 'conflict', 'draft', 'approvals', 'changes_requested', 'pipeline'],
      [{ name: 'reviewer', state: 'changes' }, { name: 'lead', state: 'pending' }]);
    expect(c).toEqual([{ ok: false, key: 'approvals', missing: 2 }, { ok: false, key: 'changes_requested', who: ['reviewer'] }, { ok: false, key: 'pipeline', state: 'fail' },
      { ok: false, key: 'conflict' }, { ok: false, key: 'draft' }, { ok: false, key: 'blocked', reason: 'need_rebase' }]);
    expect(canMerge(c)).toBe(false);
  });
  it('all met; a repository without CI, and one that demands no approval, say so', () => {
    const c = of({});
    expect(c).toEqual([{ ok: true, key: 'approvals' }, { ok: true, key: 'pipeline' }, { ok: true, key: 'noConflict' }, { ok: true, key: 'notDraft' }]);
    expect(canMerge(c)).toBe(true);
    for (const approvals of [{ given: 0 }, { given: 0, required: 0 }]) expect(of({ approvals, pipeline: 'none' }).slice(0, 2)).toEqual([{ ok: true, key: 'noApprovalNeeded' }, { ok: true, key: 'noCi' }]);
  });
  it('an older daemon does not tell the conflicts: nothing is claimed', () => {
    expect(of({ conflict: undefined }).map(c => c.key)).toEqual(['approvals', 'pipeline', 'notDraft']);
  });
  it('the pipeline\'s own state names the reason; without a required count, one approval is missing', () => {
    for (const state of ['run', 'wait', 'skip'] as const) expect(of({ pipeline: state }, ['pipeline'])[1]).toEqual({ ok: false, key: 'pipeline', state });
    expect(of({ pipeline: 'wait' }, ['pipeline_not_started'])[1]).toEqual({ ok: false, key: 'pipeline_not_started' });
    expect(of({ approvals: { given: 0 } }, ['approvals'])[0]).toEqual({ ok: false, key: 'approvals', missing: 1 });
  });
  it('a code this front does not know is shown as is', () => {
    expect(of({}, ['locked_by_admin']).at(-1)).toEqual({ ok: false, key: 'raw', code: 'locked_by_admin' });
  });
});

describe('what a page reads in a request', () => {
  it('its ticket, in the title then in the branch; the others of the same ticket, once each', () => {
    expect(ticketOf({ title: 'SHOP-142 Garder le panier', branch: 'feat/x' })).toBe('SHOP-142');
    expect(ticketOf({ title: 'Garder le panier', branch: 'feat/SHOP-142-panier' })).toBe('SHOP-142');
    expect(ticketOf({ title: 'Garder', branch: 'feat/shop-142' })).toBeUndefined();
    const a = pr({ id: 'a', url: 'u/a', title: 'SHOP-1 a' });
    const all = [a, pr({ id: 'b', url: 'u/b', title: 'SHOP-1 b', updatedAt: '2026-11-01T00:00:00.000Z' }), pr({ id: 'c', url: 'u/c', branch: 'x/SHOP-1' }), pr({ id: 'd', url: 'u/d', title: 'SHOP-12 d' })];
    expect(sameTicket(a, all).map(p => p.id)).toEqual(['c', 'b']);
    expect(sameTicket(pr({}), all)).toEqual([]);
  });
  it('the last opinion each one wrote', () => {
    const say = (author: string, at: string, body: string) => ({ id: at, author, at, body });
    expect(opinionsOf([say('bot', '2026-11-09T10:02:00.000Z', 'Review verdict: **APPROVE**'), say('bot', '2026-11-09T10:01:00.000Z', 'Review verdict: REQUEST_CHANGES'), say('lea', '2026-11-09T10:01:00.000Z', 'I approve')]))
      .toEqual([{ author: 'bot', opinion: 'for' }]);
  });
  it('the tab it opens on', () => {
    expect(firstTab(pr({ roles: ['reviewer'], pipeline: 'fail' }))).toBe('changes');
    expect(firstTab(pr({ roles: ['author'], pipeline: 'fail' }))).toBe('pipeline');
    expect(firstTab(pr({ roles: ['author'] }))).toBe('thread');
  });
});

describe('foldForge: a machine that falls keeps its last read', () => {
  it('a machine heard is replaced and timed; one dropped keeps what it had', () => {
    const a = pr({ machineId: 'local' }), b = pr({ id: 'x', machineId: 'srv-build' });
    const one = foldForge(new Map(), [a, b], [], 100);
    expect(one.get('srv-build')).toEqual({ prs: [b], at: 100 });
    const two = foldForge(one, [a], [], 200, ['srv-build']);
    expect(two.get('local')!.at).toBe(200);
    expect(two.get('srv-build')).toEqual({ prs: [b], at: 100 });
    // Reachable and silent: it follows nothing any more.
    expect(foldForge(one, [a], [], 200).has('srv-build')).toBe(false);
  });
});

describe('the lot 8b contract (dev-back, 31194680)', () => {
  it('a forge in error: since when, its next try and its last read', () => {
    const lines = forgeLines([fs({ status: 'error', since: '2026-11-09T10:42:00.000Z', retryAt: '2026-11-09T10:50:00.000Z', readAt: '2026-11-09T10:40:00.000Z' })], [{ id: 'local', status: 'open', daemon: { forge: true } }], () => null);
    expect(lines).toEqual([{ kind: 'error', machine: 'local', forge: 'github', host: 'github.com', since: '2026-11-09T10:42:00.000Z', retryAt: '2026-11-09T10:50:00.000Z', readAt: '2026-11-09T10:40:00.000Z' }]);
  });
});
