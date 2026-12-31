import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ClientMessage, Projects, Session } from '@ledge/protocol';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import './pointer';
import type { ScreenKeys } from '../src/nav/screenKeys';

// The popup opened before the session page's chunk is there: the wait, then the page or the note. Each test loads the app's modules
// anew, as the chunk's outcome is kept for the run.
const at = new Date().toISOString();
const [ada, ben] = ['Ada', 'Ben'].map(name => fakeSession(`local:${name.toLowerCase()}`, { name, cwd: '/w/shop', state: 'idle', source: 'launcher', tmuxSession: `t-${name}`, lastActivityAt: at })) as [Session, Session];
const PROJECTS: Projects = { projects: [{ id: 'shop', name: 'Shop', color: 'blue', description: '', repos: [{ machine: 'local', path: '/w/shop' }] }], rules: [] };
const none = () => {}, off = () => none;
let gate: { open(): void; fail(): void };

async function show(): Promise<ScreenKeys> {
  const [{ Board }, { LangProvider }, { ScreenKeysContext }, { SessionPlace, PairPlace }, { createSessionMemory }, { initialNav }] = await Promise.all([
    import('../src/atelier/constellation/Board'), import('../src/i18n/lang'), import('../src/nav/screenKeys'), import('../src/session/lazy'), import('../src/session/memory'), import('../src/nav/state')]);
  await (await import('../src/i18n/messages')).loadMessages('en');
  const nav = initialNav({ helpers: true, paused: false } as Parameters<typeof initialNav>[0]), keys: ScreenKeys = { current: null }, memory = createSessionMemory();
  const client = { send: (_: ClientMessage) => {}, on: off, onStatus: off, onMessage: off } as never, waits = new Map();
  const decisions = { busy: () => false, landed: null, decide: () => true, reply: () => true, answer: none } as never, prefs = { view: 'thread', terminal: false, split: 0.5, termWidth: 0.4 } as const;
  const place = { ...nav, place: { kind: 'session', id: ada.id, view: 'atelier', project: 'all' } } as typeof nav;
  render(<LangProvider lang="en"><ScreenKeysContext value={keys}>
    <Board nav={nav} dispatch={none} sessions={[ada, ben]} projects={PROJECTS} order={[ada, ben]} projectIdOf={() => 'shop'} filing={{ seated: null, carry: none, canFile: () => true, file: none } as never} actions={{ request: none } as never}
      menu={{ menu: null } as never} links={[{ a: ada.id, b: ben.id, n: 1, at }]} onOpenTab={none} canShowScreen={() => true} machines={[{ id: 'local', ready: true }]} renderPair={o => <PairPlace client={client} {...o} />}
      renderChat={({ session }) => <SessionPlace client={client} session={session} nav={place} dispatch={none} decisions={decisions} waits={waits} memory={memory} notify={none} actions={{} as never} prefs={prefs} setPrefs={none} onRevealCurrent={none} compact />} />
  </ScreenKeysContext></LangProvider>);
  return keys;
}
const agent = () => screen.getByRole('button', { name: /^Ada,/ });
const press = (el: HTMLElement) => { act(() => el.focus()); fireEvent.click(el, { detail: 1 }); };
const popup = () => screen.queryByRole('dialog');
const escape = (keys: ScreenKeys) => { let taken = false; act(() => { taken = keys.current!({ key: 'Escape', target: document.activeElement, repeat: false } as unknown as KeyboardEvent); }); return taken; };

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  const wait = new Promise<void>((open, fail) => { gate = { open, fail: () => fail(new Error('chunk missing')) }; });
  wait.catch(none);
  vi.doMock('../src/session/Workspace', async original => { await wait; return original(); });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.doUnmock('../src/session/Workspace'); });

it('opens at once while the page loads, closes meanwhile, and gives it the keyboard once there', async () => {
  const keys = await show();
  press(agent());
  expect(popup()).toHaveFocus();
  expect(popup()!.querySelector('[aria-busy]')).not.toBeNull();
  expect(escape(keys)).toBe(true);
  expect(popup()).toBeNull();
  expect(agent()).toHaveFocus();
  press(agent());
  gate.open();
  const field = await within(popup()!).findByRole('textbox', { name: 'Reply to the agent' }, { timeout: 10_000 });
  // The field takes the keyboard in an effect, after it is drawn.
  await waitFor(() => expect(field).toHaveFocus());
});

it('a page that cannot load leaves a note in the popup, which still closes', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(none);
  const keys = await show();
  press(agent());
  gate.fail();
  expect(await within(popup()!).findByRole('alert')).toBeVisible();
  expect(logged).toHaveBeenCalled();
  expect(within(popup()!).getByRole('button', { name: 'Open in a tab' })).toBeVisible();
  expect(escape(keys)).toBe(true);
  expect(popup()).toBeNull();
  press(document.querySelector<HTMLElement>('.board-chip')!);
  expect(await within(popup()!).findByRole('alert')).toBeVisible();
  press(within(popup()!).getByRole('button', { name: 'Close the exchange' }));
  expect(popup()).toBeNull();
});
