import { describe, expect, it } from 'vitest';
import { FORGE_BODY_MAX, ForgeActSchema, ForgeDeskMessageSchema, ForgeTextSetSchema, PhoneClientMessageSchema, PrTextSchema, parseClientMessage, parseServerMessage, type PrText } from '../src/index.js';

const HEAD = 'a'.repeat(40), KEY = 'https://gitlab.example/acme/shop/-/merge_requests/41';
const text = (extra: Partial<PrText> = {}): PrText => ({ id: 't1', at: { kind: 'line', path: 'src/a.ts', line: 12, side: 'new', otherLine: 10, from: 'src/old.ts', code: ' x' }, body: 'Why?', headSha: HEAD, by: 'owner', state: 'kept', ...extra });
const act = (action: unknown) => ({ type: 'forge.act', requestId: 'r1', prId: 'gitlab.example/acme/shop#41', action });

describe('the texts of a review (spec 2026-12-31-mr-pr, §6)', () => {
  it('travel on the desk; one a front does not know is left out, not the desk', () => {
    const m = parseServerMessage({ type: 'forge.desk', hidden: {}, seen: {}, texts: { [KEY]: [text(), { ...text(), id: 't2', state: 'queued' }, { ...text(), id: 't3', at: { kind: 'image' } }] } });
    expect(m.type === 'forge.desk' && m.texts).toEqual({ [KEY]: [text()] });
  });
  it('are absent from an older daemon', () => {
    expect(ForgeDeskMessageSchema.parse({ type: 'forge.desk', hidden: {}, seen: {} })).not.toHaveProperty('texts');
  });
  it('are saved while typed: an empty one may be proposed or dropped, never kept', () => {
    const set = (t: Record<string, unknown>) => ForgeTextSetSchema.safeParse({ type: 'forge.text.set', requestId: 'r', key: KEY, text: { at: { kind: 'general' }, headSha: HEAD, ...t } }).success;
    expect(set({ body: '', state: 'proposed' })).toBe(true);
    expect(set({ id: 't1', body: '', state: 'dropped' })).toBe(true);
    expect(set({ body: ' \n', state: 'kept' })).toBe(false);
    expect(set({ body: 'ok', state: 'kept' })).toBe(true);
    expect(set({ body: 'x'.repeat(FORGE_BODY_MAX + 1), state: 'kept' })).toBe(false);
    expect(set({ body: 'ok', state: 'sent' })).toBe(false);
  });
  it('a line is counted from one, and a reply names its thread', () => {
    expect(PrTextSchema.safeParse(text({ at: { kind: 'line', path: 'a', line: 0, side: 'new' } })).success).toBe(false);
    expect(PrTextSchema.safeParse(text({ at: { kind: 'reply', threadId: '' } })).success).toBe(false);
  });
});

describe('publishing and asking reviewers', () => {
  it('names the texts, the verdict and the head seen', () => {
    expect(parseClientMessage(act({ kind: 'publish', verdict: 'approve', texts: [], headSha: HEAD })).type).toBe('forge.act');
    expect(ForgeActSchema.safeParse(act({ kind: 'publish', verdict: 'merge', texts: [], headSha: HEAD })).success).toBe(false);
    expect(ForgeActSchema.safeParse(act({ kind: 'publish', verdict: 'comment', texts: ['t1'] })).success).toBe(false);
    expect(ForgeActSchema.safeParse(act({ kind: 'askReviewers', add: ['pim'], message: 'Can you look?' })).success).toBe(true);
    expect(ForgeActSchema.safeParse(act({ kind: 'askReviewers', add: [] })).success).toBe(false);
  });
  it('stay out of the phone, which keeps its five actions', () => {
    const phone = (action: unknown) => PhoneClientMessageSchema.safeParse({ type: 'forge.act', op: '018f0c1e-7b7a-7c1e-8a55-1234567890ab', prId: 'p', action }).success;
    expect(phone({ kind: 'comment', body: 'ok' })).toBe(true);
    expect(phone({ kind: 'publish', verdict: 'comment', texts: ['t1'], headSha: HEAD })).toBe(false);
    expect(phone({ kind: 'askReviewers', add: ['pim'] })).toBe(false);
  });
  it('answers with the people, and says when only the verdict failed', () => {
    const r = parseServerMessage({ type: 'forge.reviewers.reply', requestId: 'r', ok: true, people: [{ login: 'pim', name: 'Pim', knows: true }] });
    expect(r.type === 'forge.reviewers.reply' && r.people?.[0]?.knows).toBe(true);
    expect(parseServerMessage({ type: 'forge.act.reply', requestId: 'r', ok: false, code: 'verdict_failed', message: 'no' }).type).toBe('forge.act.reply');
    expect(parseClientMessage({ type: 'forge.reviewers', requestId: 'r', prId: 'p', query: 'pi' }).type).toBe('forge.reviewers');
  });
});

describe('a request handed to an agent (§7)', () => {
  const mandate = { key: KEY, kind: 'fix', state: 'working', startedAt: '2026-12-31T10:00:00.000Z', session: 's1', tool: 'claude', name: 'Lou', threads: ['d1'], followUp: false };
  it('comes with the desk; one a front cannot read is left out, a remark\'s unknown level alone is forgotten', () => {
    const m = parseServerMessage({ type: 'forge.desk', hidden: {}, seen: {}, mandates: [mandate, { ...mandate, state: 'paused' }], texts: { [KEY]: [{ ...text(), level: 'urgent', note: 'moved' }] } });
    expect(m.type === 'forge.desk' && m.mandates).toEqual([mandate]);
    expect(m.type === 'forge.desk' && m.texts![KEY]).toEqual([{ ...text(), note: 'moved' }]);
  });
  it('is asked with an agent, and is not something the phone can do', () => {
    const ask = { type: 'forge.delegate', requestId: 'r', prId: 'p', kind: 'review', threads: [], followUp: false, mergeAfter: false, prompt: 'Read it' };
    expect(parseClientMessage({ ...ask, launch: { tool: 'claude' } }).type).toBe('forge.delegate');
    expect(() => parseClientMessage({ ...ask, launch: { tool: 'other' } })).toThrow();
    expect(PhoneClientMessageSchema.safeParse({ ...ask, op: '018f0c1e-7b7a-7c1e-8a55-1234567890ab' }).success).toBe(false);
  });
  it('how a merge asked for ahead ended: one of a kind to come is left out, not the whole message; an older daemon sends none', () => {
    const merge = { id: 'merge:1', key: KEY, prId: 'gitlab.example/acme/shop#41', forge: 'gitlab', ref: '!41', outcome: 'cancelled', reason: 'commented', who: 'Lea', at: '2026-12-31T10:00:00.000Z' };
    const m = parseServerMessage({ type: 'operator.state', notices: [], merges: [merge, { ...merge, outcome: 'queued' }, { ...merge, reason: 'to come' }] });
    expect(m.type === 'operator.state' && m.merges).toEqual([merge, { ...merge, reason: 'to come' }]);
    expect(parseServerMessage({ type: 'operator.state', notices: [] })).toEqual({ type: 'operator.state', notices: [] });
    expect(parseClientMessage({ type: 'forge.mandate.set', requestId: 'r', key: KEY, seen: 'merge:1' })).toMatchObject({ seen: 'merge:1' });
    expect(parseClientMessage({ type: 'forge.mandate.set', requestId: 'r', key: KEY, mergeAfter: null })).toMatchObject({ mergeAfter: null });
  });
});
