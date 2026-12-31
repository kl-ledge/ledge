import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useCallback, useMemo, type JSX } from 'react';
import { daemonStore, type DaemonClient } from '@ledge/fleet';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import { setPack } from '@ledge/ui/pack';
import type { ClientMessage, Projects, Session, SessionLink, Task, ThreadItem } from '@ledge/protocol';
import './pointer';
import { fakeBackend, fakeSurface, type FakeSurface } from './term-fakes';
import type { Decisions } from '../src/fleet/decisions';
import { LangProvider } from '../src/i18n/lang';
import type { SessionActions } from '../src/manage/useSessionActions';
import { mainOrder } from '../src/nav/agents';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import { initialNav, type NavState } from '../src/nav/state';
import { useKeys } from '../src/nav/useKeys';
import { setDefaultView } from '../src/session/defaultView';
import { loadWorkspace, PairPlace, SessionPlace } from '../src/session/lazy';
import { createSessionMemory, type SessionMemory } from '../src/session/memory';
import type { SessionPrefs, SessionView } from '../src/session/prefs';
import type { PtyBackend } from '../src/term/backend';
import { agentTabId, TermStore } from '../src/term/store';
import { TermStoreContext } from '../src/term/useTerms';
import { TabPlaceContext } from '../src/workspace/tabPlace';
import { Board, type BoardProps } from '../src/atelier/constellation/Board';
import { popupPlace, popupSize } from '../src/atelier/constellation/popupPlace';

const env = vi.hoisted(() => ({ backend: null as PtyBackend | null }));
vi.mock('../src/term/backend', () => ({ ptyBackend: () => env.backend }));

const PROJECTS: Projects = { projects: ['shop', 'docs'].map((id, i) => ({ id, name: id === 'shop' ? 'Shop' : 'Docs', color: i ? 'amber' as const : 'blue' as const, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] })), rules: [] };
const projectIdOf = (s: Session) => PROJECTS.projects.find(p => s.cwd === `/w/${p.id}`)?.id ?? null;
const soon = () => new Date().toISOString();
const session = (name: string, extra: Partial<Session> = {}) => fakeSession(`local:${name.toLowerCase()}`, { name, cwd: '/w/shop', state: 'idle', source: 'launcher', tmuxSession: `t-${name}`, topic: `${name}'s work`, lastActivityAt: soon(), ...extra });
const TEAM = [session('Ada', { state: 'working' }), session('Ben'), session('Cleo', { cwd: '/w/docs' })];
const LINKS: SessionLink[] = [{ a: 'local:ada', b: 'local:ben', n: 3, at: soon() }];
const said = (id: string, text: string): ThreadItem => ({ kind: 'prompt', id, at: soon(), turn: 1, text });

const sent: ClientMessage[] = [];
const heard = new Set<unknown>();
const MACHINES = [{ id: 'local', daemon: { version: '1', install: 'npm', systemd: true } }];
const NO_HOLDERS = new Map<string, string>();
const client = {
  send: (m: ClientMessage) => { sent.push(m); }, on: () => () => {}, onStatus: () => () => {},
  onMessage: (fn: unknown) => { heard.add(fn); return () => { heard.delete(fn); }; },
  fleet: { machines: () => MACHINES, subscribe: () => () => {}, contextNear: () => 0.8, terminalHolders: () => NO_HOLDERS, releaseTerminal() {}, retry() {} }
} as unknown as DaemonClient;
const decisions = { busy: () => false, landed: null, decide: vi.fn(() => true), reply: vi.fn(() => true), answer: vi.fn() } as unknown as Decisions;
const actions = { request: vi.fn(), resume: vi.fn(), restore: vi.fn(), pending: null, confirm: vi.fn(), cancel: vi.fn(), allowed: () => true };
const menu = { menu: null, open: vi.fn(), rename: vi.fn(), terminal: vi.fn() };
const filing = { seated: null, carry: vi.fn(), canFile: () => true, file: vi.fn() };
const dispatch = vi.fn(), onOpenTab = vi.fn();
const HOME = initialNav({ helpers: true, paused: false } as Parameters<typeof initialNav>[0]);
const WAITS = new Map(), none = () => {};

let keys: ScreenKeys, memory: SessionMemory, store: TermStore;
const prefsOf = (view: SessionView): SessionPrefs => ({ view, terminal: false, split: 0.5, termWidth: 0.4 });
/** A session's page, as the app mounts it in a tab or in the popup. */
function Place({ session, helper, view, onView, compact }: { session: Session; helper?: string; view: SessionView; onView(v: SessionView): void; compact?: true }): JSX.Element {
  const nav = useMemo((): NavState => ({ ...HOME, place: { kind: 'session', id: session.id, ...(helper !== undefined && { helper }), view: 'atelier', project: 'all' } }), [session.id, helper]);
  const prefs = useMemo(() => prefsOf(view), [view]);
  const setPrefs = useCallback((fn: (p: SessionPrefs) => SessionPrefs) => onView(fn(prefs).view), [prefs, onView]);
  return <SessionPlace client={client} session={session} nav={nav} dispatch={dispatch} decisions={decisions} waits={WAITS} memory={memory} notify={none} actions={actions as unknown as SessionActions}
    prefs={prefs} setPrefs={setPrefs} onRevealCurrent={none} {...(compact ? { compact } : { ide: true })} />;
}
const renderChat: BoardProps['renderChat'] = o => <Place {...o} compact />;
const renderPair: BoardProps['renderPair'] = o => <PairPlace client={client} {...o} />;

interface Given extends Partial<Omit<BoardProps, 'sessions'>> { /** This session is open in a tab beside the board. */ tab?: { session: Session; view: SessionView } }
let listen: ReturnType<typeof useKeys>;
function Keys({ sessions }: { sessions: readonly Session[] }): null { listen = useKeys(dispatch, { state: HOME, order: sessions, screen: keys, undo: () => false, atelier: true }); return null; }
const TAB = { key: 'session:ada', group: 'g2', visible: true, active: false }, ATELIER = { key: 'atelier', group: 'g1', visible: true, active: true };
const app = (sessions: readonly Session[] = TEAM, { tab, ...o }: Given = {}) => (
  <LangProvider lang="en"><TermStoreContext.Provider value={store}><ScreenKeysContext value={keys}>
    <Keys sessions={sessions} />
    {tab && <TabPlaceContext value={TAB}><div data-testid="tab"><Place session={tab.session} view={tab.view} onView={none} /></div></TabPlaceContext>}
    <TabPlaceContext value={ATELIER}>
      <Board nav={HOME} dispatch={dispatch} sessions={sessions} projects={PROJECTS} order={mainOrder(sessions.filter(s => !s.archivedAt), PROJECTS)} projectIdOf={projectIdOf} filing={filing as unknown as BoardProps['filing']}
        actions={actions} menu={menu as unknown as BoardProps['menu']} links={LINKS} renderChat={renderChat} renderPair={renderPair} onOpenTab={onOpenTab} canShowScreen={() => true} machines={[{ id: 'local', ready: true }]} {...o} />
    </TabPlaceContext>
  </ScreenKeysContext></TermStoreContext.Provider></LangProvider>
);
const agent = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const popup = () => screen.queryByRole('dialog');
const inside = () => within(screen.getByRole('dialog'));
const field = () => inside().getByRole('textbox', { name: 'Reply to the agent' });
const stage = () => screen.getByRole('region', { name: 'Atelier' });
/** What a mouse does: the press takes the focus, the release clicks. */
const click = (el: Element) => {
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, buttons: 1, clientX: 100, clientY: 100 });
  const to = el.closest<HTMLElement>('button,textarea,[tabindex]');
  act(() => { if (to) to.focus(); else (document.activeElement as HTMLElement | null)?.blur(); });
  fireEvent.pointerUp(el, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
  fireEvent.click(el, { detail: 1, clientX: 100, clientY: 100 });
};
const press = (key: string, more: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });
const tick = () => act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
const threads = (map: Record<string, ThreadItem[]>) => act(() => { for (const [id, items] of Object.entries(map)) daemonStore.apply({ type: 'session.thread', id, items } as never); });

beforeEach(async () => {
  localStorage.clear(); sent.length = 0; heard.clear(); vi.clearAllMocks(); setDefaultView('thread');
  keys = { current: null }; memory = createSessionMemory();
  env.backend = fakeBackend();
  store = new TermStore({ backend: env.backend, surface: fakeSurface, shellArgv: id => ['sh', id], agentArgv: id => ['ledge', 'attach', id], shellPlace: () => ({ dir: '~', remote: false }) });
  await loadWorkspace();
});
afterEach(async () => { cleanup(); act(() => { daemonStore.reset(); }); await new Promise(done => setTimeout(done, 0)); });

describe('one popup', () => {
  it('opens beside the agent and closes on the same agent, the floor, the cross, Escape', () => {
    render(app());
    const ways = [() => click(agent('Ada')), () => click(document.querySelector('.board-dots')!), () => click(inside().getByRole('button', { name: 'Close the chat' })), () => press('Escape')];
    for (const way of ways) {
      click(agent('Ada'));
      expect(popup()).toHaveAccessibleName("Ada's chat");
      expect(agent('Ada')).toHaveAttribute('aria-expanded', 'true');
      way();
      expect(popup()).toBeNull();
      expect(agent('Ada')).toHaveAttribute('aria-expanded', 'false');
      expect(agent('Ada')).toHaveFocus();
    }
  });

  it('panning keeps it open', () => {
    render(app());
    click(agent('Ada'));
    const floor = document.querySelector('.board-dots')!;
    fireEvent.pointerDown(floor, { pointerId: 1, button: 0, buttons: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: 160, clientY: 130 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    fireEvent.click(floor, { detail: 1 });
    expect(popup()).not.toBeNull();
  });

  it('text selected in it and released on the floor keeps it open', () => {
    render(app());
    click(agent('Ada'));
    fireEvent.pointerDown(popup()!, { pointerId: 1, button: 0, buttons: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    // The browser's click goes to what holds both ends.
    fireEvent.click(stage(), { detail: 1 });
    expect(popup()).not.toBeNull();
    click(document.querySelector('.board-dots')!);
    expect(popup()).toBeNull();
  });

  it('another agent replaces it', () => {
    render(app());
    click(agent('Ada')); click(agent('Ben'));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(popup()).toHaveAccessibleName("Ben's chat");
    expect(popup()).toContainElement(document.activeElement as HTMLElement);
  });

  it('a message between the press and the release keeps the click', () => {
    const { rerender } = render(app());
    const el = agent('Ada');
    fireEvent.pointerDown(el, { pointerId: 1, button: 0, buttons: 1, clientX: 5, clientY: 5 });
    rerender(app(TEAM.map(s => (s.name === 'Ada' ? { ...s, state: 'waiting_input' as const, lastMessage: { id: 'm1', to: 'Ben', peer: 'ben', summary: 'Ready', at: soon() } } : s))));
    fireEvent.pointerUp(el, { pointerId: 1 });
    expect(agent('Ada')).toBe(el);
    fireEvent.click(el, { detail: 1 });
    expect(popup()).toHaveAccessibleName("Ada's chat");
  });

  describe('what runs, on one line over the reply field (docs/mockups/petit-chat-travail, A)', () => {
    const since = new Date(Date.now() - 65 * 60_000).toISOString();
    const background = [{ id: 'c1', label: 'pnpm test:e2e', since }, { id: 'c2', label: 'pnpm dev', since }];
    const helpers = [{ id: 'h1', kind: 'Explore', task: 'Look', state: 'working' as const }, { id: 'h2', kind: 'Plan', task: 'Cut', state: 'working' as const }];
    const both = (extra: Partial<Session> = {}) => session('Ada', { state: 'working', helpers, background, ...extra });
    const chip = (name: string | RegExp) => inside().getByRole('button', { name });
    const list = (name: string) => inside().queryByRole('region', { name });

    it('counts them, and opens nor pushes anything by itself', () => {
      render(app([both()]));
      click(agent('Ada'));
      expect(chip('2 subagents')).toHaveAttribute('aria-expanded', 'false');
      expect(chip('2 commands')).toHaveAttribute('aria-expanded', 'false');
      expect(inside().queryByText('pnpm dev')).toBeNull();
      expect(document.querySelector('.board-popup .sa-dock')).toBeNull();
    });

    it('opens one list at a time, and a second click closes it', () => {
      render(app([both()]));
      click(agent('Ada'));
      click(chip('2 commands'));
      expect(within(list('Background commands')!).getAllByRole('listitem')).toHaveLength(2);
      click(chip('2 subagents'));
      expect(list('Background commands')).toBeNull();
      expect(within(list('Active subagents')!).getAllByRole('listitem')).toHaveLength(2);
      click(chip('2 subagents'));
      expect(list('Active subagents')).toBeNull();
    });

    it('closes on Escape before the chat does, and on a press elsewhere', () => {
      render(app([both()]));
      click(agent('Ada'));
      click(chip('2 commands'));
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(list('Background commands')).toBeNull();
      expect(popup()).not.toBeNull();
      click(chip('2 commands'));
      fireEvent.pointerDown(inside().getByRole('textbox'));
      expect(list('Background commands')).toBeNull();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(popup()).toBeNull();
    });

    it('gives the focus back to its count when the list goes with it', () => {
      render(app([both()]));
      click(agent('Ada'));
      click(chip('2 subagents'));
      within(list('Active subagents')!).getAllByRole('button')[0]!.focus();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(chip('2 subagents')).toHaveFocus();
    });

    it('says a subagent waits for the approval, first in the list', () => {
      render(app([both({ helpers: [helpers[0]!, { ...helpers[1]!, state: 'waiting_permission' }] })]));
      click(agent('Ada'));
      click(chip('2 subagents, 1 waits for your approval'));
      expect(within(list('Active subagents')!).getAllByRole('listitem')[0]).toHaveTextContent('Plan');
    });

    it("a subagent's row asks for its thread", () => {
      render(app([both()]));
      click(agent('Ada'));
      click(chip('2 subagents'));
      click(within(list('Active subagents')!).getAllByRole('button')[0]!);
      expect(list('Active subagents')).toBeNull();
      expect(dispatch).toHaveBeenCalledWith({ type: 'open', id: 'local:ada', helper: 'h1' });
    });

    it('goes with the last one, and a list never comes back open', () => {
      const { rerender } = render(app([both()]));
      click(agent('Ada'));
      click(chip('2 commands'));
      rerender(app([session('Ada')]));
      expect(document.querySelector('.work-line')).toBeNull();
      rerender(app([both()]));
      expect(chip('2 commands')).toHaveAttribute('aria-expanded', 'false');
    });

    it('is walked with Tab: the list comes after its count, and leaving both closes it', () => {
      render(app([both()]));
      click(agent('Ada'));
      click(chip('2 subagents'));
      const row = within(list('Active subagents')!).getAllByRole('button')[0]!;
      expect(chip('2 subagents').compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      act(() => row.focus());
      expect(list('Active subagents')).not.toBeNull();
      act(() => inside().getByRole('textbox').focus());
      expect(list('Active subagents')).toBeNull();
    });

    it('gives the focus to the reply field when what it lists ends', () => {
      const { rerender } = render(app([both()]));
      click(agent('Ada'));
      click(chip('2 subagents'));
      act(() => within(list('Active subagents')!).getAllByRole('button')[0]!.focus());
      rerender(app([both({ helpers: [] })]));
      expect(inside().getByRole('textbox')).toHaveFocus();
      click(chip('2 commands'));
      act(() => chip('2 commands').focus());
      rerender(app([both({ helpers: [], background: [] })]));
      expect(inside().getByRole('textbox')).toHaveFocus();
    });
  });

  it("a helper's thread, then its parent's with a click on the agent", () => {
    render(app([session('Ada', { state: 'working', helpers: [{ id: 'h1', kind: 'Explore', task: 'Look', state: 'working' }] })]));
    click(document.querySelector('button.board-moon')!);
    expect(popup()).toHaveTextContent('Subagent Explore');
    expect(document.querySelector('.session-page')).toHaveAttribute('data-helper', 'h1');
    click(agent('Ada'));
    expect(document.querySelector('.session-page')).not.toHaveAttribute('data-helper');
    click(agent('Ada'));
    expect(popup()).toBeNull();
  });

  it('a filter that hides its agent closes it for good', () => {
    const { rerender } = render(app());
    click(agent('Cleo'));
    rerender(app(TEAM, { nav: { ...HOME, place: { kind: 'overview', view: 'atelier', project: 'shop' } } }));
    expect(popup()).toBeNull();
    rerender(app());
    expect(popup()).toBeNull();
  });

  it('leaves nothing behind: no listener, no screen', async () => {
    render(app());
    const before = heard.size;
    click(agent('Ada'));
    expect(heard.size).toBeGreaterThan(before);
    click(inside().getByRole('tab', { name: 'Terminal' }));
    await tick();
    expect(store.viewerOf('local:ada')).toBe('atelier-popup:local:ada');
    click(agent('Ada'));
    await act(async () => { await new Promise(done => setTimeout(done, 20)); });
    expect(heard.size).toBe(before);
    expect(store.viewerOf('local:ada')).toBeNull();
  });
});

describe('the keyboard', () => {
  it('Escape closes the slash menu first', () => {
    render(app());
    click(agent('Ben'));
    fireEvent.change(field(), { target: { value: '/' } });
    act(() => field().focus());
    press('Escape');
    expect(popup()).not.toBeNull();
    press('Escape');
    expect(popup()).toBeNull();
    expect(memory.get('local:ben').draft).toBe('/');
  });

  it('Escape in Terminal does not close it', async () => {
    render(app());
    click(agent('Ada'));
    click(inside().getByRole('tab', { name: 'Terminal' }));
    await tick();
    const { host } = store.surface(agentTabId('local:ada')) as FakeSurface;
    expect(popup()).toContainElement(host);
    host.tabIndex = -1;
    act(() => host.focus());
    press('Escape');
    expect(popup()).not.toBeNull();
  });

  it('a held Escape closes one thing', () => {
    render(app());
    click(agent('Ben'));
    press('Escape', { repeat: true });
    expect(popup()).not.toBeNull();
  });

  it('focus goes in and comes back', () => {
    render(app());
    act(() => agent('Ada').focus());
    click(agent('Ada'));
    expect(field()).toHaveFocus();
    press('Escape');
    expect(agent('Ada')).toHaveFocus();
  });

  it('a focus that went elsewhere stays there', () => {
    render(app());
    click(agent('Ada'));
    act(() => agent('Cleo').focus());
    press('Escape');
    expect(popup()).toBeNull();
    expect(agent('Cleo')).toHaveFocus();
  });

  it("no key pressed in it is the board's", () => {
    render(app());
    click(agent('Ada'));
    for (const key of ['e', 'j', 't', 'Delete', '+', '0']) press(key);
    act(() => popup()!.focus());
    const before = document.querySelector<HTMLElement>('.board-world')!.style.transform;
    for (const key of ['e', 'j', 't', 'Delete', 'F2', '+']) press(key);
    expect(actions.request).not.toHaveBeenCalled();
    expect(menu.terminal).not.toHaveBeenCalled();
    expect(popup()).toHaveFocus();
    expect(document.querySelector<HTMLElement>('.board-world')!.style.transform).toBe(before);
  });

  it("a focus lost inside is not the board's either", () => {
    render(app());
    click(agent('Ada'));
    act(() => (document.activeElement as HTMLElement).blur());
    for (const key of ['e', 'j', 'Delete']) press(key);
    expect(actions.request).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
    press('Escape');
    expect(popup()).toBeNull();
  });

  it("a decision waiting takes Y and N, as on its page", () => {
    render(app([session('Ada', { state: 'waiting_permission', pending: { kind: 'permission', text: 'npm test', source: 'hook' } })]));
    click(agent('Ada'));
    press('y');
    expect(decisions.decide).toHaveBeenCalledWith(expect.objectContaining({ id: 'local:ada' }), 'accept');
  });
});

describe('the view and the draft', () => {
  it('starts on the default view and forgets a change once closed', () => {
    setDefaultView('terminal');
    render(app());
    const tab = (name: string) => inside().getByRole('tab', { name });
    click(agent('Ada'));
    expect(tab('Terminal')).toHaveAttribute('aria-selected', 'true');
    click(tab('Thread'));
    expect(tab('Thread')).toHaveAttribute('aria-selected', 'true');
    click(agent('Ada')); click(agent('Ada'));
    expect(tab('Terminal')).toHaveAttribute('aria-selected', 'true');
  });

  it('« Open in a tab » takes the view with it and closes the popup', () => {
    render(app());
    click(agent('Ada'));
    click(inside().getByRole('tab', { name: 'Terminal' }));
    click(inside().getByRole('button', { name: 'Open in a tab' }));
    expect(onOpenTab).toHaveBeenCalledWith({ session: expect.objectContaining({ id: 'local:ada' }), view: 'terminal' });
    expect(popup()).toBeNull();
  });

  it('a draft typed in the popup shows in the open tab, and back', () => {
    render(app(TEAM, { tab: { session: TEAM[0]!, view: 'thread' } }));
    click(agent('Ada'));
    const tab = within(screen.getByTestId('tab')).getByRole('textbox', { name: 'Reply to the agent' });
    fireEvent.change(field(), { target: { value: 'Look here' } });
    expect(tab).toHaveValue('Look here');
    fireEvent.change(tab, { target: { value: 'Look there' } });
    expect(field()).toHaveValue('Look there');
    press('Escape'); click(agent('Ada'));
    expect(field()).toHaveValue('Look there');
  });

  it('a terminal shown in a tab offers « Show here », and goes back to the tab at its size', async () => {
    render(app(TEAM, { tab: { session: TEAM[0]!, view: 'terminal' } }));
    await tick();
    const surface = store.surface(agentTabId('local:ada')) as FakeSurface, tab = screen.getByTestId('tab');
    expect(tab).toContainElement(surface.host);
    click(agent('Ada'));
    click(inside().getByRole('tab', { name: 'Terminal' }));
    await tick();
    expect(tab).toContainElement(surface.host);
    // The popup's own arrival on the view has had its frame.
    await act(async () => { await new Promise(done => setTimeout(done, 40)); });
    const focused = surface.focuses;
    click(inside().getByRole('button', { name: 'Show here' }));
    await act(async () => { await new Promise(done => setTimeout(done, 40)); });
    expect(popup()).toContainElement(surface.host);
    expect(surface.focuses).toBeGreaterThan(focused);
    const fits = surface.fits;
    click(inside().getByRole('button', { name: 'Close the chat' }));
    await act(async () => { await new Promise(done => setTimeout(done, 20)); });
    expect(tab).toContainElement(surface.host);
    expect(surface.fits).toBeGreaterThan(fits);
  });
});

describe('the session read stays', () => {
  const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
  it('the session ends while the reader types: the popup and the draft stay', () => {
    const { rerender } = render(app());
    click(agent('Ada')); type('One more thing');
    rerender(app(TEAM.map(s => (s.name === 'Ada' ? { ...s, state: 'exited' as const } : s))));
    expect(popup()).toHaveTextContent('Done');
    expect(field()).toHaveValue('One more thing');
    rerender(app(TEAM.slice(1), { archived: [{ ...TEAM[0]!, state: 'exited', archivedAt: soon() }] }));
    expect(popup()).toHaveAccessibleName("Ada's chat");
    expect(agent('Ada')).toHaveAttribute('aria-expanded', 'true');
    expect(memory.get('local:ada').draft).toBe('One more thing');
    press('Escape');
    expect(screen.queryByRole('button', { name: /^Ada,/ })).toBeNull();
  });

  it('a relay arrives while the old session is read: one seat, the popup offers the new one', () => {
    const { rerender } = render(app());
    click(agent('Ada')); type('Wait');
    const abe = session('Abe', { state: 'working', relieves: { id: 'local:ada', name: 'Ada', at: soon() } });
    const old = { ...TEAM[0]!, state: 'exited' as const };
    for (const [left, archived] of [[[old], []], [[], [{ ...old, archivedAt: soon() }]]]) {
      rerender(app([...left!, abe, ...TEAM.slice(1)], { archived }));
      expect(popup()).toHaveAccessibleName("Ada's chat");
      expect(popup()).toHaveTextContent('Handover');
      expect(screen.queryByRole('button', { name: /^Ada,/ })).toBeNull();
      expect(document.querySelectorAll('.board-agent')).toHaveLength(3);
      expect(agent('Abe')).toHaveAttribute('aria-expanded', 'true');
    }
    click(inside().getByRole('button', { name: "Open Abe's chat" }));
    expect(popup()).toHaveAccessibleName("Abe's chat");
    expect(inside().queryByRole('button', { name: /Open Abe/ })).toBeNull();
  });

  it('its machine goes offline: the popup says so and stays', () => {
    const { rerender } = render(app());
    click(agent('Ada'));
    rerender(app(TEAM.map(s => (s.name === 'Ada' ? { ...s, offline: true } : s))));
    expect(popup()!.querySelector('.board-popup-state')).toHaveTextContent('Offline');
  });

  // Its machine answers for itself: it may come back with no session at all, or keep others of its own meanwhile.
  it.each([['with others', TEAM.slice(1)], ['with nobody', []]])('offline, then out of the lists: it stays, offline, until its machine is back without it, %s', (_, left) => {
    const away = { machines: [{ id: 'local', ready: false }, { id: 'dev', ready: true }] };
    const { rerender } = render(app());
    click(agent('Ada')); type('Later');
    rerender(app(TEAM.map(s => ({ ...s, offline: true })), away));
    rerender(app(TEAM.slice(1).map(s => ({ ...s, offline: true })), away));
    expect(popup()!.querySelector('.board-popup-state')).toHaveTextContent('Offline');
    expect(agent('Ada')).toHaveAttribute('aria-expanded', 'true');
    rerender(app(left));
    expect(popup()).toBeNull();
    expect(memory.get('local:ada').draft).toBe('Later');
  });

  it('Escape closes it in a detached window too, but not from the terminal', () => {
    const frame = document.body.appendChild(document.createElement('iframe')), other = frame.contentDocument!;
    try {
      render(createPortal(<div className="ide-atelier">{app()}</div>, other.body));
      listen(frame.contentWindow!);
      const open = () => other.querySelector('.board-popup');
      fireEvent.click(other.querySelector('[data-agent="local:ada"], [data-agent="ada"]')!);
      expect(open()).not.toBeNull();
      const shell = open()!.appendChild(other.createElement('div'));
      shell.setAttribute('data-terminal', ''); shell.tabIndex = 0; shell.focus();
      fireEvent.keyDown(shell, { key: 'Escape' });
      expect(open()).not.toBeNull();
      shell.blur();
      fireEvent.keyDown(open()!, { key: 'Escape' });
      expect(open()).toBeNull();
    } finally { cleanup(); frame.remove(); }
  });

  it('deleted, it closes for good, whether another session has its seat or not', () => {
    const abe = session('Abe', { relieves: { id: 'local:ada', name: 'Ada', at: soon() } });
    for (const heirs of [[], [abe]]) {
      const { rerender } = render(app([...heirs, ...TEAM]));
      if (heirs.length) { rerender(app(TEAM)); click(agent('Ada')); rerender(app([...TEAM, ...heirs])); } else click(agent('Ada'));
      expect(popup()).toHaveAccessibleName("Ada's chat");
      rerender(app([...heirs, ...TEAM.slice(1)]));
      expect(popup()).toBeNull();
      expect(screen.queryByRole('button', { name: /^Ada,/ })).toBeNull();
      rerender(app([...heirs, ...TEAM]));
      expect(popup()).toBeNull();
      cleanup();
    }
  });
});

describe('an exchange', () => {
  const talk = () => threads({
    'local:ada': [said('p', 'Go'), { kind: 'sent', id: 's1', at: '2026-12-30T10:00:00.000Z', turn: 1, to: 'Ben', peer: 'ben', summary: 'The list', text: 'It is ready.', status: 'read', received: 'r1' }],
    'local:ben': [{ kind: 'received', id: 'r1', at: '2026-12-30T10:00:01.000Z', turn: 1, from: 'Ada', peer: 'ada', sent: 's1', text: 'It is ready.' }, { kind: 'sent', id: 's2', at: '2026-12-30T10:01:00.000Z', turn: 1, to: 'Ada', peer: 'ada', text: 'Thank you.', status: 'delivered' }]
  });
  it('a count opens the exchange of the two', async () => {
    act(() => { daemonStore.apply({ type: 'snapshot', sessions: TEAM } as never); });
    render(app());
    talk();
    const chip = document.querySelector<HTMLElement>('.board-chip')!;
    click(chip);
    expect(popup()).toHaveAccessibleName('Exchange between Ada and Ben');
    await waitFor(() => expect(inside().getAllByRole('article')).toHaveLength(2));
    // No open task between them: on their messages.
    expect(inside().getByRole('tab', { name: 'Messages' })).toHaveAttribute('aria-selected', 'true');
    expect(popup()).not.toHaveTextContent('today');
    // Logos, as on the board: no mascot.
    expect(popup()!.querySelectorAll('.conv-who .logo')).toHaveLength(2);
    expect(popup()!.querySelector('.conv-who [class*="bot"]')).toBeNull();
    expect(inside().getAllByRole('article').map(a => a.textContent)).toEqual([expect.stringContaining('It is ready.'), expect.stringContaining('Thank you.')]);
    press('Escape');
    expect(popup()).toBeNull();
    expect(chip).toHaveFocus();
  });

  it("wears the pack's icon, else the provider's logo: a mascot cannot be read that small", async () => {
    act(() => { daemonStore.apply({ type: 'snapshot', sessions: TEAM } as never); });
    render(app());
    talk();
    click(document.querySelector('.board-chip')!);
    await waitFor(() => expect(inside().getAllByRole('article')).toHaveLength(2));
    const pictures = () => [...new Set([...popup()!.querySelectorAll('.conv-who img, .board-popup-head img')].map(i => i.getAttribute('src')))];
    const pack = { id: 'p', name: 'P', mascots: { claude: { rest: 'blob:http://x/pet' } } };
    try {
      expect(pictures()).toEqual([]);
      act(() => setPack(pack as unknown as Parameters<typeof setPack>[0]));
      expect(document.querySelector('.board-pet')).toHaveAttribute('src', 'blob:http://x/pet');
      expect(pictures()).toEqual([]);
      expect(popup()!.querySelectorAll('.conv-who .logo > svg')).toHaveLength(2);
      act(() => setPack({ ...pack, icons: { claude: 'blob:http://x/icon' } } as unknown as Parameters<typeof setPack>[0]));
      expect(pictures()).toEqual(['blob:http://x/icon']);
    } finally { act(() => setPack(null)); }
  });

  it("leads to each one's chat", () => {
    render(app());
    click(document.querySelector('.board-chip')!);
    click(inside().getByRole('button', { name: "Open Ben's chat" }));
    expect(popup()).toHaveAccessibleName("Ben's chat");
  });
});

describe('the open tasks', () => {
  const before = (min: number) => new Date(Date.now() - min * 60_000 - 1000).toISOString();
  const task = (id: string, title: string, giver: string, owner: string, o: Partial<Task> = {}): Task =>
    ({ id, title, text: `${title}, in detail.`, giver, giverName: giver.replace('local:', ''), owner, ownerName: owner.replace('local:', ''), state: 'open', at: before(25), updatedAt: before(1), log: [{ at: before(25), by: 'x', what: 'given', op: 'give' }], ...o });
  const A = 'local:ada', B = 'local:ben', C = 'local:cleo';
  const taken = (min: number): Partial<Task> => ({ state: 'taken', log: [{ at: before(25), by: 'x', what: 'given', op: 'give' }, { at: before(min), by: 'x', what: 'taken', op: 'take' }] });
  const TASKS = [task('t1', 'Write the page', A, B, taken(8)), task('t2', 'Read it again', B, A), task('t3', 'Old one', A, B, { state: 'done' }), task('t4', 'Elsewhere', C, B)];
  const groups = () => [...popup()!.querySelectorAll('.board-tasks h3')].map(h => h.textContent);
  const titles = () => [...popup()!.querySelectorAll('.board-task b')].map(b => b.textContent);
  const tab = (name: string) => inside().getByRole('tab', { name });

  it('come first in an exchange, those under way before the others, each with its detail', () => {
    render(app(TEAM, { tasks: TASKS }));
    click(screen.getByRole('button', { name: 'Ada and Ben: 1 running, 1 waiting' }));
    expect(tab('Tasks 2')).toHaveAttribute('aria-selected', 'true');
    expect(groups()).toEqual(['Running, 1', 'Waiting, 1']);
    expect(titles()).toEqual(['Write the page', 'Read it again']);
    expect([...popup()!.querySelectorAll('.board-task small')].map(s => s.textContent)).toEqual(['ada to ben · taken 8 min ago', 'ben to ada · given 25 min ago']);
    const row = popup()!.querySelector('details')!;
    expect(row.open).toBe(false);
    expect(row).toHaveTextContent('Write the page, in detail.');
    click(tab('Messages'));
    expect(popup()!.querySelector('.board-tasks')).toBeNull();
  });

  it('an exchange open on its tasks stays there when the last one ends', () => {
    const { rerender } = render(app(TEAM, { tasks: [TASKS[0]!] }));
    click(screen.getByRole('button', { name: /^Ada and Ben:/ }));
    rerender(app(TEAM, { tasks: [{ ...TASKS[0]!, state: 'done' }] }));
    expect(tab('Tasks')).toHaveAttribute('aria-selected', 'true');
    expect(popup()).toHaveTextContent('No task running or waiting.');
  });

  it("an agent's chat has no tab for them: the line between two agents shows them", () => {
    render(app(TEAM, { tasks: TASKS }));
    click(agent('Ben'));
    expect(inside().getAllByRole('tab').map(x => x.textContent)).toEqual(['Thread', 'Terminal']);
    act(() => tab('Thread').focus());
    press('ArrowRight');
    expect(tab('Terminal')).toHaveAttribute('aria-selected', 'true');
  });

  it('the arrows go through the tabs, and take the focus along', () => {
    render(app(TEAM, { tasks: TASKS }));
    click(screen.getByRole('button', { name: /^Ada and Ben:/ }));
    act(() => tab('Tasks 2').focus());
    press('ArrowLeft');
    expect(tab('Messages')).toHaveFocus();
    press('ArrowRight');
    expect(tab('Tasks 2')).toHaveFocus();
    expect(groups()).toEqual(['Running, 1', 'Waiting, 1']);
  });

  // The fleet knows the local daemon's tasks alone: nothing is told of another machine's, not even that there are none.
  const far = session('Nas', { machineId: 'srv', machineName: 'NAS' });
  far.id = 'srv:nas';

  it.each([['srv:nas', B], [B, 'srv:nas']])('an exchange with one is its messages alone, without tabs (%s, %s)', (a, b) => {
    const { container } = render(app([...TEAM, far], { links: [{ a, b, n: 3, at: soon() }], tasks: TASKS }));
    click(screen.getByRole('button', { name: /^Read the exchange between .*Nas/ }));
    expect(container.ownerDocument.querySelector('.board-popup.is-pair')).not.toBeNull();
    expect(inside().queryByRole('tab')).toBeNull();
    expect(popup()).not.toHaveTextContent('No task running or waiting.');
    expect(popup()!.querySelector('.board-popup-body')!.childElementCount).toBeGreaterThan(0);
  });

  it("a relieved session's go to the one drawn in its place", () => {
    const heir = session('Zed', { relieves: { id: B, name: 'Ben', at: soon() }, state: 'working' });
    render(app([...TEAM.map(s => (s.name === 'Ben' ? { ...s, state: 'exited' as const } : s)), heir], { tasks: [TASKS[0]!] }));
    click(screen.getByRole('button', { name: /^(Ada and Zed|Zed and Ada): 1 running/ }));
    expect(tab('Tasks 1')).toBeVisible();
  });
});

describe('beside its agent', () => {
  it('the board slides just enough, the popup follows the camera without a draw', () => {
    const sizes = [vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700), vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)];
    try {
      const drawn = vi.fn(renderChat);
      render(app(TEAM, { nav: { ...HOME, paused: true }, renderChat: drawn }));
      click(agent('Cleo'));
      const world = () => /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(document.querySelector<HTMLElement>('.board-world')!.style.transform)!.slice(1).map(Number) as [number, number, number];
      const place = () => /(-?\d+)px (-?\d+)px/.exec(popup()!.style.translate)!.slice(1).map(Number) as [number, number];
      const middle = () => { const node = agent('Cleo').parentElement!, [x, , s] = world(); return (parseFloat(node.parentElement!.style.left) + parseFloat(node.style.left)) * s + x; };
      const [x] = place(), at = middle();
      expect(x).toBeGreaterThanOrEqual(14); expect(x + 480).toBeLessThanOrEqual(686);
      // Its circle, then the space for the tail.
      expect(popup()!.dataset.side).toBe('right');
      expect(x - at).toBeGreaterThanOrEqual(36 * world()[2] + 13);
      const calls = drawn.mock.calls.length, env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
      env.IS_REACT_ACT_ENVIRONMENT = false;
      // Towards the side with room: at the stage's edge it stays whole.
      const seen = [40, -80].map(deltaX => { document.querySelector('.board-stage')!.dispatchEvent(new WheelEvent('wheel', { deltaX, bubbles: true, cancelable: true })); return place()[0]; });
      env.IS_REACT_ACT_ENVIRONMENT = true;
      expect(seen.some(to => to !== x)).toBe(true);
      expect(drawn.mock.calls.length).toBe(calls);
    } finally { for (const spy of sizes) spy.mockRestore(); }
  });
});

describe('the stage changes size', () => {
  const observed: { el: Element; fn: () => void }[] = [];
  const size = { w: 1200, h: 800 };
  beforeEach(() => {
    observed.length = 0; Object.assign(size, { w: 1200, h: 800 });
    vi.stubGlobal('ResizeObserver', class { constructor(private fn: () => void) {} observe(el: Element) { observed.push({ el, fn: this.fn }); } unobserve() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.w);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.h);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const resize = (w: number) => act(() => { size.w = w; for (const o of observed) if (o.el === stage()) o.fn(); });
  const middle = () => {
    const [x, , s] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(document.querySelector<HTMLElement>('.board-world')!.style.transform)!.slice(1).map(Number) as [number, number, number];
    const node = agent('Cleo').parentElement!;
    return (parseFloat(node.parentElement!.style.left) + parseFloat(node.style.left)) * s + x;
  };
  /** Slides the board as a wheel does: it is no longer fitted. */
  const bring = (x: number) => act(() => { stage().dispatchEvent(new WheelEvent('wheel', { deltaX: middle() - x, bubbles: true, cancelable: true })); });
  const left = () => Number(/(-?\d+)px/.exec(popup()!.style.translate)![1]);

  it('narrower, on a board moved by hand: the popup takes the side that is free', () => {
    render(app());
    click(agent('Cleo'));
    bring(675);
    expect(popup()!.dataset.side).toBe('right');
    resize(900);
    expect(middle()).toBeCloseTo(675, 0);
    expect(popup()!.dataset.side).toBe('left');
    expect(left() + 480).toBeLessThan(675 - 40);
  });

  it.each([['moved by hand', true], ['whole in its window', false]])('no side free, on a board %s: the board slides', (_, moved) => {
    render(app());
    click(agent('Cleo'));
    if (moved) bring(400); else click(screen.getByRole('button', { name: /^Fit/ }));
    resize(700);
    const x = left(), at = middle();
    expect(x).toBeGreaterThanOrEqual(14); expect(x + 480).toBeLessThanOrEqual(686);
    // Clear of its circle, with the space for the tail.
    const zoom = Number(/scale\(([\d.]+)\)/.exec(document.querySelector<HTMLElement>('.board-world')!.style.transform)![1]);
    expect(popup()!.dataset.side === 'right' ? x - at : at - x - 480).toBeGreaterThanOrEqual(36 * zoom + 13);
  });
});

describe('popupPlace', () => {
  const view = { w: 800, h: 600 }, r = 40;
  const corners = [[50, 50], [750, 50], [50, 550], [750, 550], [400, 300], [-200, 900]] as const;
  it.each(['thread', 'terminal', 'pair'] as const)('%s stays inside an 800 × 600 stage at each corner, and off its agent where there is room', kind => {
    const { width, height } = popupSize(kind, view);
    for (const [x, y] of corners) for (const busier of ['left', 'right'] as const) {
      const p = popupPlace({ agent: { x, y, r }, view, width, height, busier });
      expect(p.side).not.toBe(busier);
      expect(p.x).toBeGreaterThanOrEqual(14); expect(p.x + width).toBeLessThanOrEqual(786);
      expect(p.y).toBeGreaterThanOrEqual(12); expect(p.y + height).toBeLessThanOrEqual(600 - 64);
      const at = { x: x + p.pan.x, y: y + p.pan.y };
      expect(at.x - r).toBeGreaterThanOrEqual(0); expect(at.x + r).toBeLessThanOrEqual(800);
      expect(at.y - r).toBeGreaterThanOrEqual(0); expect(at.y + r).toBeLessThanOrEqual(600);
      if (kind !== 'terminal') expect(p.side === 'right' ? at.x + r < p.x : at.x - r > p.x + width).toBe(true);
    }
  });

  it('slides the board no more than needed', () => {
    const o = { view: { w: 1400, h: 900 }, width: 440, height: 620, busier: 'left' as const };
    expect(popupPlace({ ...o, agent: { x: 500, y: 400, r } }).pan).toEqual({ x: 0, y: 0 });
    expect(popupPlace({ ...o, agent: { x: 1000, y: 400, r } })).toMatchObject({ side: 'right', pan: { x: 1400 - 14 - 440 - 14 - 40 - 1000, y: 0 } });
  });
});
