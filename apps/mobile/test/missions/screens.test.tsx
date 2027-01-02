// « OpenRig » of a PC that sends its missions: the board, a mission and what it needs, its agents, the teams; and the home without the seats.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HumanAsk, PhoneMissionsBoard, PhoneServerMessage, PhoneSession } from '@ledge/protocol';
import { copy } from '../../src/copy';
import { getAssertion, platformAvailable } from '../../src/link/webauthn';
import { forgetColumn } from '../../src/missions/Board';
import { QUIET_MS } from '../../src/missions/Need';
import { forgetTabs } from '../../src/shell/tabs';
import { answerWork, fakeWork, WORK_SESSIONS, type FakeWork } from '../fakeWork';
import { openrig } from '../model/openrig-fixtures';
import { snapshot } from '../state/helpers';
import { app } from '../screens/app-setup';

vi.mock('../../src/link/webauthn', () => ({ platformAvailable: vi.fn(async () => true), createCredential: vi.fn(), getAssertion: vi.fn() }));
const ASSERTION = { id: 'Y3I', clientDataJSON: 'Y2Rq', authenticatorData: 'YWQ', signature: 'c2ln' };
const M = copy.missions;
const wide = (on: boolean) => { globalThis.matchMedia = ((q: string) => ({ matches: on && !q.includes('pointer'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia; };
beforeEach(() => { vi.mocked(platformAvailable).mockResolvedValue(true); vi.mocked(getAssertion).mockReset(); forgetColumn(); forgetTabs(); });
afterEach(() => { wide(false); localStorage.clear(); });

const FRONT = 'dev-front@boutique', REVIEW = 'relecture@boutique';
const option = (id: string, label: string, recommended = false) => ({ id, label, recommended });
const PAY: HumanAsk = {
  id: 'ask-pay', kind: 'decision', alert: false, priority: 'routine', from: { seat: FRONT, rig: 'boutique', role: null }, summary: 'Deux choix pour le paiement', body: '', bodyTruncated: false, detail: null,
  evidenceRef: null, createdAt: '2026-10-20T07:50:00Z', updatedAt: '2026-10-20T07:50:00Z',
  questions: [
    { id: 'q1', question: 'Montrer les frais avant la carte ?', options: [option('before', 'Avant', true), option('after', 'Après')], answer: null },
    { id: 'q2', question: 'Trois ou quatre fois ?', options: [option('three', 'Trois'), option('four', 'Quatre')], answer: null }
  ]
};
const PERMIT: HumanAsk = { ...PAY, id: 'ask-loose', summary: 'Publier la notice', from: { seat: REVIEW, rig: 'boutique', role: null }, questions: [{ id: 'q', question: 'Publier la notice ?', options: [option('yes', 'Oui', true)], answer: null }] };
const seated = (id: string, seat: string, over: Partial<PhoneSession> = {}): PhoneSession => ({ ...WORK_SESSIONS.find(s => s.id === id)!, rig: { name: 'boutique', role: seat }, ...over }) as PhoneSession;
const SEATED = [seated('w1', 'dev.front'), seated('w2', 'dev.review'), WORK_SESSIONS[2]!];

interface Over { work?: (w: FakeWork) => void; asks?: HumanAsk[]; sessions?: PhoneSession[]; confirm?: boolean; missions?: boolean; rigs?: boolean }
/** The app at `hash` with a PC that answers the missions as the daemon would. */
function open(hash: string, o: Over = {}) {
  const work = fakeWork();
  o.work?.(work);
  const t = app('ready', { hash });
  let done = 0;
  /** The PC's answers to what was sent since the last time. */
  const answer = () => act(() => { for (; done < t.sent.length;) for (const m of answerWork(work, t.sent[done++]!) ?? []) t.deliver(m); });
  const snap = snapshot(o.sessions ?? SEATED, 'PC', undefined, { confirm: o.confirm ?? true }) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  act(() => t.deliver({ ...snap, daemon: { ...snap.daemon, openrig: true, ...(o.rigs ? { rigs: true } : {}), ...(o.missions === false ? {} : { missions: true }) } }));
  act(() => t.deliver({ type: 'openrig.asks', channel: { state: 'ready', person: null, slack: false }, asks: o.asks ?? [PAY] } as PhoneServerMessage));
  answer();
  return { ...t, work, answer };
}
const board = (over: Partial<PhoneMissionsBoard>) => (w: FakeWork) => { w.board = { ...w.board, ...over }; };
const card = (name: RegExp | string) => screen.getByRole('link', { name });
const sign = async (t: ReturnType<typeof open>) => {
  await waitFor(() => expect(t.of('confirm.prepare').length).toBeGreaterThan(0));
  act(() => t.deliver({ type: 'confirm.challenge', purpose: 'rig', challenge: 'Y2g', rpId: 'pc.local', credentialId: 'Y3I', expiresInMs: 60_000 } as PhoneServerMessage));
};

describe('the board', () => {
  it('on a phone, shows the four columns as tabs, « À toi » first with the asks no mission carries', () => {
    open('#/rigs', { asks: [PAY, PERMIT] });
    const tabs = within(screen.getByRole('tablist', { name: M.columnsLabel })).getAllByRole('tab');
    expect(tabs.map(t => t.getAttribute('aria-label'))).toEqual(['À toi, 3 missions', 'En attente, 1 mission', 'En cours, 1 mission', 'Livré, 1 mission']);
    expect(card(/Publier la notice/).getAttribute('href')).toBe('#/ask/ask-loose');
    expect(card(/Paiement en trois fois/).getAttribute('href')).toBe('#/mission/card-pay');
    fireEvent.click(tabs[2]!);
    expect(card(/Panier sur petit écran/)).toHaveTextContent('1 nouvelle');
    fireEvent.keyDown(tabs[2]!, { key: 'ArrowRight' });
    expect(card(/Recherche par couleur/)).toHaveTextContent('Résultat Livré avec ses tests');
    expect(screen.getByRole('link', { name: 'OpenRig, 3 en attente de toi' })).toBeInTheDocument();
  });

  it('on a tablet, shows the four at once, an empty one saying so', () => {
    wide(true);
    open('#/rigs', { work: w => { w.board.cards = (w.board.cards as { column: string }[]).filter(c => c.column !== 'waiting'); } });
    expect(screen.getByRole('region', { name: 'En cours, 1 mission' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'En attente, 0 mission' })).toHaveTextContent(M.empty);
  });

  it('keeps the last missions when OpenRig stops or does not answer, and says when it is not installed', () => {
    const t = open('#/rigs', { rigs: true });
    act(() => t.deliver({ ...t.work.board, openrig: 'unreachable', cards: [] }));
    expect(screen.getByText(M.states.unreachable.title)).toBeInTheDocument();
    expect(card(/Paiement en trois fois/)).toBeInTheDocument();
    act(() => t.deliver({ ...t.work.board, openrig: 'stopped', cards: [] }));
    expect(screen.getByRole('button', { name: copy.rigs.stopped.start })).toBeInTheDocument();
    expect(card(/Paiement en trois fois/)).toBeInTheDocument();
    act(() => t.deliver({ ...t.work.board, openrig: 'absent', cards: [] }));
    expect(screen.getByText(M.states.absent.title)).toBeInTheDocument();
  });

  it('says a partial read, and a card some of which is missing', () => {
    open('#/rigs', { work: w => { board({ partial: true })(w); (w.board.cards as { partial?: boolean }[])[0]!.partial = true; } });
    expect(screen.getByText(M.partial)).toBeInTheDocument();
    expect(card(/Paiement en trois fois/)).toHaveTextContent(M.cut);
  });

  it('keeps today\'s tab for a PC that does not send its missions', () => {
    const t = open('#/rigs', { missions: false });
    expect(t.of('missions.watch')).toHaveLength(0);
    expect(screen.getByRole('region', { name: copy.rigs.requests })).toBeInTheDocument();
  });

  it('sends a new request, and closes once the PC has it', async () => {
    const t = open('#/rigs');
    fireEvent.click(screen.getByRole('button', { name: M.request.open }));
    fireEvent.change(screen.getByLabelText(M.request.field), { target: { value: 'Une page pour les retours' } });
    fireEvent.click(screen.getByRole('button', { name: M.request.send }));
    t.answer();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(t.work.acts[0]).toMatchObject({ type: 'mission.request', text: 'Une page pour les retours' });
    expect(screen.getByText(M.request.sent)).toBeInTheDocument();
  });
});

describe('what a mission needs', () => {
  it('asks its questions one at a time, each signed with the passkey, the next one quiet for a moment', async () => {
    vi.mocked(getAssertion).mockResolvedValue(ASSERTION);
    const t = open('#/mission/card-pay');
    const need = () => screen.getByRole('region', { name: 'Question' });
    expect(need()).toHaveTextContent('Question 1 sur 2');
    await waitFor(() => expect(within(need()).getByRole('button', { name: /Avant/ })).toBeEnabled());
    within(need()).getByRole('button', { name: /Avant/ }).focus();
    fireEvent.click(within(need()).getByRole('button', { name: /Avant/ }));
    await sign(t);
    await waitFor(() => expect(t.of('openrig.answer')).toHaveLength(1));
    const sent = t.of('openrig.answer')[0]!;
    expect(sent).toMatchObject({ qitemId: 'ask-pay', answer: { kind: 'choice', questionId: 'q1', optionId: 'before' }, assertion: ASSERTION });
    act(() => t.deliver({ type: 'openrig.answered', op: sent.op, qitemId: 'ask-pay', ok: true, outcome: 'recorded' } as PhoneServerMessage));
    expect(need()).toHaveTextContent('Trois ou quatre fois ?');
    // The button pressed is gone: the next question is where a screen reader goes on.
    expect(document.activeElement).toBe(screen.getByText('Trois ou quatre fois ?'));
    expect(within(need()).getByRole('button', { name: /Trois/ })).toBeDisabled();
    await waitFor(() => expect(within(need()).getByRole('button', { name: /Trois/ })).toBeEnabled(), { timeout: QUIET_MS + 1500 });
    fireEvent.click(within(need()).getByRole('button', { name: /Trois/ }));
    await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(2));
    await sign(t);
    await waitFor(() => expect(t.of('openrig.answer')).toHaveLength(2));
  });

  it('sends nothing when the device\'s check is dismissed', async () => {
    vi.mocked(getAssertion).mockResolvedValue('cancelled');
    const t = open('#/mission/card-pay');
    await waitFor(() => expect(screen.getByRole('button', { name: /Avant/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Avant/ }));
    await sign(t);
    expect(await screen.findByText(copy.confirm.cancelled)).toBeInTheDocument();
    expect(t.of('openrig.answer')).toHaveLength(0);
  });

  it('cannot be answered from a device that does not confirm', async () => {
    open('#/mission/card-pay', { confirm: false });
    expect(screen.getByRole('button', { name: /Avant/ })).toBeDisabled();
    expect(await screen.findByRole('link', { name: copy.enroll.link })).toBeInTheDocument();
  });

  it('never offers « always » for a permission', async () => {
    const permission: HumanAsk = { ...PAY, questions: [{ id: 'permission', question: 'Lancer `pnpm build` ?', options: [option('once', 'Once'), option('always', 'Always'), option('deny', 'Deny')], answer: null }] };
    open('#/mission/card-pay', { asks: [permission], work: w => { (w.board.cards as { kind: string }[])[0]!.kind = 'permission'; } });
    const need = screen.getByRole('region', { name: 'Autorisation' });
    expect(need.textContent).not.toMatch(/always|toujours/i);
  });

  const COMMAND: HumanAsk = { ...PAY, body: '**The exact action:**\n```\npnpm build\n```', questions: [{ id: 'permission', question: 'Autoriser ?', options: [option('once', 'Once'), option('deny', 'Deny')], answer: null }] };
  const asking = (whole: boolean) => seated('w1', 'dev.front', { state: 'waiting_permission', pending: { key: 'p', kind: 'permission', text: 'pnpm build', tool: 'Bash', source: 'hook', risk: 'low', riskReason: 'read_only_command', ...(whole ? { whole: true as const } : {}) } });
  it.each(['#/mission/card-pay', '#/ask/ask-pay'])('allows a command only when its session says it is whole (%s)', async hash => {
    const t = open(hash, { asks: [COMMAND], sessions: [asking(false), ...SEATED.slice(1)] });
    expect(screen.getByText(M.need.unknown)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: M.need.allowOnce })).toBeNull();
    act(() => t.deliver({ type: 'session.updated', session: asking(true) } as PhoneServerMessage));
    expect(await screen.findByRole('button', { name: M.need.allowOnce })).toBeInTheDocument();
  });

  /** « Autoriser une fois » pressed, signed and gone. */
  const allow = async (t: ReturnType<typeof open>) => {
    const button = await screen.findByRole('button', { name: M.need.allowOnce });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await sign(t);
  };
  const turnPartial = (t: ReturnType<typeof open>) => act(() => t.deliver({ type: 'session.updated', session: asking(false) } as PhoneServerMessage));
  describe.each(['#/mission/card-pay', '#/ask/ask-pay'])('checks again what it offers before it sends (%s)', hash => {
    const start = () => open(hash, { asks: [COMMAND], sessions: [asking(true), ...SEATED.slice(1)] });
    it('on « Réessayer »', async () => {
      vi.mocked(getAssertion).mockResolvedValue(ASSERTION);
      const t = start();
      await allow(t);
      await waitFor(() => expect(t.of('openrig.answer')).toHaveLength(1));
      act(() => t.deliver({ type: 'openrig.answered', op: t.of('openrig.answer')[0]!.op, qitemId: 'ask-pay', ok: false, error: 'unreachable' } as PhoneServerMessage));
      expect(screen.getByRole('button', { name: copy.asks.retry })).toBeEnabled();
      turnPartial(t);
      expect(screen.queryByRole('button', { name: copy.asks.retry })).toBeNull();
      expect(screen.getByText(M.need.unknown)).toBeInTheDocument();
      expect(t.store.answerAsk('ask-pay', { kind: 'choice', questionId: 'permission', optionId: 'once' })).toBeNull();
      expect(t.of('openrig.answer')).toHaveLength(1);
    });
    it('once the passkey signed', async () => {
      let signed: (a: typeof ASSERTION) => void = () => {};
      vi.mocked(getAssertion).mockReturnValue(new Promise(r => { signed = r; }));
      const t = start();
      await allow(t);
      await waitFor(() => expect(getAssertion).toHaveBeenCalled());
      turnPartial(t);
      await act(async () => { signed(ASSERTION); await new Promise(r => setTimeout(r, 10)); });
      expect(t.of('openrig.answer')).toHaveLength(0);
      expect(screen.getByText(M.need.unknown)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: M.need.allowOnce })).toBeNull();
    });
  });

  it('reads the session of a seat that started again, not the one that ended', async () => {
    open('#/mission/card-pay', { asks: [COMMAND], sessions: [seated('w1', 'dev.front', { state: 'exited' }), { ...asking(false), id: 'w9' }, ...SEATED.slice(1)] });
    expect(screen.getByText(M.need.unknown)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: M.need.allowOnce })).toBeNull();
  });

  it.each([['stopped', { channel: { state: 'stopped', person: null, slack: false } }], ['partial', { partial: true }], ['truncated', { truncated: true }]])('says nothing settled from a list that may miss some (%s)', (_, over) => {
    const t = open('#/mission/card-pay');
    const list = (x: object) => act(() => t.deliver({ type: 'openrig.asks', channel: { state: 'ready', person: null, slack: false }, asks: [], ...x } as PhoneServerMessage));
    list(over);
    expect(screen.queryAllByText(copy.asks.already)).toHaveLength(0);
    list({});
    expect(screen.getAllByText(copy.asks.already).length).toBeGreaterThan(0);
  });

  it('only refuses a command its agent described', () => {
    open('#/mission/card-pay', { asks: [{ ...COMMAND, body: "dev-front's agent asks permission for one tool call.\n\n- **Tool call:** Nettoyer le dossier, as the agent described it." }] });
    expect(screen.getByText(M.need.runner)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: M.need.refuse })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: M.need.allowOnce })).toBeNull();
  });

  it('says its question is on its way until it comes, and settled when it leaves without this phone', () => {
    const t = open('#/mission/card-pay', { asks: [] });
    const asks = (list: HumanAsk[]) => act(() => t.deliver({ type: 'openrig.asks', channel: { state: 'ready', person: null, slack: false }, asks: list } as PhoneServerMessage));
    expect(screen.getByText(M.need.loading)).toBeInTheDocument();
    expect(screen.queryByText(M.need.inSession)).toBeNull();
    asks([PAY]);
    expect(screen.getByText('Montrer les frais avant la carte ?')).toBeInTheDocument();
    asks([]);
    expect(screen.getAllByText(copy.asks.already).length).toBeGreaterThan(0);
    expect(screen.queryByText(M.need.loading)).toBeNull();
  });

  it('counts a seat\'s permission once, under OpenRig, and keeps its row among the agents', () => {
    open('#/sessions', { asks: [COMMAND], sessions: [asking(true), seated('w2', 'dev.review'), WORK_SESSIONS[2]!] });
    expect(screen.getByRole('link', { name: /Ana/ })).toBeInTheDocument();
    const counts = () => ['Agents', 'OpenRig'].map(n => screen.getByRole('link', { name: new RegExp(`^${n}(,|$)`) }).getAttribute('aria-label') ?? n);
    // The board is not read yet: OpenRig counts what it asks.
    expect(counts()).toEqual(['Agents', 'OpenRig, 1 en attente de toi']);
  });

  it('leads to the session of an agent auto mode refused', () => {
    open('#/mission/card-denied');
    const need = screen.getByRole('region', { name: 'Autorisation' });
    expect(need).toHaveTextContent('rm -r public/old');
    expect(within(need).getByRole('link', { name: M.need.openSession('relecture') }).getAttribute('href')).toBe('#/thread/w2');
  });
});

describe('a mission', () => {
  it('shows its activity, a report with its cut, its partial read, its tasks and its deliverables', async () => {
    open('#/mission/card-cart', { work: w => { const d = w.missions['card-cart']!; d.reports[0]!.cut = true; (d as { error?: string }).error = 'partial'; } });
    expect(screen.getByText(M.detail.partial)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: M.detail.report('Première version prête') }));
    expect(screen.getByText(M.detail.reportCut)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Tâches 2' }));
    fireEvent.click(await screen.findByRole('button', { name: /Écrire la page/ }));
    expect(screen.getByRole('link', { name: M.agents.open('dev-front') }).getAttribute('href')).toBe('#/thread/w1');
    fireEvent.click(screen.getByRole('tab', { name: 'Livrables 2' }));
    expect(await screen.findByText('1 maquette')).toBeInTheDocument();
  });

  it('goes to an agent\'s session and back to its Agents tab', async () => {
    open('#/mission/card-cart/agents');
    const row = screen.getByRole('link', { name: /Ana/ });
    await act(async () => { globalThis.location.hash = row.getAttribute('href')!; await new Promise(r => setTimeout(r, 20)); });
    expect(globalThis.location.hash).toBe('#/thread/w1');
    fireEvent.click(screen.getByRole('link', { name: 'Retour à la mission' }));
    await waitFor(() => expect(globalThis.location.hash).toBe('#/mission/card-cart/agents'));
    expect(screen.getByRole('tab', { name: /Agents/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('says so when it leaves the board while it is open', () => {
    const t = open('#/mission/card-pay');
    act(() => t.deliver({ ...t.work.board, cards: t.work.board.cards.filter(c => (c as { id: string }).id !== 'card-pay') }));
    expect(screen.getByRole('alert')).toHaveTextContent(M.detail.gone);
  });

  it('closes a request that arrived after « Peut-être envoyé », and says it went', () => {
    const t = open('#/rigs', { work: w => { w.refuse = 'uncertain'; } });
    fireEvent.click(screen.getByRole('button', { name: M.request.open }));
    fireEvent.change(screen.getByLabelText(M.request.field), { target: { value: 'Une page pour les retours' } });
    fireEvent.click(screen.getByRole('button', { name: M.request.send }));
    t.answer();
    expect(screen.getByRole('alert')).toHaveTextContent(M.write.uncertain);
    act(() => t.deliver({ type: 'mission.done', op: t.of('mission.request')[0]!.op, ok: true } as PhoneServerMessage));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(M.request.sent)).toBeInTheDocument();
  });

  it('writes to any agent shown', () => {
    const t = open('#/mission/card-cart');
    const to = screen.getByLabelText(M.write.recipient) as HTMLSelectElement;
    expect([...to.options].map(o => o.value).sort()).toEqual(['coord-agent@boutique', FRONT, REVIEW].sort());
    fireEvent.change(to, { target: { value: REVIEW } });
    fireEvent.change(screen.getByLabelText(M.write.to('relecture')), { target: { value: 'Regarde les marges' } });
    fireEvent.click(screen.getByRole('button', { name: M.write.send }));
    t.answer();
    expect(t.work.acts[0]).toMatchObject({ card: 'card-cart', mode: 'say_now', to: REVIEW, text: 'Regarde les marges' });
    expect(screen.getByText(M.write.told('relecture'))).toBeInTheDocument();
  });

  it('says words that may have gone, and sends them twice only on purpose', () => {
    const t = open('#/mission/card-cart', { work: w => { w.refuse = 'uncertain'; } });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Garde le total' } });
    fireEvent.click(screen.getByRole('button', { name: M.write.send }));
    t.answer();
    expect(screen.getByRole('alert')).toHaveTextContent('Peut-être envoyé : vérifie avant de renvoyer.');
    expect(screen.getByRole('textbox')).toHaveValue('Garde le total');
    expect(screen.getByRole('button', { name: M.write.send })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: M.write.again }));
    const [a, b] = t.of('mission.note');
    expect(b!.text).toBe(a!.text);
    expect(b!.noteId).not.toBe(a!.noteId);
  });

  it('relaunches a delivered one', () => {
    const t = open('#/mission/card-search');
    fireEvent.click(screen.getByRole('button', { name: M.write.relaunch }));
    fireEvent.change(screen.getByLabelText(M.write.relaunchField), { target: { value: 'Ajoute les motifs' } });
    fireEvent.click(screen.getByRole('button', { name: M.write.relaunchSend }));
    t.answer();
    expect(t.work.acts[0]).toMatchObject({ mode: 'relaunch', card: 'card-search' });
    expect(screen.getByText(M.write.relaunched)).toBeInTheDocument();
  });

  it('takes the focus when it opens on a phone', () => {
    open('#/mission/card-cart');
    expect(screen.getByRole('heading', { level: 1, name: 'Panier sur petit écran' })).toHaveFocus();
  });

  it('on a tablet, takes the focus, closes with Escape and gives the focus back to its card', async () => {
    wide(true);
    open('#/rigs');
    const from = card(/Panier sur petit écran/);
    from.focus();
    await act(async () => { globalThis.location.hash = from.getAttribute('href')!; await new Promise(r => setTimeout(r, 20)); });
    const side = screen.getByRole('complementary', { name: M.detail.label });
    expect(side).toHaveFocus();
    fireEvent.keyDown(side, { key: 'Escape' });
    await waitFor(() => expect(globalThis.location.hash).toBe('#/rigs'));
    await waitFor(() => expect(card(/Panier sur petit écran/)).toHaveFocus());
  });

  it('on a tablet, opens beside the board, an agent\'s session in its place', () => {
    wide(true);
    open('#/mission/card-cart/agents');
    const panel = screen.getByRole('complementary', { name: M.detail.label });
    expect(screen.getByRole('region', { name: 'En cours, 1 mission' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Ana/ }).getAttribute('href')).toBe('#/mission/card-cart/agents/w1');
  });
});

describe('the teams, and the home', () => {
  it('shows each rig\'s agents with its upkeep folded', () => {
    const t = open('#/teams', { rigs: true });
    act(() => t.deliver({ type: 'rigs.state', state: openrig() } as PhoneServerMessage));
    const rig = screen.getByRole('region', { name: 'ledge-dev' });
    fireEvent.click(within(rig).getByRole('button', { name: /Entretien du rig ledge-dev/ }));
    fireEvent.click(within(rig).getByRole('button', { name: M.teams.stop }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'boutique' })).toHaveTextContent('Ana');
  });

  it('a seat whose script still runs is counted before its rig is stopped from here', () => {
    const quiet = { ...openrig(), rigs: openrig().rigs.map(r => ({ ...r, nodes: r.nodes.map(n => ({ ...n, activity: 'idle', work: 0 })) })) };
    const front = { ...WORK_SESSIONS[2]!, state: 'idle', rig: { name: 'ledge-dev', role: 'dev.front' }, background: [{ id: '1', label: 'Serveur', since: '2026-11-11T09:58:00.000Z' }] } as PhoneSession;
    const t = open('#/teams', { rigs: true, sessions: [front] });
    act(() => t.deliver({ type: 'rigs.state', state: quiet } as PhoneServerMessage));
    const rig = screen.getByRole('region', { name: 'ledge-dev' });
    fireEvent.click(within(rig).getByRole('button', { name: /Entretien du rig ledge-dev/ }));
    fireEvent.click(within(rig).getByRole('button', { name: M.teams.stop }));
    expect(within(screen.getByRole('dialog')).getByText(copy.rigs.confirm.working(1))).toBeInTheDocument();
  });

  it('takes the seats off the home, but one that waits on the person', () => {
    const t = open('#/sessions', { sessions: [seated('w1', 'dev.front', { asks: undefined }), seated('w2', 'dev.review'), WORK_SESSIONS[2]!] });
    expect(screen.queryByRole('link', { name: /Ana/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Chloé/ })).toBeInTheDocument();
    act(() => t.deliver({ type: 'session.updated', session: seated('w2', 'dev.review', { state: 'waiting_permission', pending: { key: 'p', kind: 'permission', text: 'pnpm build', tool: 'Bash', source: 'hook', risk: 'low', riskReason: 'read_only_command' } }) } as PhoneServerMessage));
    expect(screen.getByRole('link', { name: /Basile/ })).toBeInTheDocument();
  });

  it('keeps them there for an older PC', () => {
    open('#/sessions', { missions: false });
    expect(screen.getByRole('link', { name: /Ana/ })).toBeInTheDocument();
  });
});
