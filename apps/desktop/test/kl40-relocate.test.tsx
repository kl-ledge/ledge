// #40 PR 2a (docs/mockups/ledge-remove-chat-d1-d3-d6.html and ledge-remove-chat-p2.html): what the chat and « À toi » did, in its new
// place on Desktop. D1 the requests' badge and the island's targets (#194 moved the « Demandes » block's cards into the Missions
// board's drawer: test/asks.test.tsx), D7 the badges, D10 a failed handover.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { HumanAsk } from '@ledge/protocol';
import { openRequests } from '../src/asks/model';
import { parseTarget } from '../src/open/target';
import { reliefFailedShown } from '../src/session/relief';
import { boot, closeDaemons, PROJECTS } from './helpers';

afterEach(async () => { vi.useRealTimers(); cleanup(); localStorage.clear(); await closeDaemons(); });

const T = (min: number) => new Date(Date.UTC(2026, 10, 27, 16, min)).toISOString();
const ask = (id: string, o: Partial<HumanAsk> = {}): HumanAsk => ({
  id, kind: 'decision', alert: false, priority: 'routine', from: { seat: 'pilot-lead@ledge-dev', rig: 'ledge-dev', role: 'pilot.lead' },
  summary: `Ask ${id}`, body: 'The body.', bodyTruncated: false, detail: null, evidenceRef: null,
  questions: [{ id: 'q1', question: `Question ${id}?`, options: [{ id: 'a', label: 'Merge', recommended: true }, { id: 'b', label: 'Wait', recommended: false }], answer: null }],
  createdAt: T(0), updatedAt: T(0), ...o
} as HumanAsk);
describe('D1 the requests\' badge and the island\'s targets', () => {
  it('the badge leaves the updates out', () => {
    const list = [ask('old', { createdAt: T(1) }), ask('new', { createdAt: T(9) }), ask('urgent', { priority: 'urgent', createdAt: T(2) }), ask('crit', { priority: 'critical', createdAt: T(0) }), ask('news', { kind: 'update', createdAt: T(5) })];
    expect(openRequests({ asks: list })).toBe(4);
    expect(openRequests(undefined)).toBe(0);
  });

  it('the island\'s targets: a request, the requests, a task', () => {
    expect(parseTarget(JSON.stringify({ kind: 'ask', id: 'q1' }))).toEqual({ kind: 'ask', id: 'q1' });
    expect(parseTarget(JSON.stringify({ kind: 'requests' }))).toEqual({ kind: 'requests' });
    expect(parseTarget(JSON.stringify({ kind: 'task', id: 't7' }))).toEqual({ kind: 'task', id: 't7' });
    expect(parseTarget(JSON.stringify({ kind: 'task' }))).toBeNull();
  });
});

describe('D7 and D10 in the app', () => {
  const ctx = (used: number) => ({ used, window: 200_000, at: T(0) });

  it('Projects carries the sessions\' badge (red for an approval, else amber)', async () => {
    await boot({ projects: PROJECTS, sessions: [
      fakeSession('otto', { name: 'Otto', cwd: '/w/ledge', state: 'waiting_permission', pending: { kind: 'permission', text: 'rm -rf build', source: 'hook' } as never }),
      fakeSession('nova', { name: 'Nova', cwd: '/w/ledge', state: 'waiting_input', pending: { kind: 'question', text: 'Which?', source: 'hook' } as never })
    ] });
    const bar = within(screen.getByRole('navigation', { name: 'Activity bar' }));
    await waitFor(() => expect(bar.getByRole('button', { name: 'Projects' }).querySelector('.ide-badge')).toHaveTextContent('1'));
    expect(bar.getByRole('button', { name: 'Projects' }).querySelector('.ide-badge')).not.toHaveClass('amber');
    expect(bar.queryByRole('button', { name: 'For you' })).toBeNull();   // « À toi » is gone (#40 PR 3)
  });

  it('a failed handover: the tree row says it in red, the session page has its strip with « Retry », which hands over again', async () => {
    const handover = { state: 'failed' as const, at: T(0), reason: 'Codex offline' };
    expect(reliefFailedShown({ handover, context: ctx(180_000) }, 0.8)).toBe(true);
    expect(reliefFailedShown({ handover, context: ctx(20_000) }, 0.8)).toBe(false);
    expect(reliefFailedShown({ handover: { ...handover, state: 'launching' }, context: ctx(180_000) }, 0.8)).toBe(false);
    const { d, user } = await boot({ projects: PROJECTS, sessions: [fakeSession('nova', { name: 'Nova', cwd: '/w/ledge', state: 'idle', context: ctx(182_000), handover })] });
    const treeNova = async () => (await screen.findAllByRole('button', { name: /^Nova/ })).find(b => b.closest('.st-row'))!;
    const row = (await treeNova()).closest('.st-row') as HTMLElement;
    // design-ux (track a): the ◔ in red, no label: the name stays whole.
    expect(row.querySelector('.st-ctx.failed')).toHaveTextContent('');
    expect(row.querySelector('.st-ctx.failed')).toHaveAttribute('aria-label', 'relief failed');
    expect(row.querySelector('.st-ctx.failed')).toHaveAttribute('title', 'Codex offline');
    await user.click(await treeNova());
    await waitFor(() => expect(document.querySelectorAll('.relief-failed')).toHaveLength(1));
    const strip = document.querySelector<HTMLElement>('.relief-failed')!;
    expect(strip).toHaveAttribute('role', 'alert');
    expect(strip).toHaveTextContent('Handover of Nova failed: Codex offline');
    await user.click(within(strip).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(d.received.some(m => m.type === 'session.handover' && m.id === 'nova')).toBe(true));
  });
});
