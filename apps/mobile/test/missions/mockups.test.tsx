// A mission's mockups (rework of 2027-01-01): as its results, and above the question they are about.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { HumanAsk, PhoneMockup, PhoneServerMessage } from '@ledge/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answerWork, fakeWork, WORK_SESSIONS } from '../fakeWork';
import { mock, mockupPc } from '../mockups/pc';
import { app } from '../screens/app-setup';
import { snapshot } from '../state/helpers';

vi.mock('../../src/link/webauthn', () => ({ platformAvailable: vi.fn(async () => true), createCredential: vi.fn(), getAssertion: vi.fn() }));
beforeEach(() => { Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }); });
afterEach(() => { cleanup(); localStorage.clear(); });

const FRONT = 'dev-front@boutique', REVIEW = 'relecture@boutique';
const ASK: HumanAsk = {
  id: 'ask-pay', kind: 'decision', alert: false, priority: 'routine', from: { seat: FRONT, rig: 'boutique', role: null }, summary: 'Quelle page ?', body: '', bodyTruncated: false, detail: null, evidenceRef: 'page.html', evidenceKey: 'E1',
  createdAt: '2026-10-20T07:50:00Z', updatedAt: '2026-10-20T07:50:00Z', questions: [{ id: 'q1', question: 'On garde cette page ?', options: [{ id: 'yes', label: 'Oui', recommended: true }], answer: null }]
};
const PROOFS = [{ kind: 'evidence' as const, label: 'page', ref: 'page.html', evidenceKey: 'E1' }, { kind: 'evidence' as const, label: 'Notes', ref: 'notes.md', evidenceKey: 'E2' }];
const shared = () => mock('page.html', { title: 'Page du panier', source: 'evidence', by: REVIEW, ref: 'E1', givers: [{ by: REVIEW, ref: 'E1' }, { by: FRONT, ref: 'E1' }] });

function open(hash: string, items: PhoneMockup[], { old = false, ask = ASK, n = 1 }: { old?: boolean; ask?: HumanAsk; n?: number } = {}) {
  const work = fakeWork(), t = app('ready', { hash }), pc = mockupPc(t, { 'card-pay': items });
  const card = (work.board.cards as { id: string; mockups?: number }[]).find(c => c.id === 'card-pay')!;
  card.mockups = n;
  work.missions['card-pay']!.proofs = PROOFS;
  let done = 0;
  const answer = () => act(() => { for (; done < t.sent.length;) for (const m of answerWork(work, t.sent[done++]!) ?? []) t.deliver(m); });
  const snap = snapshot(WORK_SESSIONS) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  act(() => t.deliver({ ...snap, daemon: { ...snap.daemon, openrig: true, missions: true, ...(old ? {} : { mockups: true as const }) } }));
  const asks = (a: HumanAsk[]) => act(() => t.deliver({ type: 'openrig.asks', channel: { state: 'ready', person: null, slack: false }, asks: a } as PhoneServerMessage));
  asks([ask]);
  answer();
  return { ...t, pc, asks };
}
const results = () => screen.getByRole('tab', { name: /^Livrables/ });

it('the results show a mockup once, as a picture, and the other files below', async () => {
  const { pc } = open('#/mission/card-pay/deliverables', [shared()]);
  const panel = screen.getByRole('tabpanel');
  await within(panel).findByRole('button', { name: /Page du panier/ });
  expect(results()).toHaveTextContent('Livrables 2');
  expect(panel).toHaveTextContent('Notes');
  expect(panel).not.toHaveTextContent('page.html');
  expect(pc.listed()).toBe(1);
  await act(async () => { fireEvent.click(within(panel).getByRole('button', { name: /Page du panier/ })); });
  const reader = await screen.findByRole('dialog', { name: 'Page du panier' });
  await act(async () => { fireEvent.click(within(reader).getByRole('button', { name: 'Retour à la mission' })); });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(results()).toBeInTheDocument();
});

it('an older PC says how many there are and asks for nothing', () => {
  const { pc } = open('#/mission/card-pay/deliverables', [shared()], { old: true });
  expect(screen.getByRole('tabpanel')).toHaveTextContent('1 maquetteÀ ouvrir sur le PC.');
  expect(pc.asked).toEqual([]);
});

it('a question shows the mockup its own seat gave, even when another gave it first', async () => {
  open('#/mission/card-pay', [shared(), mock('other.html', { title: 'Autre', source: 'evidence', by: FRONT, ref: 'E9' })]);
  const strip = await screen.findByRole('group', { name: 'Maquettes' });
  expect(within(strip).getAllByRole('button')).toHaveLength(1);
  const choice = screen.getByRole('button', { name: /Oui/ });
  expect(strip.compareDocumentPosition(choice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('a question that names no mockup shows none', async () => {
  const { pc } = open('#/mission/card-pay', [shared()], { ask: { ...ASK, evidenceKey: 'E2' } });
  await waitFor(() => expect(pc.listed()).toBe(1));
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByRole('group', { name: 'Maquettes' })).toBeNull();
});
