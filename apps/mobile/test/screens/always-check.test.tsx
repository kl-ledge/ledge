import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PhonePending } from '@ledge/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAssertion, platformAvailable } from '../../src/link/webauthn';
import { RequestDetail } from '../../src/screens/RequestDetail';
import { Thread } from '../../src/screens/Thread';
import { pending, session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from './setup';

// « Toujours » gives rights beyond the request it answers: the PC wants the device's check for it, whatever the request's risk.

vi.mock('../../src/link/webauthn', () => ({ platformAvailable: vi.fn(), createCredential: vi.fn(), getAssertion: vi.fn() }));
beforeEach(() => {
  vi.mocked(platformAvailable).mockResolvedValue(true);
  vi.mocked(getAssertion).mockReset().mockResolvedValue(assertion);
});
const assertion = { id: 'AQ', clientDataJSON: 'AQI', authenticatorData: 'Aw', signature: 'BAU' };
const challenge = { type: 'confirm.challenge' as const, purpose: 'decide' as const, challenge: 'Y2hhbGw', rpId: 'relay.example', credentialId: 'AQ', expiresInMs: 60_000 };
const NOTE = 'Une vérification sur ton appareil sera demandée. Elle confirme ton identité, pas la sûreté de la commande.';
const REQUIRED = 'La confirmation avec l’appareil est requise.';

function opened(view: 'detail' | 'thread', p: PhonePending = pending({ kind: 'permission', text: 'ls src', tool: 'Bash' }), device = true) {
  const t = setup();
  t.deliver({ ...snapshot([session('a', { name: 'Rex', tool: 'claude', state: 'waiting_permission', pending: p })]), ...(device ? { device: { confirm: true } } : {}) } as never);
  render(view === 'detail' ? <RequestDetail store={t.store} sessionId="a" requestKey={p.key} /> : <Thread store={t.store} sessionId="a" storage={t.storage} />);
  if (view === 'thread') act(() => t.deliver({ type: 'session.thread', id: 'a', items: [], cut: [], more: false }));
  return t;
}
const always = () => screen.getByRole('button', { name: /^Toujours/ });
/** The tap, up to the device's prompt: the full request prepares its challenge on opening, a card on the tap. */
async function tap(t: ReturnType<typeof opened>, view: 'detail' | 'thread') {
  if (view === 'detail') { await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(1)); act(() => t.deliver(challenge)); }
  await waitFor(() => expect(always()).toBeEnabled());
  fireEvent.click(always());
  if (view === 'thread') { await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(1)); act(() => t.deliver(challenge)); }
}

describe.each(['detail', 'thread'] as const)('« Toujours » and the device check: %s', view => {
  it('says a check comes, and sends the decision only with it', async () => {
    const t = opened(view);
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
    await tap(t, view);
    await waitFor(() => expect(t.of('session.decide')).toHaveLength(1));
    expect(t.of('confirm.prepare')).toMatchObject([{ purpose: 'decide', id: 'a', expect: { key: 'p1' } }]);
    expect(t.of('session.decide')).toMatchObject([{ id: 'a', decision: 'always', assertion, expect: { key: 'p1', kind: 'permission' } }]);
  });
  it('a check put off sends nothing and says so', async () => {
    vi.mocked(getAssertion).mockResolvedValue('cancelled');
    const t = opened(view);
    await tap(t, view);
    expect(await screen.findByText('Vérification annulée. Rien n’a été envoyé.')).toBeInTheDocument();
    expect(t.of('session.decide')).toEqual([]);
  });
  it.each(['Autoriser', 'Refuser'])('« %s » goes at once, with no check', async name => {
    const t = opened(view);
    fireEvent.click(screen.getByRole('button', { name }));
    expect(t.of('session.decide')).toHaveLength(1);
    expect(t.of('session.decide')[0]).not.toHaveProperty('assertion');
    expect(getAssertion).not.toHaveBeenCalled();
  });
  it('a device that protects nothing yet: « Toujours » waits, says why and leads to the protection; the two others stay', async () => {
    const t = opened(view, undefined, false);
    expect(await screen.findByRole('link', { name: 'Protéger les accords avec cet appareil' })).toBeInTheDocument();
    expect(always()).toBeDisabled();
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Refuser' })).toBeEnabled();
    expect(t.of('confirm.prepare')).toEqual([]);
  });
  it('a device with no check of its own: the same, without a way to it', async () => {
    vi.mocked(platformAvailable).mockResolvedValue(false);
    opened(view);
    await act(async () => {});
    expect(always()).toBeDisabled();
    expect(screen.getByText(REQUIRED)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Protéger les accords avec cet appareil' })).toBeNull();
  });
  it('a check the PC refused says so, and « Autoriser » is still there', async () => {
    const t = opened(view);
    await tap(t, view);
    await waitFor(() => expect(t.of('session.decide')).toHaveLength(1));
    act(() => t.deliver({ type: 'operation.result', op: t.of('session.decide')[0]!.op, status: 'rejected', reason: 'assertion_invalid' }));
    expect(await screen.findByText('La vérification de l’appareil n’a pas abouti. Rien n’a été envoyé. Réessaie.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Autoriser' })).toBeEnabled();
  });
});

it.each([['Toujours dans ce projet', 'always', 2], ['Autoriser', 'accept', 0]] as const)('« Réessayer » after a failure, in the thread: « %s » goes again, with a new check when it needs one', async (name, decision, checks) => {
  const t = opened('thread');
  if (decision === 'always') await tap(t, 'thread'); else fireEvent.click(screen.getByRole('button', { name }));
  await waitFor(() => expect(t.of('session.decide')).toHaveLength(1));
  act(() => t.deliver({ type: 'operation.result', op: t.of('session.decide')[0]!.op, status: 'failed', reason: 'not_typed' as never }));
  fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
  if (checks) { await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(checks)); act(() => t.deliver(challenge)); }
  await waitFor(() => expect(t.of('session.decide')).toHaveLength(2));
  expect(t.of('session.decide')[1]).toMatchObject({ decision, ...(checks ? { assertion } : {}) });
});
it('« Réessayer » after a high-impact accept failed: signed again', async () => {
  const t = opened('thread', pending({ kind: 'permission', text: 'rm -rf dist', tool: 'Bash', risk: 'high' }));
  const accept = await screen.findByRole('button', { name: /^Confirmer|^Autoriser/ });
  await waitFor(() => expect(accept).toBeEnabled());
  fireEvent.click(accept);
  await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(1));
  act(() => t.deliver(challenge));
  await waitFor(() => expect(t.of('session.decide')).toHaveLength(1));
  act(() => t.deliver({ type: 'operation.result', op: t.of('session.decide')[0]!.op, status: 'failed', reason: 'not_typed' as never }));
  fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));
  await waitFor(() => expect(t.of('confirm.prepare')).toHaveLength(2));
  act(() => t.deliver(challenge));
  await waitFor(() => expect(t.of('session.decide')).toHaveLength(2));
  for (const d of t.of('session.decide')) expect(d).toMatchObject({ decision: 'accept', assertion });
});
it('a change inside the folder, in its full request: the same check', async () => {
  const t = opened('detail', pending({ kind: 'diff', text: 'src/a.ts', tool: 'Edit' }));
  await tap(t, 'detail');
  await waitFor(() => expect(t.of('session.decide')).toMatchObject([{ decision: 'always', assertion }]));
});
it('no « Toujours » on offer: nothing is asked of the PC', async () => {
  const t = opened('detail', pending({ kind: 'permission', text: 'ls src', tool: 'Bash', noAlways: true }));
  await act(async () => {});
  expect(t.of('confirm.prepare')).toEqual([]);
  expect(screen.queryByText(NOTE)).toBeNull();
});
