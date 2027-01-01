// A role a session proposes to change, at the foot of its thread (docs/mockups/roles/ledge-roles.html, « Téléphone »; roles spec §5.6).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhoneRoleProposal, PhoneServerMessage, PhoneTask } from '@ledge/protocol';
import { copy } from '../../src/copy';
import { getAssertion, platformAvailable } from '../../src/link/webauthn';
import { decisionsOf, orphansOf } from '../../src/agents/groups';
import { lineDiff, roleLines, shownLines } from '../../src/model/roleDiff';
import { Thread } from '../../src/screens/Thread';
import { session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from './setup';

vi.mock('../../src/link/webauthn', () => ({ platformAvailable: vi.fn(async () => true), createCredential: vi.fn(), getAssertion: vi.fn() }));
const ASSERTION = { id: 'a', clientDataJSON: 'b', authenticatorData: 'c', signature: 'd' };
beforeEach(() => { vi.mocked(platformAvailable).mockResolvedValue(true); vi.mocked(getAssertion).mockReset().mockResolvedValue(ASSERTION); });

const at = new Date().toISOString();
const role = (body: string) => `---\nlabel: Relecteur\nquand: relire\n---\n${body}`;
const task: PhoneTask = { id: 't1', owner: 'ledge', ownerName: 'Ledge', giver: 'nova', giverName: 'Nova', title: 'Changer le rôle Relecteur ?', text: 'brut', state: 'open', at, updatedAt: at,
  role: { target: { kind: 'role', role: 'relecteur' }, why: 'Tu m’as demandé deux fois un scénario.' } };
const proposal: PhoneRoleProposal = { label: 'Relecteur', before: role('Classe les constats.\nCite la ligne.'), source: role('Classe les constats.\nCite la ligne et le <b>scénario</b>.'), base: 'f1', changes: ['autonomie : demander → auto (plus large)'] };

async function open(o: { confirm?: boolean; state?: 'exited'; detail?: PhoneRoleProposal | null; kind?: 'complement' } = {}) {
  const t = setup();
  const snap = snapshot([session('nova', { name: 'Nova', repo: 'ledge', ...(o.state ? { state: o.state } : {}) })], 'PC-Desan', undefined, { confirm: o.confirm ?? true }) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  t.deliver({ ...snap, daemon: { ...snap.daemon, taskAnswer: true, roleAnswer: true } } as PhoneServerMessage);
  t.deliver({ type: 'tasks', tasks: [o.kind ? { ...task, role: { ...task.role!, target: { kind: 'complement', role: 'relecteur', project: 'berth' } } } : task] });
  const view = render(<Thread store={t.store} sessionId="nova" />);
  const f = await screen.findByRole('contentinfo', { name: copy.cards.decision });
  await waitFor(() => expect(t.of('role.show')).toEqual([{ type: 'role.show', task: 't1' }]));
  if (o.detail !== null) act(() => t.deliver({ type: 'role.proposal', task: 't1', proposal: o.detail ?? proposal }));
  return { t, f, view };
}
const button = (name: string) => within(screen.getByRole('contentinfo', { name: copy.cards.decision })).getByRole('button', { name });
const challenge = (t: ReturnType<typeof setup>) => act(() => t.deliver({ type: 'confirm.challenge', purpose: 'role', challenge: 'Y2g', rpId: 'pc.local', credentialId: 'Y3I', expiresInMs: 60_000 }));

describe('a role\'s proposal on the phone', () => {
  it('asks for the proposals of a PC that has them, and only of one', () => {
    const t = setup(); const snap = snapshot([], 'PC-Desan') as Extract<PhoneServerMessage, { type: 'snapshot' }>;
    t.deliver(snap); expect(t.of('role.watch')).toEqual([]);
    t.deliver({ ...snap, daemon: { ...snap.daemon, roleAnswer: true } } as PhoneServerMessage); expect(t.of('role.watch')).toHaveLength(1);
  });
  it('shows who, what, why, what changes, and the two texts in one column, as text', async () => {
    const { f } = await open();
    expect(f).toHaveTextContent('Changer le rôle Relecteur ?'); expect(f).toHaveTextContent('Nova'); expect(f).toHaveTextContent('propose de modifier le rôle Relecteur'); expect(f).toHaveTextContent('« Tu m’as demandé deux fois un scénario. »');
    expect(f).toHaveTextContent('autonomie : demander → auto (plus large)'); expect(f).not.toHaveTextContent('brut'); expect(f).not.toHaveTextContent('quand: relire');
    expect([...f.querySelectorAll('[data-line]')].map(l => [l.getAttribute('data-line'), l.lastChild!.textContent])).toEqual([['same', 'Classe les constats.'], ['del', 'Cite la ligne.'], ['add', 'Cite la ligne et le <b>scénario</b>.']]);
  });
  it('accepts under the device\'s check over that version, then says so', async () => {
    const { t } = await open();
    fireEvent.click(button('Accepter'));
    await waitFor(() => expect(t.of('confirm.prepare')).toEqual([expect.objectContaining({ purpose: 'role', task: 't1', base: 'f1', roleChoice: { yes: true } })]));
    challenge(t);
    await waitFor(() => expect(t.of('role.answer')).toEqual([expect.objectContaining({ task: 't1', base: 'f1', choice: { yes: true }, assertion: ASSERTION })]));
    // The PC's own news of the task may come before the answer.
    act(() => t.deliver({ type: 'tasks', tasks: [{ ...task, state: 'done' }] }));
    act(() => t.deliver({ type: 'operation.result', op: t.of('role.answer')[0]!.op, status: 'applied' }));
    expect(await screen.findByText('Rôle modifié. L’ancienne version est gardée.')).toBeInTheDocument();
  });
  it('refuses at once, without a check', async () => {
    const { t } = await open();
    fireEvent.click(button('Refuser'));
    await waitFor(() => expect(t.of('role.answer')).toEqual([expect.objectContaining({ choice: { yes: false } })])); expect(t.of('role.answer')[0]).not.toHaveProperty('assertion'); expect(getAssertion).not.toHaveBeenCalled();
    act(() => t.deliver({ type: 'operation.result', op: t.of('role.answer')[0]!.op, status: 'applied' }));
    expect(await screen.findByText('Refusé : rien n’a changé. Nova en est informé.')).toBeInTheDocument();
  });
  it('writes the owner\'s own version with the proposed head', async () => {
    const { t } = await open();
    fireEvent.click(button('Modifier'));
    const field = within(screen.getByRole('contentinfo', { name: copy.cards.decision })).getByRole('textbox'); expect(field).toHaveValue('Classe les constats.\nCite la ligne et le <b>scénario</b>.');
    fireEvent.change(field, { target: { value: 'Mon texte.' } }); fireEvent.click(button('Enregistrer ma version'));
    await waitFor(() => expect(t.of('confirm.prepare')).toEqual([expect.objectContaining({ roleChoice: { yes: true, source: role('Mon texte.') } })]));
  });
  it('a file changed meanwhile: reads it again, says so, and keeps what was being written', async () => {
    const { t, f } = await open();
    fireEvent.click(button('Modifier')); fireEvent.change(within(f).getByRole('textbox'), { target: { value: 'Mon texte.' } }); fireEvent.click(button('Enregistrer ma version'));
    await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(1)); challenge(t); await waitFor(() => expect(t.of('role.answer')).toHaveLength(1));
    act(() => t.deliver({ type: 'operation.result', op: t.of('role.answer')[0]!.op, status: 'rejected', reason: 'stale' }));
    await waitFor(() => expect(t.of('role.show')).toHaveLength(2));
    act(() => t.deliver({ type: 'role.proposal', task: 't1', proposal: { ...proposal, before: role('À la main.'), base: 'f2', moved: true } }));
    expect(await within(f).findByText(copy.cards.role.moved)).toBeInTheDocument(); expect(within(f).getByRole('textbox')).toHaveValue('Mon texte.');
    fireEvent.click(button('Annuler')); expect(f).toHaveTextContent('À la main.');
    fireEvent.click(button('Accepter')); await waitFor(() => expect(t.of('confirm.prepare')[1]).toMatchObject({ base: 'f2' }));
  });
  it('one handled elsewhere says so; nothing is accepted before the text is read', async () => {
    const { t, f } = await open({ detail: null });
    expect(button('Accepter')).toBeDisabled(); expect(button('Modifier')).toBeDisabled();
    act(() => t.deliver({ type: 'role.proposal', task: 't1', gone: true }));
    expect(await within(f).findByText(copy.gone.titleElsewhere)).toBeInTheDocument();
  });
  it('without a passkey, only « Refuser » is offered', async () => {
    const { f } = await open({ confirm: false });
    expect(within(f).getByText(copy.cards.role.confirmRequired)).toBeInTheDocument(); expect(within(f).queryByRole('button', { name: 'Accepter' })).toBeNull(); expect(button('Refuser')).toBeEnabled();
  });
  it('an author that ended is not said to be told', async () => {
    const { t } = await open({ state: 'exited' });
    fireEvent.click(button('Refuser')); await waitFor(() => expect(t.of('role.answer')).toHaveLength(1));
    act(() => t.deliver({ type: 'operation.result', op: t.of('role.answer')[0]!.op, status: 'applied' }));
    expect(await screen.findByText('Refusé : rien n’a changé.')).toBeInTheDocument();
  });
  it('a project\'s first complement says nothing of a former version', async () => {
    const { t } = await open({ detail: { ...proposal, project: 'Berth', create: true, before: null, base: null }, kind: 'complement' });
    fireEvent.click(button('Accepter')); await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(1)); challenge(t); await waitFor(() => expect(t.of('role.answer')).toHaveLength(1));
    act(() => t.deliver({ type: 'operation.result', op: t.of('role.answer')[0]!.op, status: 'applied' }));
    expect(await screen.findByText('Rôle modifié pour ce projet.')).toBeInTheDocument(); expect(screen.queryByText(/ancienne version/)).toBeNull();
  });
  it('keeps the text being written when its thread is left, until it is cancelled', async () => {
    const { t, view } = await open();
    fireEvent.click(button('Modifier')); fireEvent.change(screen.getByRole('textbox', { name: copy.cards.role.field }), { target: { value: 'Mon texte.' } });
    view.unmount(); const again = render(<Thread store={t.store} sessionId="nova" />);
    expect(await screen.findByRole('textbox', { name: copy.cards.role.field })).toHaveValue('Mon texte.');
    fireEvent.click(button('Annuler')); again.unmount(); render(<Thread store={t.store} sessionId="nova" />);
    expect(await screen.findByRole('button', { name: 'Modifier' })).toBeInTheDocument();
  });
  it('still waits on the home, in a row of its own, when its session is not on the phone', () => {
    expect(orphansOf(decisionsOf([task]), new Map([['nova', session('nova')]]))).toEqual([]); expect(orphansOf(decisionsOf([task]), new Map())).toEqual([task]);
  });
});

describe('the lines of two texts', () => {
  it('leaves nothing unsaid: a head line Ledge leaves aside, or a change of layout only', () => {
    const changed = (before: string | null, after: string, kind: 'role' | 'rules' = 'role') => roleLines(before, after, kind).filter(l => l[0] !== 'same');
    expect(changed(role('x'), '---\nlabel: Relecteur\nquand: relire\ntool: codex\neffort: high\n---\nx')).toEqual([['add', 'tool: codex'], ['add', 'effort: high']]);
    expect(changed(role('x'), '---\nquand: relire\nlabel: Relecteur\n---\nx').length).toBeGreaterThan(0);
    expect(changed(role('x'), role('y'))).toEqual([['del', 'x'], ['add', 'y']]);
    expect(changed('---\na', '---\nb', 'rules')).toEqual([['del', 'a'], ['add', 'b']]);
  });
  it('shows each change with two lines around it', () => {
    expect(shownLines(lineDiff('1\n2\n3\n4\n5\n6', '1\n2\n3\n4\n5\nx'))).toEqual([null, ['same', '4'], ['same', '5'], ['del', '6'], ['add', 'x']]);
  });
  it('pairs what is taken out with what comes in', () => {
    expect(lineDiff('a\nb\nc', 'a\nx\nc\nd')).toEqual([['same', 'a'], ['del', 'b'], ['add', 'x'], ['same', 'c'], ['add', 'd']]);
    expect(lineDiff(null, 'a')).toEqual([['add', 'a']]); expect(lineDiff('a', 'a')).toEqual([['same', 'a']]);
  });
  it('stays quick on very long texts', () => { const long = (c: string) => Array.from({ length: 40_000 }, (_, i) => c + i).join('\n'); expect(lineDiff(long('a'), long('b'))).toHaveLength(80_000); });
});
