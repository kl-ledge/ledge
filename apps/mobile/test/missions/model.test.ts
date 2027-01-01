import { describe, expect, it } from 'vitest';
import type { BoardCard, HumanAsk } from '@ledge/protocol';
import type { Op } from '../../src/state/operations';
import { afterAnswers, boardColumns, cardMoved, countedSessions, isLate, looseAsks, mineCount, newsOf, offerOf, openQuestions, partialOf, recipientsOf, settledAs, seatLabels, sessionOfAddress, taskGroups, toneOf } from '../../src/missions/model';
import { session } from '../model/fixtures';

const at = (hhmm: string) => `2026-10-20T${hhmm}:00.000Z`;
const card = (id: string, x: Partial<BoardCard> = {}): BoardCard => ({ id, column: 'mine', kind: 'question', since: at('08:00'), title: id, asks: [], updates: 0, ...x });
const ask = (id: string, x: Partial<HumanAsk> = {}): HumanAsk => ({
  id, kind: 'decision', alert: false, priority: 'routine', from: { seat: 'dev-front@boutique', rig: 'boutique', role: null }, summary: id, body: '', bodyTruncated: false, detail: null, evidenceRef: null,
  questions: [{ id: 'q1', question: 'On garde ?', options: [{ id: 'a', label: 'Oui, on garde', recommended: true }], answer: null }], createdAt: at('08:00'), updatedAt: at('08:00'), ...x
});
const answered = (id: string, rig: Op['rig'], questionId = 'q1'): Record<string, Op> => ({
  [`op-${id}-${questionId}`]: { op: `op-${id}-${questionId}`, at: at('08:05'), phase: 'applied', message: { type: 'openrig.answer', op: 'x', qitemId: id, answer: { kind: 'choice', questionId, optionId: 'a' } }, rig } as unknown as Op
});
const ok = (outcome: string) => ({ ok: true, outcome }) as unknown as Op['rig'];

describe('the board', () => {
  it('puts the most urgent of « À toi » first, then a permission, then the oldest; the delivered, the latest first', () => {
    const cards = [card('old', { since: at('06:00') }), card('perm', { kind: 'permission', since: at('07:00') }), card('urgent', { asks: ['u'] }),
      card('d1', { column: 'delivered', since: at('05:00') }), card('d2', { column: 'delivered', since: at('06:00') }), card('w2', { column: 'waiting' }), card('w1', { column: 'waiting', since: at('07:00') })];
    const b = boardColumns(cards, [ask('u', { priority: 'urgent' })]);
    expect(b.mine.map(c => c.id)).toEqual(['urgent', 'perm', 'old']);
    expect(b.delivered.map(c => c.id)).toEqual(['d2', 'd1']);
    expect(b.waiting.map(c => c.id)).toEqual(['w1', 'w2']);
  });

  it('keeps in sight an ask that no card of « À toi » carries, and counts it but for a piece of news', () => {
    const cards = [card('c', { asks: ['in'] }), card('w', { column: 'waiting', asks: ['elsewhere'] })];
    const asks = [ask('in'), ask('elsewhere'), ask('news', { kind: 'update' })];
    expect(looseAsks(asks, cards).map(a => a.id)).toEqual(['elsewhere', 'news']);
    expect(mineCount(cards, asks)).toBe(2);
  });

  it('moves a card to « En attente » once its last ask is answered from here, and not before', () => {
    const c = card('c', { asks: ['a', 'b'] }), asks = [ask('a'), ask('b')];
    expect(afterAnswers(c, asks, answered('a', ok('recorded')))).toBe(c);
    expect(afterAnswers(c, asks, answered('a', ok('answered')))).toMatchObject({ column: 'mine', asks: ['b'] });
    expect(afterAnswers(c, asks, { ...answered('a', ok('answered')), ...answered('b', ok('answered')) })).toMatchObject({ column: 'waiting', sent: { seat: 'dev-front@boutique', what: 'answered' } });
  });

  it('says settled elsewhere, never « sent », of an ask someone else answered first', () => {
    const c = card('c', { column: 'mine', asks: ['a'] }), asks = [ask('a')];
    const closed = { ok: false, error: 'closed' } as never;
    for (const end of [ok('already'), closed]) {
      expect(settledAs('a', answered('a', end))).toBe('already');
      expect(afterAnswers(c, asks, answered('a', end))).toMatchObject({ column: 'waiting', settled: true });
      expect(afterAnswers(c, asks, answered('a', end)).sent).toBeUndefined();
    }
    expect(settledAs('a', answered('a', ok('answered')))).toBe('sent');
    expect(settledAs('a', answered('a', ok('recorded')))).toBeNull();
  });
  it('colours a card that is stopped, and a request nobody took for five minutes', () => {
    const late = card('l', { column: 'waiting', kind: 'unclaimed', lead: 'a@r', holder: { seat: 'b@r' } });
    const now = Date.parse(at('08:05'));
    expect([isLate(late, now), isLate(late, now - 1), isLate({ ...late, sent: { at: at('08:01'), seat: 'b@r', what: 'woken' } }, now)]).toEqual([true, false, false]);
    expect([toneOf(late, now), toneOf(card('b', { column: 'waiting', kind: 'blocked' }), now), toneOf(card('h', { column: 'waiting', kind: 'held' }), now)]).toEqual(['stuck', 'stuck', 'waiting']);
  });

  it('reads a detail again when its card says more, not when its news was seen or its agent moves', () => {
    const c = card('c', { updates: 2, holder: { seat: 'a@r', activity: 'working' } });
    expect(cardMoved(c, { ...c, updates: 0 })).toBe(false);
    expect(cardMoved(c, { ...c, holder: { seat: 'a@r' } })).toBe(false);
    expect(cardMoved(c, { ...c, updates: 3 })).toBe(true);
    expect(cardMoved(c, { ...c, kind: 'permission' })).toBe(true);
  });
});

describe('who the person may write to', () => {
  it('is every agent the card shows, but one stopped on a permission, and never the person', () => {
    const c = card('c', { holder: { seat: 'front@r' }, lead: 'lead@r' });
    const busy = session('s', { pending: { key: 'k', kind: 'permission', text: 'x', source: 'hook', risk: 'low', riskReason: 'question' } } as never);
    const seats = [{ seat: 'former@r' }, { seat: 'ledge@external' }, { seat: 'front@r' }];
    expect(recipientsOf(c, seats, [], [], () => undefined)).toEqual(['front@r', 'lead@r', 'former@r']);
    expect(recipientsOf(c, seats, [], [], s => (s === 'front@r' ? busy : undefined))).toEqual(['lead@r', 'former@r']);
  });
  it('tells apart two seats of the same name, and calls the coordinator Ledge', () => {
    const label = seatLabels(['dev@a', 'dev@b', 'lead@a', 'coord-agent@ledge']);
    expect(['dev@a', 'lead@a', 'coord-agent@ledge'].map(label)).toEqual(['dev@a', 'lead', 'Ledge']);
  });
  it('finds a seat\'s session by its rig and its role', () => {
    const s = session('s1', { rig: { name: 'boutique', role: 'dev.front' } });
    expect(sessionOfAddress([s], 'dev-front@boutique')).toBe(s);
    expect(sessionOfAddress([s], 'dev-front@autre')).toBeUndefined();
  });
});

describe('what an ask offers', () => {
  const perm = (options: [string, string][], body: string, x: Partial<HumanAsk> = {}) => ask('p', { body, questions: [{ id: 'permission', question: 'Allow?', answer: null, options: options.map(([id, label]) => ({ id, label, recommended: false })) }], ...x });
  const all: [string, string][] = [['allow_always', 'Always allow'], ['allow_once', 'Allow once'], ['deny', 'Deny']];
  const offer = (a: HumanAsk, partial = false) => offerOf(a, a.questions[0], partial);
  it('a permission: once or refused, never for good, and no words', () => {
    const o = offer(perm(all, '**The exact action:**\n```\npnpm test\n```\n'));
    expect(o).toMatchObject({ action: 'pnpm test', words: false });
    expect(o.choices.map(c => c.as)).toEqual(['allow', 'refuse']);
    expect(o.choices.map(c => c.id)).toEqual(['allow_once', 'deny']);
  });
  it('a command that cannot be read whole is not allowed here', () => {
    expect(offer(perm(all, '**The exact action:**\n```\ncurl [REDACTED]\n```\n'))).toMatchObject({ note: 'unknown', choices: [] });
    expect(offer(perm(all, '**The exact action:**\n```\npnpm test\n```\n', { bodyTruncated: true }))).toMatchObject({ note: 'unknown', choices: [] });
  });
  it('a command its session says is more than its text is not allowed here, nor one an older PC says nothing of', () => {
    const p = (x: object) => session('s', { pending: { key: 'k', kind: 'permission', text: 'pnpm test', tool: 'Bash', source: 'hook', risk: 'low', riskReason: 'question', ...x } } as never);
    expect(partialOf(p({}))).toBe(true);
    expect(partialOf(p({ text: 'pnpm te…' }))).toBe(true);
    expect(partialOf(p({ whole: true }))).toBe(false);
    expect(partialOf(p({ tool: 'Edit' }))).toBe(false);
    expect(partialOf(undefined)).toBe(false);
    expect(offer(perm(all, '**The exact action:**\n```\npnpm test\n```\n'), true)).toMatchObject({ note: 'unknown', choices: [] });
  });
  it('a command its agent only described may be refused, never allowed', () => {
    expect(offer(perm(all, 'dev-front\'s agent asks permission for one tool call.\n\n- **Tool call:** Nettoyer le dossier, as the agent described it.\n'))).toMatchObject({ action: 'Nettoyer le dossier', note: 'runner', choices: [{ id: 'deny', as: 'refuse' }], words: false });
  });
  it('a permission its agent wrote: its own choices, none for good', () => {
    // Its session knows of more than its words say.
    expect(offer(perm([['a', 'Publie']], 'Je publie ?'), true)).toMatchObject({ note: 'unknown', choices: [] });
    expect(offer(perm([['a', 'Publie'], ['b', 'Toujours publier']], 'Je publie ?'))).toMatchObject({ note: 'written', choices: [{ id: 'a', label: 'Publie' }] });
  });
  it('asks what is left of several questions, the one just given left out', () => {
    const q = (id: string, answer: HumanAsk['questions'][number]['answer'] = null) => ({ id, question: id, options: [{ id: 'a', label: 'A', recommended: false }], answer });
    const a = ask('m', { questions: [q('q1', { kind: 'option', id: 'a' } as never), q('q2'), q('q3')] });
    expect(openQuestions(a, {}).map(x => x.id)).toEqual(['q2', 'q3']);
    expect(openQuestions(a, answered('m', ok('recorded'), 'q2')).map(x => x.id)).toEqual(['q3']);
  });
});

describe('the detail', () => {
  it('mixes the reports with what was said, the latest first, a report not said twice', () => {
    const n = newsOf({
      reports: [{ id: 'r', at: at('09:00'), by: 'a@r', title: 'Prêt', text: 'x' }],
      thread: [{ at: at('08:00'), by: 'a@r', text: 'Je commence', kind: 'note' }, { at: at('09:00'), by: 'a@r', text: 'Prêt', kind: 'note' }, { at: at('09:30'), by: 'b@r', text: 'Je relis', kind: 'note' }]
    });
    expect(n.map(x => (x.kind === 'report' ? x.report.title : x.event.text))).toEqual(['Je relis', 'Prêt', 'Je commence']);
  });
  it('groups the tasks, those that ended apart, the latest first', () => {
    const t = (id: string, state: 'mine' | 'running' | 'waiting' | 'done' | 'canceled', h: string) => ({ id, title: id, seat: 'a@r', state, at: at(h) });
    const g = taskGroups([t('1', 'done', '06:00'), t('2', 'running', '07:00'), t('3', 'canceled', '08:00'), t('4', 'mine', '07:00')]);
    expect(g.open.map(x => x.state)).toEqual(['mine', 'running']);
    expect(g.ended.map(x => x.id)).toEqual(['3', '1']);
  });
});

describe('what OpenRig counts beside the agents', () => {
  const seat = (kind: string) => session('s1', { rig: { name: 'boutique', role: 'dev.front' }, pending: { key: 'k', kind, text: 'x', source: 'hook', risk: 'low', riskReason: 'question' } } as never);
  const count = (c: Parameters<typeof card>[1], kind = 'permission') => [...countedSessions([card('c', c)], [], new Map([['s1', seat(kind)]]))];
  it('is the session whose permission is a card of « À toi », and nothing else of it', () => {
    expect(count({ column: 'mine', kind: 'permission', holder: { seat: 'dev-front@boutique' } })).toEqual(['s1']);
    expect(count({ column: 'mine', kind: 'permission', holder: { seat: 'dev-front@boutique' } }, 'question')).toEqual([]);
    expect(count({ column: 'mine', kind: 'question', holder: { seat: 'dev-front@boutique' } })).toEqual([]);
    expect(count({ column: 'waiting', kind: 'permission', holder: { seat: 'dev-front@boutique' } })).toEqual([]);
  });
});
