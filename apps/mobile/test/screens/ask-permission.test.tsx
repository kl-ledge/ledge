// A permission opened by itself (`#/ask/<id>`, or in « Demandes ») keeps Desktop's rule: once or refuse, never for good, and nothing to allow unread.
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HumanAsk } from '@ledge/protocol';
import { copy } from '../../src/copy';
import { AskCard } from '../../src/screens/cards/AskCard';
import { setup } from './setup';

vi.mock('../../src/link/webauthn', () => ({ platformAvailable: vi.fn(async () => true), createCredential: vi.fn(), getAssertion: vi.fn() }));
const option = (id: string, label: string, recommended = false) => ({ id, label, recommended });
const ask = (over: Partial<HumanAsk> = {}, id = 'permission', options = [option('always', 'Always allow', true), option('allow', 'Allow'), option('deny', 'Deny')]): HumanAsk => ({
  id: 'p1', kind: 'decision', alert: false, priority: 'routine', from: { seat: 'dev-front@boutique', rig: 'boutique', role: null }, summary: 'dev-front veut lancer une commande',
  body: 'Il faut regarder le dossier.', bodyTruncated: false, detail: null, evidenceRef: null, createdAt: '2026-10-20T07:50:00Z', updatedAt: '2026-10-20T07:50:00Z',
  questions: [{ id, question: 'Autoriser ?', options, answer: null }], ...over
});
const ACTION = '**The exact action:**\n```\npnpm build\n```';
const RUNNER = "dev-front's agent asks permission for one tool call.\n\n- **Tool call:** Nettoyer le dossier, as the agent described it.";
const show = (a: HumanAsk, partial = false) => {
  render(<AskCard store={setup().store} ask={a} end={{ kind: 'none' }} fresh ghost={false} canConfirm enroll={false} partial={partial} onGone={() => {}} full />);
  return within(screen.getByRole('article'));
};
const buttons = (c: ReturnType<typeof show>) => c.queryAllByRole('button').map(b => b.textContent);

describe('a permission opened by itself', () => {
  it('offers once or refuse, with the exact command, and no words', () => {
    const c = show(ask({ body: `Il faut regarder le dossier.\n\n${ACTION}` }));
    expect(c.getAllByText(/pnpm build/)).toHaveLength(1);
    expect(c.getByText('Il faut regarder le dossier.')).toBeInTheDocument();
    expect(buttons(c)).toEqual([copy.missions.need.allowOnce, copy.missions.need.refuse]);
  });
  it('keeps its agent\'s own choices when it wrote them itself, but none for good', () => {
    const c = show(ask());
    expect(buttons(c)).toEqual(['Allow', 'Deny']);
    expect(c.getByText(copy.missions.need.written('dev-front'))).toBeInTheDocument();
  });
  it('gives nothing to allow when it came cut', () => {
    const c = show(ask({ bodyTruncated: true }));
    expect(buttons(c)).toEqual([]);
    expect(c.getByText(copy.missions.need.unknown)).toBeInTheDocument();
  });
  it('gives nothing to allow when its session knows more of the command', () => {
    const c = show(ask({ body: ACTION }), true);
    expect(buttons(c)).toEqual([]);
    expect(c.getByText(copy.missions.need.unknown)).toBeInTheDocument();
  });
  it('only refuses what its agent described', () => {
    const c = show(ask({ body: RUNNER }));
    expect(buttons(c)).toEqual([copy.missions.need.refuse]);
    expect(c.getByText(copy.missions.need.runner)).toBeInTheDocument();
  });
  it('leaves a plain question\'s choices alone, « toujours » among them', () => {
    expect(buttons(show(ask({}, 'q', [option('always', 'Toujours'), option('never', 'Jamais')])))).toEqual(['Toujours', 'Jamais', copy.asks.answerOther]);
  });
});
