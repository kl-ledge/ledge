// The head of a chat in a tablet's panel: what does not fit beside the agent's state goes into « Plus d'actions ».
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copy } from '../../src/copy';
import { MockupsProvider } from '../../src/mockups/context';
import { MockupOverlays } from '../../src/mockups/Overlays';
import { Thread, type ThreadPanel } from '../../src/screens/Thread';
import { session } from '../model/fixtures';
import { mock, mockupPc } from '../mockups/pc';
import { setup } from '../screens/setup';
import { snapshot } from '../state/helpers';

/** The widths a browser would give: the head's room for its words with every button there, and the words' own. */
let room = 0, resized: (() => void)[] = [];
/** `WORDS`: the longest a state gets in its first hour, which the head keeps room for; `said`: the state of the moment. */
let said = 100;
const WORDS = 150, BUTTON = 44, GAP = 10;
const rect = (width: number) => ({ width, height: 44, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 44, toJSON: () => '' });
const wide = (on: boolean) => { globalThis.matchMedia = ((q: string) => ({ matches: on, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia; };
beforeEach(() => {
  wide(true);
  resized = [];
  said = 100;
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { resized.push(f); } observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.matches('[data-words]')) return rect(room + (2 - document.querySelectorAll('.chat-head [data-spare]').length) * (BUTTON + GAP));
    return rect(this.matches('[data-longest]') ? WORDS : this.matches('.chat-state > span') ? said : this.matches('[data-spare]') ? BUTTON : 0);
  });
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});
afterEach(() => { cleanup(); wide(false); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function chat(width: number, panel: ThreadPanel | undefined = { onClose: () => undefined }) {
  room = width;
  const t = setup();
  mockupPc(t, { a: [mock('basket.html', { title: 'Panier' })] });
  render(<MockupsProvider link={t.link} store={t.store}><Thread store={t.store} sessionId="a" storage={t.storage} {...(panel ? { panel } : {})} /><MockupOverlays storage={t.storage} /></MockupsProvider>);
  await act(async () => { const m = snapshot([session('a', { name: 'Ada' })]); t.deliver(m.type === 'snapshot' ? { ...m, daemon: { ...m.daemon, mockups: true } } : m); });
  await act(async () => { await Promise.resolve(); });
}
const inHead = () => within(document.querySelector<HTMLElement>('.chat-head')!);
const full = () => inHead().queryByRole('link', { name: copy.atelier.fullScreen });
const mockups = () => inHead().queryByRole('button', { name: /^Maquettes/ });
const menu = () => { fireEvent.click(inHead().getByRole('button', { name: copy.sessions.moreOf('Ada') })); return within(screen.getByRole('dialog')); };

it('with room for all, nothing changes', async () => {
  await chat(WORDS);
  expect(full()).not.toBeNull();
  expect(mockups()).not.toBeNull();
  const m = menu();
  expect(m.queryByRole('button', { name: copy.atelier.fullScreen })).toBeNull();
  expect(m.queryByRole('button', { name: /^Maquettes/ })).toBeNull();
});

it('short of a little, « Plein écran » goes to the menu, and the mockups stay', async () => {
  await chat(WORDS - 20);
  expect(full()).toBeNull();
  expect(mockups()).not.toBeNull();
  fireEvent.click(menu().getByRole('button', { name: copy.atelier.fullScreen }));
  expect(location.hash).toBe('#/thread/a');
});

it('short of more, the mockups go too, and open from there; × stays; they come back with the room', async () => {
  await chat(WORDS - 80);
  expect(full()).toBeNull();
  expect(mockups()).toBeNull();
  expect(inHead().getByRole('button', { name: copy.atelier.closePanel })).toBeInTheDocument();
  const item = menu().getByRole('button', { name: /^Maquettes/ });
  await act(async () => { fireEvent.click(item); });
  expect(await screen.findByRole('dialog', { name: 'Maquettes de Ada' })).toBeInTheDocument();
  room = WORDS;
  act(() => { for (const f of resized) f(); });
  expect(full()).not.toBeNull();
  expect(mockups()).not.toBeNull();
});

it('a state that gets longer within its hour moves nothing; a longer one still has its room', async () => {
  await chat(WORDS);
  said = WORDS;
  act(() => { for (const f of resized) f(); });
  expect(full()).not.toBeNull();
  said = WORDS + 20;
  act(() => { for (const f of resized) f(); });
  expect(full()).toBeNull();
  expect(mockups()).not.toBeNull();
});

it('the focus of a button that leaves goes to the menu that takes it; elsewhere, it stays', async () => {
  await chat(WORDS);
  full()!.focus();
  room = WORDS - 20;
  act(() => { for (const f of resized) f(); });
  expect(full()).toBeNull();
  const more = inHead().getByRole('button', { name: copy.sessions.moreOf('Ada') });
  expect(more).toHaveFocus();
  mockups()!.focus();
  act(() => { for (const f of resized) f(); });
  expect(mockups()).toHaveFocus();
  const close = inHead().getByRole('button', { name: copy.atelier.closePanel });
  close.focus();
  room = WORDS - 80;
  act(() => { for (const f of resized) f(); });
  expect(mockups()).toBeNull();
  expect(close).toHaveFocus();
});

it('on a phone, nothing moves', async () => {
  wide(false);
  await chat(WORDS - 80);
  expect(full()).not.toBeNull();
  expect(mockups()).not.toBeNull();
});
