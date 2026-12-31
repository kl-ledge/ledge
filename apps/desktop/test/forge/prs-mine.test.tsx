// Issue #3: all of the user's MRs and PRs, read by every machine, and what cannot be read of them.
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Fleet, FleetPullRequest } from '@ledge/fleet';
import { useForge } from '../../src/forge/useForge';

const NOW = Date.parse('2026-11-17T12:00:00.000Z');
const pr = (n: number, extra: Partial<FleetPullRequest> = {}): FleetPullRequest => ({
  id: `github.com/o/r#${n}`, forge: 'github', host: 'github.com', repo: 'o/r', number: n, ref: `#${n}`, url: `https://github.com/o/r/pull/${n}`,
  title: `T${n}`, state: 'open', branch: `b${n}`, target: 'main', headSha: 'a'.repeat(40), pipeline: 'ok', approvals: { given: 1 }, mergeable: true,
  openThreads: 0, updatedAt: `2026-11-17T10:0${n % 10}:00.000Z`, sessions: [], machineId: 'local', ...extra
});
describe('useForge: the account\'s own requests (issue #3)', () => {
  it('joins the followed and the account\'s own of every machine, one row per request', () => {
    let cb = () => {};
    const followed = pr(1, { sessions: ['local:otto'], roles: ['assignee'] });
    let mine: FleetPullRequest[] = [pr(1, { roles: ['author'], machineId: 'srv' }), pr(2, { roles: ['reviewer'], machineId: 'srv' }), pr(2, { roles: ['reviewer'] })];
    const fleet = { prs: () => [followed], mine: () => mine, forges: () => [], onForge: (f: () => void) => { cb = f; return () => {}; } } as unknown as Fleet;
    const { result } = renderHook(() => useForge(fleet, () => NOW));
    expect(result.current.prs).toHaveLength(1);
    expect(result.current.listed.map(p => [p.number, p.machineId, p.roles])).toEqual([[1, 'local', ['author', 'assignee']], [2, 'srv', ['reviewer']]]);
    mine = [];
    act(() => cb());
    expect(result.current.listed.map(p => p.number)).toEqual([1]);
  });
  it('a host where only the account\'s own requests fail is said once, whatever its followed ones say', () => {
    const at = '2026-11-17T10:00:00.000Z';
    const forge = (host: string, status: 'ok' | 'error') => ({ forge: 'github' as const, host, status, at, machineId: 'local' });
    const fleet = { prs: () => [], forges: () => [forge('github.com', 'ok'), forge('ghe.example', 'error')], mineFailed: () => [forge('github.com', 'error'), forge('ghe.example', 'error')],
      readingForges: () => true, onForge: () => () => {} } as unknown as Fleet;
    const { result } = renderHook(() => useForge(fleet, () => NOW));
    expect(result.current.unread.map(f => [f.host, f.status])).toEqual([['ghe.example', 'error'], ['github.com', 'error']]);
    expect(result.current.forges.map(f => f.status)).toEqual(['ok', 'error']);
    expect(result.current.reading).toBe(true);
    expect(result.current.desk).toBeNull();
  });
});
