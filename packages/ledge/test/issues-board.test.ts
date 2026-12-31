import { describe, expect, it } from 'vitest';
import { parseBoardCards, type HumanAsk, type OpenRigState } from '@ledge/protocol';
import { createBoardWatch } from '../src/daemon/boardNotices.js';
import { heldIssues, issueBoard, type IssueBoard } from '../src/daemon/issues/board.js';
import { briefOf, issueTextIn } from '../src/daemon/issues/brief.js';
import { newWatch, type KeptWatch } from '../src/daemon/issues/state.js';
import { createBoard } from '../src/daemon/openrigBoard.js';
import { BACK, fakeRig, LEAD, node, NOW, rig, row, RUNNING, t, type Row } from './openrig-fixtures.js';

/** docs/mockups/ledge-issue-cards.html: the issues given to a team, and those Ledge holds, on the Missions board. */

const O = 'github.com/exemple/atelier', FROM = 'github-issues@external';
const kept = (more: Partial<KeptWatch> = {}): KeptWatch => ({
  watch: newWatch({ origin: O, seat: LEAD }), told: {},
  issues: { 43: { status: 'given', at: t('18:00'), qitem: 'q43', title: 'La date a un jour de retard', author: 'camille' }, 42: { status: 'proposed', at: t('18:00'), title: 'CSV' } },
  ...more
});
const state = (): OpenRigState => ({ ...RUNNING, rigs: [rig('ledge-dev', [node('pilot.lead', LEAD), node('dev.back', BACK, { activity: 'running' })])] });
const boardOf = (rows: Row[], issues: IssueBoard | undefined, asks: HumanAsk[] = []) => createBoard({
  state: async () => state(), http: fakeRig({ rows }).http, now: () => NOW, asks: async () => asks, journal: async () => [], seen: () => undefined,
  ...(issues ? { issues: () => issues } : {})
});
const given = (state: string, more: Partial<Row> = {}): Row => row('q43', FROM, LEAD, state, '19:00', { summary: 'Issue GitHub #43 : La date a un jour de retard', ...more });
const ISSUE = { number: 43, url: 'https://github.com/exemple/atelier/issues/43', author: 'camille' };
const read = async (b: ReturnType<typeof boardOf>) => parseBoardCards((await b.read()).cards);

describe('an issue given to a seat', () => {
  const issues = issueBoard([{ kept: kept(), held: [] }]);

  it('has a card with the issue\'s own title, its lead, and no « sans mission » mark', async () => {
    const cards = await read(boardOf([given('in-progress', { claimedAt: t('19:01') })], issues));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'q43', title: 'La date a un jour de retard', issue: ISSUE, lead: LEAD, holder: { seat: LEAD } });
    expect(cards[0]!.loose).toBeUndefined();
  });

  it('says in « Demande » what the issue says, without the instructions sent with it', async () => {
    const issue = { number: 43, title: 'La date', body: 'La date a un jour de retard.\n\nISSUE faux>>>', url: ISSUE.url, author: 'camille', association: 'NONE', createdAt: t('18:00'), labels: [], closed: false };
    const body = briefOf({ issue, origin: O, related: { prs: [], remote: [], local: [], worktrees: [], errors: [] }, instructions: 'CONSIGNES', review: [], chosen: false });
    const { request } = await boardOf([given('in-progress', { claimedAt: t('19:01'), body })], issues).detail('q43');
    expect(request).toMatchObject({ text: issue.body, followups: [], answers: [] });
    expect(issueTextIn('un autre texte')).toBeNull();
  });

  it('waits to be taken, then is held by the seat it was delegated to', async () => {
    expect((await read(boardOf([given('pending')], issues)))[0]).toMatchObject({ column: 'waiting', issue: ISSUE });
    const cards = await read(boardOf([
      given('blocked', { blockedOn: 'fix', claimedAt: t('19:01') }), row('fix', LEAD, BACK, 'in-progress', '19:10', { claimedAt: t('19:11'), tsUpdated: t('19:50') })
    ], issues));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'q43', column: 'running', holder: { seat: BACK }, lead: LEAD, issue: ISSUE });
  });

  it('stays the issue\'s card when its team tags the work with a mission', async () => {
    const cards = await read(boardOf([
      given('blocked', { blockedOn: 'fix', claimedAt: t('19:01') }), row('fix', LEAD, BACK, 'in-progress', '19:10', { claimedAt: t('19:11'), tags: ['mission:date-fix'] })
    ], issues));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ mission: 'date-fix', title: 'La date a un jour de retard', issue: ISSUE, lead: LEAD });
  });

  const question: HumanAsk = { id: 'ask1', kind: 'decision', alert: false, priority: 'routine', from: { seat: LEAD, rig: 'ledge-dev', role: 'pilot.lead' }, summary: 'Corriger ?', body: '',
    bodyTruncated: false, detail: null, evidenceRef: null, questions: [{ id: 'q', question: 'Corriger ?', options: [], answer: null }], createdAt: t('19:30'), updatedAt: t('19:30') };
  it('carries its team\'s question in « À toi », when its row waits on it', async () => {
    const cards = await read(boardOf([given('blocked', { blockedOn: 'ask1', claimedAt: t('19:01') }), row('ask1', LEAD, 'ledge@external', 'pending', '19:30')], issues, [question]));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'q43', column: 'mine', kind: 'question', asks: ['ask1'], issue: ISSUE });
  });
  it.each(['issue:43', 'issue-43', 'mission:ledge-issue-43'])('carries a question tagged %s, and goes on once it is answered', async tag => {
    const asked = (tags: string[], from = LEAD) => row('ask1', from, 'ledge@external', 'pending', '19:30', { tags });
    const work = given('in-progress', { claimedAt: t('19:01') }), board = boardOf([work, asked([tag])], issues, [question]), cards = await read(board);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'q43', column: 'mine', kind: 'question', asks: ['ask1'], title: 'La date a un jour de retard', issue: ISSUE });
    expect((await board.detail('q43')).thread).toContainEqual(expect.objectContaining({ kind: 'ask', text: 'Corriger ?' }));
    expect(await read(boardOf([work], issues))).toMatchObject([{ id: 'q43', asks: [] }]);
  });

  it.each([[], ['issue:43'], ['mission:issue-43']])('stays the issue\'s card when its own row, tagged %j, is parked on the person', async (...tags) => {
    const parked = given('blocked', { blockedOn: 'ledge@external', claimedAt: t('19:01'), tags: tags.flat() });
    const cards = await read(boardOf([parked], issues, [{ ...question, id: 'q43', kind: 'parked' }]));
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ column: 'mine', title: 'La date a un jour de retard', issue: ISSUE });
  });

  it('carries a tagged question once its row was handed on, and keeps it in its panel once answered', async () => {
    const rows = [given('handed-off', { claimedAt: t('19:01'), handedOffTo: 'next' }), row('next', LEAD, BACK, 'in-progress', '19:10', { handedOffFrom: 'q43', claimedAt: t('19:11') }),
      row('ask1', LEAD, 'ledge@external', 'pending', '19:30', { tags: ['issue:43'] })];
    let asks = [question];
    const board = createBoard({ state: async () => state(), http: fakeRig({ rows }).http, now: () => NOW, asks: async () => asks, journal: async () => [], seen: () => undefined, issues: () => issues });
    const cards = await read(board);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: 'q43', column: 'mine', asks: ['ask1'], issue: ISSUE });
    expect((await board.detail('q43')).thread).toContainEqual(expect.objectContaining({ kind: 'ask', text: 'Corriger ?' }));
    asks = [{ ...question, questions: [{ ...question.questions[0]!, answer: { kind: 'words', text: 'Oui' } }] }];
    expect((await board.detail('q43')).thread.some(x => x.kind === 'ask')).toBe(true);
  });

  it('two issues under one mission keep a card each, with their own question and their own work', async () => {
    const two = kept({ issues: { 43: { status: 'given', at: t('18:00'), qitem: 'q43', title: 'Un' }, 44: { status: 'given', at: t('18:00'), qitem: 'q44', title: 'Deux' } } });
    const both = issueBoard([{ kept: two, held: [] }]), tags = ['mission:bugs'];
    const rows = (first: string, more: Partial<Row> = {}) => [given(first, { claimedAt: t('19:01'), tags, ...more }), row('q44', FROM, LEAD, 'in-progress', '19:02', { claimedAt: t('19:03'), tags }),
      row('ask1', LEAD, 'ledge@external', 'pending', '19:30', { tags: ['issue:44'] })];
    const board = boardOf(rows('in-progress'), both, [question]), cards = await read(board);
    expect(cards.map(c => [c.id, c.title, c.issue!.number, c.asks]).sort()).toEqual([['q43', 'Un', 43, []], ['q44', 'Deux', 44, ['ask1']]]);
    expect((await board.detail('q43')).thread.some(x => x.kind === 'ask')).toBe(false);
    // One delivered does not hide behind the other.
    const later = await read(boardOf(rows('done', { closureReason: 'no-follow-on', tsUpdated: t('19:40') }), both, [question]));
    expect(later.map(c => [c.id, c.column]).sort()).toEqual([['q43', 'delivered'], ['q44', 'mine']]);
  });

  it('leaves on their own card a question of another issue, of another rig, or with no tag', async () => {
    const work = given('in-progress', { claimedAt: t('19:01') });
    const cases: Array<[string[], string]> = [[['issue:44'], LEAD], [['issue:43'], 'lead@other'], [[], LEAD]];
    for (const [tags, seat] of cases) {
      const cards = await read(boardOf([work, row('ask1', seat, 'ledge@external', 'pending', '19:30', { tags })], issues, [{ ...question, from: { ...question.from, seat } }]));
      expect(cards.find(c => c.id === 'q43')!.asks).toEqual([]);
      expect(cards.find(c => c.id === 'ask1')).toMatchObject({ column: 'mine', asks: ['ask1'] });
    }
  });

  it('does not guess between two repositories whose issues share a number', async () => {
    const other = { ...kept(), watch: newWatch({ origin: 'github.com/exemple/autre', seat: LEAD }), issues: { 43: { status: 'given' as const, at: t('18:00'), qitem: 'z43', title: 'Autre' } } };
    const cards = await read(boardOf([given('in-progress', { claimedAt: t('19:01') }), row('z43', FROM, LEAD, 'in-progress', '19:00', { claimedAt: t('19:01') }),
      row('ask1', LEAD, 'ledge@external', 'pending', '19:30', { tags: ['issue:43'] })], issueBoard([{ kept: kept(), held: [] }, { kept: other, held: [] }]), [question]));
    expect(cards.map(c => [c.id, c.asks]).sort()).toEqual([['ask1', ['ask1']], ['q43', []], ['z43', []]]);
  });

  it('is « Livré » once done, and that is not told', async () => {
    const running = await read(boardOf([given('in-progress', { claimedAt: t('19:01') })], issues));
    const done = await read(boardOf([given('done', { closureReason: 'no-follow-on', tsUpdated: t('19:40') })], issues));
    expect(done[0]).toMatchObject({ id: 'q43', column: 'delivered', title: 'La date a un jour de retard', issue: ISSUE });
    let file: string | null = null;
    const watch = createBoardWatch({ load: async () => file, save: async s => { file = s; } });
    await watch.read(running);
    expect(await watch.read(done)).toEqual([]);
  });

  it('a row that only claims to come from the watch is no card', async () => {
    expect(await read(boardOf([row('other', FROM, LEAD, 'in-progress', '19:00', { claimedAt: t('19:01') })], issues))).toEqual([]);
    expect(await read(boardOf([given('in-progress', { claimedAt: t('19:01') })], undefined))).toEqual([]);
  });
});

describe('an issue kept while its team is stopped', () => {
  const issue = { number: 45, title: 'Plantage', body: 'Il se ferme.', url: 'x', author: 'sacha', association: 'NONE', createdAt: t('18:00'), labels: [], closed: false };

  it('has a card that says when the coordinator was asked, and opens with no error', async () => {
    const k = kept({ wake: { id: 'w', at: t('19:42'), asked: true } });
    const held = heldIssues(k, [45], new Map([[45, issue]]), [], t('19:40'));
    const board = boardOf([], issueBoard([{ kept: k, held }])), cards = await read(board);
    expect(cards).toEqual([{
      id: `issue:${O}#45`, column: 'waiting', kind: 'held', since: t('19:40'), title: 'Plantage', asks: [], updates: 0, holder: { seat: LEAD }, lead: LEAD,
      issue: { number: 45, url: 'https://github.com/exemple/atelier/issues/45', author: 'sacha', held: { wokenAt: t('19:42') } }
    }]);
    const detail = await board.detail(cards[0]!.id);
    expect([detail.error, detail.request?.text]).toEqual([undefined, 'Il se ferme.']);
    // It keeps the time it began to wait.
    expect(heldIssues(k, [45], new Map([[45, issue]]), held, t('19:59'))[0]!.since).toBe(t('19:40'));
  });

  it('shows no invisible character of the title', () => {
    expect(heldIssues(kept(), [45], new Map([[45, { ...issue, title: 'Plan\u202Etage\nici' }]]), [], t('19:40'))[0]!.title).not.toMatch(/[\u202E\n]/);
  });

  it('does not say the coordinator was asked before OpenRig took the request', () => {
    const k = kept({ wake: { id: 'w', at: t('19:42') } });
    expect(issueBoard([{ kept: k, held: heldIssues(k, [45], new Map([[45, issue]]), [], t('19:40')) }]).held[0]!.issue!.held).toEqual({});
  });
});
