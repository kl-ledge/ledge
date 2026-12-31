import { describe, it, expect } from 'vitest';
import { ACTIVE_DAYS, isActive, prFact, PullRequestSchema, sectionOf, type PrFact, type PrRole, type PullRequest } from '../src/index.js';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;
/** A request with nothing left to do, of the account `ana`. */
const pr = (extra: Partial<PullRequest> = {}): PullRequest => PullRequestSchema.parse({
  id: 'github.com/acme/shop#7', forge: 'github', host: 'github.com', repo: 'acme/shop', number: 7, ref: '#7', url: 'https://github.com/acme/shop/pull/7', title: 'Keep the cart', state: 'open',
  branch: 'feat/cart', target: 'main', headSha: 'a'.repeat(40), pipeline: 'ok', approvals: { given: 1 }, mergeable: true, openThreads: 0, updatedAt: '2026-12-31T10:00:00.000Z', sessions: [],
  roles: ['author'], me: 'ana', author: 'ana', conflict: false, approvedBy: ['marc'], changesBy: [], reviewers: [], ...extra });
const missing = { approvals: { given: 1, required: 2 }, mergeable: false, reviewers: ['sam'] };

describe('the section of a request', () => {
  it('author first, then reviewer even when assigned too, then assignee; no role is a followed one', () => {
    const of = (...roles: PrRole[]) => sectionOf(pr({ roles }));
    expect([of('author'), of('author', 'reviewer'), of('assignee', 'reviewer'), of('reviewer'), of('assignee'), of()]).toEqual(['mine', 'mine', 'review', 'review', 'mine', 'followed']);
    expect(sectionOf({ ...pr(), roles: undefined })).toBe('followed');
  });
});

describe('the fact a request shows', () => {
  /** The lines of the spec's table, in its order: what makes each true, and its fact. */
  type Line = [string, Partial<PullRequest>, PrFact];
  const both: Line[] = [
    ['draft', { state: 'draft', mergeable: false }, { kind: 'draft' }],
    ['conflict', { conflict: true, mergeable: false }, { kind: 'conflict' }],
    ['failed', { pipeline: 'fail', failed: { job: 'unit' } }, { kind: 'failed', job: 'unit', infra: false }],
    ['changes', { changesBy: ['lea'], mergeable: false }, { kind: 'changes', by: ['lea'] }],
    ['threads', { openThreads: 2 }, { kind: 'threads', count: 2 }],
    ['running', { pipeline: 'run' }, { kind: 'running' }]
  ];
  const mine: Line[] = [...both,
    ['approvals', missing, { kind: 'approvals', given: 1, required: 2, noReviewer: false }],
    ['blocked', { blocked: 'need_rebase', mergeable: false }, { kind: 'blocked', reason: 'need_rebase' }],
    ['ready', {}, { kind: 'ready' }]];
  const review: Line[] = [...both,
    ['approved by me', { approvedBy: ['ana'] }, { kind: 'approvedByMe' }],
    ['not approved by me', {}, { kind: 'notApprovedByMe' }]];
  for (const [section, role, lines] of [['mine', 'author', mine], ['review', 'reviewer', review]] as const) {
    for (const [name, extra, fact] of lines) it(`${section}: ${name}`, () => expect(prFact(pr({ roles: [role], ...extra }))).toEqual(fact));
    for (const [i, [name, extra, fact]] of lines.entries()) {
      const next = lines[i + 1];
      if (next) it(`${section}: ${name} comes before ${next[0]}`, () => expect(prFact(pr({ roles: [role], ...next[1], ...extra }))).toEqual(fact));
    }
  }

  it('an agent, then its texts, come before everything a request says of itself; a merged or closed one says only that', () => {
    const draft = pr({ state: 'draft' });
    expect(prFact(draft, { agent: 'Pim', texts: 2 })).toEqual({ kind: 'agent', name: 'Pim' });
    expect(prFact(draft, { texts: 2 })).toEqual({ kind: 'texts', count: 2 });
    expect(prFact(draft, { texts: 0 })).toEqual({ kind: 'draft' });
    expect(prFact(pr({ state: 'merged', pipeline: 'fail' }), { agent: 'Pim' })).toEqual({ kind: 'merged' });
    expect(prFact(pr({ state: 'closed' }))).toEqual({ kind: 'closed' });
  });

  it('a failure without a known job, or that is not the code\'s, says so; a waiting pipeline is a running one; a skipped one is not ready', () => {
    expect(prFact(pr({ pipeline: 'fail' }))).toEqual({ kind: 'failed', infra: false });
    expect(prFact(pr({ pipeline: 'fail', failed: { job: 'install', infra: true } }))).toEqual({ kind: 'failed', job: 'install', infra: true });
    expect(prFact(pr({ pipeline: 'wait' }))).toEqual({ kind: 'running' });
    expect(prFact(pr({ pipeline: 'skip' }))).toEqual({ kind: 'blocked', reason: 'pipeline_skip' });
    expect(prFact(pr({ pipeline: 'none' }))).toEqual({ kind: 'ready' });
  });

  it('nobody asked and nobody approved is told; nothing demanded is ready', () => {
    expect(prFact(pr({ approvals: { given: 0, required: 1 }, approvedBy: [], mergeable: false }))).toEqual({ kind: 'approvals', given: 0, required: 1, noReviewer: true });
    expect(prFact(pr({ approvals: { given: 0, required: 0 }, approvedBy: [] }))).toEqual({ kind: 'ready' });
  });

  it('GitHub gives no number: a request it does not let merge for want of a review misses one more', () => {
    expect(prFact(pr({ approvals: { given: 0 }, approvedBy: [], reviewers: ['sam'], mergeable: false }))).toEqual({ kind: 'approvals', given: 0, required: 1, noReviewer: false });
  });

  it('changes asked by someone the forge does not name are still told', () => {
    expect(prFact(pr({ approvals: { given: 1, required: 1 }, changesBy: undefined, mergeable: false }))).toEqual({ kind: 'changes', by: [] });
  });

  it('a request of a daemon older than these fields has a fact too', () => {
    const { author: _a, me: _m, conflict: _c, approvedBy: _b, changesBy: _h, reviewers: _r, ...old } = pr({ approvals: { given: 0 }, mergeable: false });
    // It does not say who was asked, so nothing is told of it.
    expect(prFact(old)).toEqual({ kind: 'approvals', given: 0, required: 1, noReviewer: false });
    expect(prFact({ ...old, roles: ['reviewer'] })).toEqual({ kind: 'notApprovedByMe' });
  });
});

describe('an active request', () => {
  const at = (ago: number) => new Date(NOW - ago).toISOString();
  it('moved less than seven days ago', () => {
    expect(ACTIVE_DAYS).toBe(7);
    expect(isActive(pr({ updatedAt: at(7 * DAY - 60_000) }), NOW)).toBe(true);
    expect(isActive(pr({ updatedAt: at(7 * DAY) }), NOW)).toBe(false);
  });
  it('is hidden until it moves again', () => {
    const p = pr({ updatedAt: at(DAY) });
    expect(isActive(p, NOW, p.updatedAt)).toBe(false);
    expect(isActive({ ...p, updatedAt: at(60_000) }, NOW, p.updatedAt)).toBe(true);
    // The same date written without its milliseconds is not a movement.
    expect(isActive(p, NOW, p.updatedAt.replace('.000Z', 'Z'))).toBe(false);
  });
});
