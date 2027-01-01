// The mockups inside the chat itself: the button in its head, and the cards under the agent's last words.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { PhoneMockup, PhoneSession } from '@ledge/protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LIST_FRESH_MS, MockupsProvider } from '../../src/mockups/context';
import { MockupOverlays } from '../../src/mockups/Overlays';
import { Thread } from '../../src/screens/Thread';
import { pending, session } from '../model/fixtures';
import { setup } from '../screens/setup';
import { snapshot } from '../state/helpers';
import { mock, mockupPc } from './pc';

beforeEach(() => { Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }); history.replaceState(null, '', '/#/thread/a'); });
afterEach(cleanup);

const WAITS = { state: 'idle', asks: { text: 'Laquelle ?' } } as const;
function chat(items: PhoneMockup[], over: Partial<PhoneSession>) {
  const t = setup(), pc = mockupPc(t, { a: items });
  render(<MockupsProvider link={t.link} store={t.store}><Thread store={t.store} sessionId="a" storage={t.storage} /><MockupOverlays storage={t.storage} /></MockupsProvider>);
  const say = (o: Partial<PhoneSession>) => act(() => {
    const m = snapshot([session('a', { name: 'Ada', ...o })]);
    t.deliver(m.type === 'snapshot' ? { ...m, daemon: { ...m.daemon, mockups: true } } : m);
  });
  say(over);
  act(() => t.deliver({ type: 'session.thread', id: 'a', cut: [], more: false, items: [
    { kind: 'prompt', id: 'p1', at: '2026-10-14T10:00:00.000Z', turn: 1, text: 'Deux pistes' },
    { kind: 'reply', id: 'r1', at: '2026-10-14T10:02:00.000Z', turn: 1, text: 'Elles sont prêtes.' }
  ] }));
  return { ...t, pc, say };
}
const two = () => [mock('basket.html', { title: 'Panier' }), mock('home.html', { title: 'Accueil' })];
const cards = () => screen.queryByRole('group', { name: 'Maquettes' });
const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

it('the cards come under the last words of an agent that waits, and the button leads to the list', async () => {
  chat(two(), WAITS);
  const button = await screen.findByRole('button', { name: 'Maquettes, 2' });
  expect(within(cards()!).getAllByRole('button')).toHaveLength(2);
  expect(follows(screen.getByText('Elles sont prêtes.'), cards()!)).toBe(true);
  await act(async () => { fireEvent.click(button); });
  expect(await screen.findByRole('dialog', { name: 'Maquettes de Ada' })).toBeInTheDocument();
});

it('the cards stay above the question the agent asks', async () => {
  chat(two(), { state: 'waiting_permission', pending: pending() });
  await waitFor(() => expect(cards()).not.toBeNull());
  const items = [...document.querySelectorAll<HTMLElement>('[data-item]')];
  expect(items.at(-2)).toContainElement(cards());
  expect(items.at(-1)).not.toContainElement(cards());
});

it('an agent at work shows the button alone, and the cards once it waits', async () => {
  const { say } = chat(two(), { state: 'working' });
  await screen.findByRole('button', { name: 'Maquettes, 2' });
  expect(cards()).toBeNull();
  say(WAITS);
  await waitFor(() => expect(cards()).not.toBeNull());
});

it('an agent that wrote none has neither', async () => {
  const { pc } = chat([mock('old.html', { source: 'project' })], WAITS);
  await waitFor(() => expect(pc.listed()).toBe(1));
  expect(screen.queryByRole('button', { name: /^Maquettes/ })).toBeNull();
  expect(cards()).toBeNull();
});

it('a chat opened again shows what was drawn while it was closed', async () => {
  const t = setup(), pc = mockupPc(t, { a: [] });
  const body = (on: boolean) => <MockupsProvider link={t.link} store={t.store}>{on && <Thread store={t.store} sessionId="a" storage={t.storage} />}</MockupsProvider>;
  const view = render(body(true));
  act(() => { const m = snapshot([session('a', { name: 'Ada' })]); t.deliver(m.type === 'snapshot' ? { ...m, daemon: { ...m.daemon, mockups: true } } : m); });
  await waitFor(() => expect(pc.listed()).toBe(1));
  await act(async () => { await Promise.resolve(); });
  view.rerender(body(false));
  pc.lists.a = two();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + LIST_FRESH_MS + 1 });
  try {
    view.rerender(body(true));
    expect(await screen.findByRole('button', { name: 'Maquettes, 2' })).toBeInTheDocument();
  } finally { vi.useRealTimers(); }
});
