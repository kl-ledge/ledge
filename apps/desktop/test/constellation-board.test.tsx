import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, StrictMode, type ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Projects, Session, SessionLink, Task } from '@ledge/protocol';
import { declarations } from './helpers';
import './pointer';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import { initialNav } from '../src/nav/state';
import { LangProvider } from '../src/i18n/lang';
import { mainOrder } from '../src/nav/agents';
import { BOARDS, PROJECTS as BOARD_PROJECTS, projectIdOf as boardProjectOf } from './constellation-boards';
import { Board, type BoardProps } from '../src/atelier/constellation/Board';
import { LinkLayer, type LinkEnd } from '../src/atelier/constellation/LinkLayer';
import type { BoardLink } from '../src/atelier/constellation/links';

// How many times each agent's name was drawn: the node draws its own only when something it shows changed.
const draws = vi.hoisted(() => new Map<string, number>());
vi.mock('@ledge/ui/ui/SessionName', async original => {
  const real = await original<typeof import('@ledge/ui/ui/SessionName')>();
  return { ...real, SessionName: (p: Parameters<typeof real.SessionName>[0]) => { draws.set(p.session.name, (draws.get(p.session.name) ?? 0) + 1); return real.SessionName(p); } };
});

// How many times the zones were laid: a message must not.
const laid = vi.hoisted(() => ({ times: 0 }));
vi.mock('../src/atelier/constellation/place', async original => {
  const real = await original<typeof import('../src/atelier/constellation/place')>();
  return { ...real, placeZones: (...a: Parameters<typeof real.placeZones>) => { laid.times++; return real.placeZones(...a); } };
});

const PROJECTS: Projects = { projects: ['shop', 'docs'].map((id, i) => ({ id, name: id === 'shop' ? 'Shop' : 'Docs', color: i ? 'amber' as const : 'blue' as const, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] })), rules: [] };
const projectIdOf = (s: Session) => PROJECTS.projects.find(p => s.cwd === `/w/${p.id}`)?.id ?? null;
const session = (name: string, extra: Partial<Session> = {}) => fakeSession(name.toLowerCase(), { name, cwd: '/w/shop', state: 'idle', topic: `${name}'s work`, lastActivityAt: new Date().toISOString(), ...extra });
const readSheet = () => readFileSync(resolve(process.cwd(), 'src/styles/constellation.css'), 'utf8');
const soon = () => new Date().toISOString();
const link = (a: string, b: string, n = 2): SessionLink => ({ a, b, n, at: soon() });
const TEAM = [session('Ada', { state: 'working' }), session('Ben'), session('Cleo', { cwd: '/w/docs' })];

const screenKeys: ScreenKeys = { current: null };
const actions = { request: vi.fn(), resume: vi.fn(), restore: vi.fn(), pending: null, confirm: vi.fn(), cancel: vi.fn(), allowed: () => true };
const menu = { menu: null, open: vi.fn(), rename: vi.fn(), terminal: vi.fn() };
const filing = { seated: null, carry: vi.fn(), canFile: vi.fn(() => true), file: vi.fn() };
const dispatch = vi.fn();
type Given = Partial<Omit<BoardProps, 'sessions'>> & { wrap?: (n: ReactNode) => ReactNode };
function board(sessions: readonly Session[] = TEAM, { wrap = n => n, ...o }: Given = {}) {
  return (
    <ScreenKeysContext value={screenKeys}>{wrap(
      <Board nav={initialNav({ helpers: false, paused: false } as Parameters<typeof initialNav>[0])} dispatch={dispatch} sessions={sessions} projects={PROJECTS} order={mainOrder([...sessions], PROJECTS)} projectIdOf={projectIdOf}
        filing={filing as unknown as BoardProps['filing']} actions={actions} menu={menu as unknown as BoardProps['menu']} links={[]} renderChat={() => null} renderPair={() => null} onOpenTab={() => {}} canShowScreen={() => true} machines={[{ id: 'local', ready: true }]} {...o} />
    )}</ScreenKeysContext>
  );
}
const agent = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const node = (name: string) => agent(name).parentElement!;
const zone = (name: string) => screen.getByRole('region', { name });
const world = () => document.querySelector<HTMLElement>('.board-world')!;
const key = (k: string, target: Element = document.body) => {
  let taken = false;
  act(() => { taken = screenKeys.current!({ key: k, target, repeat: false } as unknown as KeyboardEvent); });
  return taken;
};
const down = (el: Element, x = 100, y = 100) => fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: x, clientY: y });
const move = (x: number, y: number, buttons = 1) => fireEvent.pointerMove(window, { pointerId: 1, buttons, clientX: x, clientY: y });
const up = () => fireEvent.pointerUp(window, { pointerId: 1 });
/** The middle of a zone, in window points: jsdom's stage has no size, so the board stands at its own scale. */
const middleOf = (name: string) => {
  const { left, top, width, height } = zone(name).style;
  return [parseFloat(left) + parseFloat(width) / 2, parseFloat(top) + parseFloat(height) / 2] as const;
};

beforeEach(() => { localStorage.clear(); draws.clear(); vi.clearAllMocks(); filing.canFile.mockReturnValue(true); });
// A drag swallows the click that ends it until the next task.
afterEach(async () => { cleanup(); await new Promise(done => setTimeout(done, 0)); });

describe('the constellation', () => {
  it('a region per project, its agents real buttons that say their name, state and topic', () => {
    render(board([...TEAM, session('Dot', { cwd: '/tmp' })]));
    expect(within(zone('Shop')).getAllByRole('button', { name: /,/ })).toHaveLength(2);
    expect(zone('Shop')).toHaveTextContent('1 working');
    expect(zone('Docs')).toHaveTextContent('quiet');
    expect(within(zone('No project')).getByRole('button', { name: /^Dot,/ })).toBeVisible();
    expect(agent('Ada')).toHaveAccessibleName("Ada, Working, Ada's work");
  });

  it('each state says its word', () => {
    render(<LangProvider lang="fr">{board([
      session('Wes', { state: 'working' }), session('Ann', { state: 'waiting_permission' }), session('Quin', { asks: true }),
      session('Fay', { lastActivityAt: new Date(Date.now() - 12 * 60_000).toISOString() }), session('Sam', { state: 'starting' }), session('Eve', { state: 'error' }), session('Off', { offline: true })
    ])}</LangProvider>);
    const says = { Wes: 'Au travail', Ann: 'Votre accord', Quin: 'Une question', Fay: 'Disponible depuis 12 min', Sam: 'Démarrage', Eve: 'Erreur', Off: 'Hors ligne' };
    for (const [name, word] of Object.entries(says)) expect(node(name)).toHaveTextContent(word);
    for (const [name, word] of Object.entries(says)) expect(agent(name).getAttribute('aria-label')).toContain(name === 'Fay' ? 'Disponible' : word);
  });

  it('a script its turn left running: at work, since the oldest one, and the time goes on by itself', () => {
    vi.useFakeTimers();
    try {
      const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
      const ada = session('Ada', { background: [{ id: 'c1', label: 'pnpm test:e2e', since: ago(6) }, { id: 'c2', label: 'pnpm dev', since: ago(2) }] });
      const { rerender } = render(<LangProvider lang="fr">{board([ada, session('Ben')])}</LangProvider>);
      expect(node('Ada')).toHaveClass('is-work', 'is-script');
      expect(node('Ada')).toHaveTextContent('Script en cours, 6 min');
      expect(agent('Ada')).toHaveAccessibleName("Ada, Script en cours, 6 min, Ada's work");
      expect(node('Ada').querySelector('.board-ring > i svg')).not.toBeNull();
      expect(zone('Shop')).toHaveTextContent('1 au travail');
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(node('Ada')).toHaveTextContent('Script en cours, 7 min');
      const { background: _gone, ...done } = ada;
      rerender(<LangProvider lang="fr">{board([done, session('Ben')])}</LangProvider>);
      expect(node('Ada')).toHaveClass('is-free');
      expect(node('Ada')).not.toHaveClass('is-script');
      expect(node('Ada').querySelector('.board-ring > i')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('one at work that still waits for an answer says both', () => {
    render(board([session('Ada', { state: 'working', asks: true, running: [{ tool: 'Bash', label: 'pnpm test', since: soon() }] })]));
    expect(node('Ada')).toHaveTextContent('pnpm test');
    expect(node('Ada').querySelector('.board-badge')).toHaveTextContent('A question');
    expect(agent('Ada')).toHaveAccessibleName(/Working, A question/);
  });

  it('no agent at all: only Ledge; a filtered project without one offers a session', () => {
    const { rerender } = render(board([]));
    expect(document.querySelector('.ledge-desk')).toHaveTextContent("I'm watching over 0 agents.");
    expect(document.querySelector('.board-zone,.empty-project')).toBeNull();
    const nav = initialNav({ helpers: false, paused: false } as Parameters<typeof initialNav>[0]);
    rerender(board([], { nav: { ...nav, place: { kind: 'overview', view: 'atelier', project: 'docs' } } }));
    expect(screen.getByRole('heading', { name: 'No agent in Docs' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'New session' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'modal', modal: { kind: 'launch', project: 'docs' } });
  });

  it('a nickname comes first in the accessible name, then what the agent does or since when it is free', () => {
    render(board([
      session('Ada', { label: 'The editor', state: 'working', running: [{ tool: 'Bash', label: 'pnpm test', since: soon() }] }),
      session('Ben', { lastActivityAt: new Date(Date.now() - 12 * 60_000).toISOString() })
    ]));
    expect(screen.getByRole('button', { name: "The editor (Ada), Working, pnpm test, Ada's work" })).toBeVisible();
    expect(screen.getByRole('button', { name: "Ben, Available for 12 min, Ben's work" })).toBeVisible();
  });

  it("a helper's state is a mark and a word, not a colour alone", () => {
    const states = ['working', 'waiting_permission', 'waiting_input'] as const;
    render(board([session('Ada', { state: 'working', helpers: states.map((state, i) => ({ id: `h${i}`, kind: 'Explore', task: `Look ${i}`, state })) })], { nav: initialNav({ helpers: true, paused: false } as Parameters<typeof initialNav>[0]) }));
    expect([...document.querySelectorAll('.board-moon')].map(m => [m.textContent, m.getAttribute('title')])).toEqual([['', 'Look 0, Working'], ['!', 'Look 1, Your approval'], ['?', 'Look 2, A question']]);
  });

  it('a mark that French sets apart never starts a line', () => {
    render(board([session('Ada', { topic: 'Arrosage : relire la vanne ?' })]));
    expect(node('Ada').querySelector('.board-topic')!.textContent).toBe('Arrosage\u00a0: relire la vanne\u00a0?');
  });

  it('its helpers are buttons of their own', () => {
    const nav = { ...initialNav({ helpers: true, paused: false } as Parameters<typeof initialNav>[0]) };
    render(board([session('Ada', { state: 'working', helpers: Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, kind: 'Explore', task: `Look ${i}`, state: 'working' as const })) })], { nav }));
    expect(document.querySelectorAll('button.board-moon')).toHaveLength(4);
    expect(document.querySelector('.board-moon.more')).toHaveTextContent('+3');
    fireEvent.click(document.querySelector('button.board-moon')!);
    expect(node('Ada')).toHaveClass('sel');
  });
});

describe('a press', () => {
  it('a press moved by 6 px on an agent opens it', () => {
    render(board());
    down(agent('Ada')); move(106, 100); up();
    fireEvent.click(agent('Ada'), { detail: 1 });
    expect(agent('Ada')).toHaveAttribute('aria-expanded', 'true');
    // Again: closed. So does a click on the floor, and Escape.
    fireEvent.click(agent('Ada')); expect(agent('Ada')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(agent('Ada')); fireEvent.click(world()); expect(agent('Ada')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(agent('Ada')); expect(key('Escape')).toBe(true); expect(agent('Ada')).toHaveAttribute('aria-expanded', 'false');
  });

  it('a press on an agent never pans', () => {
    render(board(TEAM, { links: [link('ada', 'ben')] }));
    const before = world().style.transform;
    for (const el of [agent('Ada'), document.querySelector('.board-chip')!]) { down(el); move(180, 160); up(); expect(world().style.transform).toBe(before); }
    down(document.querySelector('.board-dots')!); move(180, 160); up();
    expect(world().style.transform).not.toBe(before);
  });

  it('a render between press and release keeps the click', () => {
    const { rerender } = render(board());
    const pressed = agent('Ada');
    down(pressed);
    rerender(board([{ ...TEAM[0]!, lastMessage: { id: 'm', to: 'Ben', peer: 'ben', summary: 'hello', at: soon() } }, ...TEAM.slice(1)], { links: [link('ada', 'ben')] }));
    up();
    expect(agent('Ada')).toBe(pressed);
    fireEvent.click(pressed, { detail: 1 });
    expect(pressed).toHaveAttribute('aria-expanded', 'true');
  });

  it('double click on a zone frames it, on the floor shows everything', () => {
    const size = [vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000), vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700)];
    render(board([...TEAM, ...Array.from({ length: 8 }, (_, i) => session(`S${i}`)), ...Array.from({ length: 8 }, (_, i) => session(`D${i}`, { cwd: '/w/docs' }))]));
    const whole = world().style.transform;
    const [, x, y, s] = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(whole)!.map(Number);
    const [mx, my] = middleOf('Docs');
    fireEvent.doubleClick(world(), { clientX: mx * s! + x!, clientY: my * s! + y! });
    const [, x2, y2, s2] = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(world().style.transform)!.map(Number);
    expect(s2).toBeGreaterThan(s!);
    // The zone is whole in the window.
    const { left, top, width, height } = zone('Docs').style;
    expect(parseFloat(left) * s2! + x2!).toBeGreaterThanOrEqual(0);
    expect((parseFloat(left) + parseFloat(width)) * s2! + x2!).toBeLessThanOrEqual(1000);
    expect(parseFloat(top) * s2! + y2!).toBeGreaterThanOrEqual(0);
    expect((parseFloat(top) + parseFloat(height)) * s2! + y2!).toBeLessThanOrEqual(700);
    fireEvent.doubleClick(world(), { clientX: 999, clientY: 1 });
    expect(world().style.transform).toBe(whole);
    size.forEach(spy => spy.mockRestore());
  });

  it("a zone moves by its title, and keeps its place", () => {
    const { unmount } = render(board());
    const [x, y] = [parseFloat(zone('Docs').style.left), parseFloat(zone('Docs').style.top)];
    down(within(zone('Docs')).getByRole('heading')); move(150, 130); up();
    const put = { x: Math.round(x + 50), y: Math.round(y + 30) };
    expect(JSON.parse(localStorage.getItem('desktop.atelier.zones')!)).toEqual({ docs: put });
    unmount();
    render(board());
    expect(zone('Docs')).toHaveStyle({ left: `${put.x}px`, top: `${put.y}px` });
    // The board gone during the gesture: nothing is kept.
    down(within(zone('Docs')).getByRole('heading')); move(300, 300); cleanup(); up();
    expect(JSON.parse(localStorage.getItem('desktop.atelier.zones')!)).toEqual({ docs: put });
    render(board());
    // Space held, the title is floor: the board moves alone.
    expect(key(' ')).toBe(true);
    down(within(zone('Docs')).getByRole('heading')); move(300, 300); up();
    fireEvent.keyUp(window, { key: ' ' });
    expect(zone('Docs')).toHaveStyle({ left: `${put.x}px`, top: `${put.y}px` });
    // Given up by Escape: back where it was, and nothing kept.
    down(within(zone('Docs')).getByRole('heading')); move(300, 300); fireEvent.keyDown(window, { key: 'Escape' }); up();
    expect(zone('Docs')).toHaveStyle({ left: `${put.x}px`, top: `${put.y}px` });
  });
});

describe("the bar's counters", () => {
  const waiting = { state: 'waiting_permission' as const, pending: { kind: 'permission' as const, text: 'npm test', source: 'hook' as const } };
  const MIXED = [session('Ada', { state: 'working' }), session('Ben', waiting), session('Cleo', { cwd: '/w/docs', state: 'idle' }), session('Dan', { cwd: '/w/docs', state: 'idle', asks: true } as Partial<Session>)];
  let bar: HTMLElement;
  beforeEach(() => { bar = document.body.appendChild(document.createElement('div')); });
  afterEach(() => bar.remove());
  const counter = (name: string) => within(bar).getByRole('button', { name });
  const dimmed = () => ['Ada', 'Ben', 'Cleo', 'Dan'].filter(n => screen.queryByRole('button', { name: new RegExp(`^${n},`) }) && node(n).classList.contains('dim'));

  it('pressed, one leaves its agents alone lit; pressed again, or another, it lets go', () => {
    render(board(MIXED, { counters: bar }));
    expect(within(bar).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['1 working', '2 waiting for you', '1 available']);
    fireEvent.click(counter('2 waiting for you'));
    expect(counter('2 waiting for you')).toHaveAttribute('aria-pressed', 'true');
    expect(dimmed()).toEqual(['Ada', 'Cleo']);
    fireEvent.click(counter('1 working'));
    expect(counter('2 waiting for you')).toHaveAttribute('aria-pressed', 'false');
    expect(dimmed()).toEqual(['Ben', 'Cleo', 'Dan']);
    fireEvent.click(counter('1 working'));
    expect(dimmed()).toEqual([]);
  });

  it('fallen to 0, it lets go for good', () => {
    const { rerender } = render(board(MIXED, { counters: bar }));
    fireEvent.click(counter('1 working'));
    rerender(board([session('Ada', { state: 'idle' }), ...MIXED.slice(1)], { counters: bar }));
    expect(dimmed()).toEqual([]);
    fireEvent.click(counter('0 working'));
    expect(counter('0 working')).toHaveAttribute('aria-pressed', 'false');
    rerender(board(MIXED, { counters: bar }));
    expect(counter('1 working')).toHaveAttribute('aria-pressed', 'false');
    expect(dimmed()).toEqual([]);
  });

  it('an agent hovered, or whose chat is open, decides alone who is dimmed', () => {
    // A task: its count shows without them, so that nothing waits for the pointer.
    const task: Task = { id: 't', title: 'Read', giver: 'ada', giverName: 'Ada', owner: 'cleo', ownerName: 'Cleo', state: 'taken', at: soon(), updatedAt: soon(), log: [] };
    render(board(MIXED, { counters: bar, tasks: [task] }));
    fireEvent.click(counter('2 waiting for you'));
    fireEvent.pointerEnter(agent('Ada'));
    expect(dimmed()).toEqual(['Ben', 'Dan']);
    fireEvent.pointerLeave(agent('Ada'));
    expect(dimmed()).toEqual(['Ada', 'Cleo']);
    fireEvent.click(agent('Ada'));
    expect(dimmed()).toEqual(['Ben', 'Dan']);
  });

  it('an exchange open dims nobody', () => {
    render(board(MIXED, { counters: bar, links: [link('ada', 'ben')] }));
    fireEvent.click(counter('1 available'));
    fireEvent.click(screen.getByRole('button', { name: /between Ada and Ben$/ }));
    expect(dimmed()).toEqual([]);
  });
});

describe("Ledge's longer words", () => {
  let width = 100, tell = () => {};
  beforeEach(() => {
    width = 100;
    vi.stubGlobal('ResizeObserver', class { constructor(private readonly fn: () => void) {} observe(el: Element) { if (el.matches('.ledge-corner')) tell = this.fn; } unobserve() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(2000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(520);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.ledge-corner') ? width : 0; });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const longer = () => act(() => { width = 700; tell(); });

  it.each([
    ['a chat', () => { fireEvent.click(agent('Ada')); }, () => { fireEvent.click(agent('Ada')); }],
    ['a carried agent', () => { fireEvent.pointerDown(agent('Ada'), { pointerId: 1, button: 0, clientX: 10, clientY: 10 }); fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: 40, clientY: 10 }); }, () => { fireEvent.pointerUp(window, { pointerId: 1 }); }]
  ])('wait for the end of %s before the board makes room for them', (_, begin, end) => {
    render(board([{ ...TEAM[0]!, source: 'launcher' }, ...TEAM.slice(1)]));
    const whole = world().style.transform;
    begin();
    expect(world().style.transform, 'the board had no need to slide').toBe(whole);
    longer();
    expect(world().style.transform).toBe(whole);
    end();
    expect(world().style.transform).not.toBe(whole);
  });
});

describe('dropping an agent', () => {
  const carry = (name: string, to: readonly [number, number]) => { const [x, y] = middleOf('Shop'); down(agent(name), x, y); move(to[0], to[1]); };

  it('dropping an agent on another project files it', () => {
    render(board());
    carry('Ada', middleOf('Docs'));
    expect(zone('Docs')).toHaveTextContent('Drop to move Ada');
    expect(filing.file).not.toHaveBeenCalled();
    up();
    expect(filing.file).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'ada' }), 'docs');
    expect(agent('Ada').style.translate).toBe('');
  });

  it.each([['the window left', () => fireEvent.blur(window)], ['no button held any more', () => move(0, 0, 0)], ['the board gone', cleanup]])('a drag whose release is lost files nothing: %s', (_, lose) => {
    render(board());
    carry('Ada', middleOf('Docs'));
    const carried = agent('Ada'), to = middleOf('Docs');
    lose();
    expect(carried.style.translate).toBe('');
    move(...to); up();
    expect(filing.file).not.toHaveBeenCalled();
  });

  it('the click of a drag given up by Escape closes nothing', () => {
    render(board());
    fireEvent.click(agent('Ben'));
    carry('Ada', middleOf('Docs')); fireEvent.keyDown(window, { key: 'Escape' }); up();
    fireEvent.click(world(), { detail: 1 });
    expect(agent('Ben')).toHaveAttribute('aria-expanded', 'true');
  });

  it('the click of a drag the window left in the middle closes nothing, the next one does', () => {
    render(board());
    fireEvent.click(agent('Ben'));
    carry('Ada', middleOf('Docs')); fireEvent.blur(window); move(300, 300); up();
    fireEvent.click(world(), { detail: 1 });
    expect(agent('Ben')).toHaveAttribute('aria-expanded', 'true');
  });

  it('a drag whose release was never heard owes nothing to the next press', async () => {
    render(board());
    carry('Ada', middleOf('Docs')); fireEvent.blur(window);
    down(agent('Ben')); up();
    fireEvent.click(agent('Ben'), { detail: 1 });
    expect(agent('Ben')).toHaveAttribute('aria-expanded', 'true');
  });

  it('a focused agent that changes project keeps the focus, one that leaves dims nobody', () => {
    const { rerender } = render(board());
    key('j'); expect(agent('Ada')).toHaveFocus();
    rerender(board([{ ...TEAM[0]!, cwd: '/w/docs' }, ...TEAM.slice(1)]));
    expect(within(zone('Docs')).getByRole('button', { name: /^Ada,/ })).toHaveFocus();
    rerender(board(TEAM.slice(1)));
    expect(document.querySelector('.dim')).toBeNull();
  });

  it('an agent hovered when it is filed is not hovered any more', () => {
    const { rerender } = render(board());
    fireEvent.pointerEnter(agent('Ada'));
    expect(node('Ben')).toHaveClass('dim');
    rerender(board([{ ...TEAM[0]!, cwd: '/w/docs' }, ...TEAM.slice(1)]));
    expect(document.querySelector('.dim')).toBeNull();
  });

  it("a project of the sidebar takes it too, and a zone that goes on under the sidebar does not", () => {
    render(<>{board()}<div data-project="docs"><b data-testid="row" /></div><i data-testid="bar" /></>);
    const on = (id: string | null) => { document.elementFromPoint = () => (id === null ? world() : screen.getByTestId(id)); };
    try {
      on('bar'); carry('Ada', middleOf('Docs'));
      expect(filing.carry).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'ada' }), null);
      up(); expect(filing.file).not.toHaveBeenCalled();
      on('row'); carry('Ada', [-500, -500]);
      expect(filing.carry).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'ada' }), 'docs');
      up(); expect(filing.file).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'ada' }), 'docs');
      expect(filing.carry).toHaveBeenLastCalledWith(null, undefined);
    } finally { delete (document as { elementFromPoint?: unknown }).elementFromPoint; }
  });

  it('released outside the window, where nothing is under the pointer, it is filed nowhere', () => {
    render(board());
    document.elementFromPoint = () => null;
    try {
      carry('Ada', middleOf('Docs'));
      expect(filing.carry).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'ada' }), null);
      up(); expect(filing.file).not.toHaveBeenCalled();
    } finally { delete (document as { elementFromPoint?: unknown }).elementFromPoint; }
  });

  it('gone while it is carried: nobody is filed', () => {
    const { rerender } = render(board());
    carry('Ada', middleOf('Docs'));
    rerender(board(TEAM.slice(1)));
    expect(filing.carry).toHaveBeenLastCalledWith(null, 'docs');
    up();
    expect(filing.file).not.toHaveBeenCalled();
  });

  it('its own project, the floor and Escape file nothing', () => {
    render(board());
    carry('Ada', middleOf('Shop').map(v => v + 20) as unknown as [number, number]); up();
    carry('Ada', [-500, -500]); up();
    carry('Ada', middleOf('Docs')); fireEvent.keyDown(window, { key: 'Escape' }); up();
    expect(filing.file).not.toHaveBeenCalled();
  });

  it('dropping on a rig does nothing', () => {
    render(board([...TEAM, session('Rio', { source: 'rig', rig: { seat: 'dev@crew', name: 'crew' } })]));
    carry('Ada', middleOf('crew')); up();
    expect(filing.file).not.toHaveBeenCalled();
  });

  it('only a session Ledge launched, on a machine that answers, is carried', () => {
    render(board([session('Ext', { source: 'hook_only' }), session('Off', { offline: true }), session('Cleo', { cwd: '/w/docs' })]));
    for (const name of ['Ext', 'Off']) { carry(name, middleOf('Docs')); expect(agent(name).style.translate).toBe(''); up(); }
    expect(filing.file).not.toHaveBeenCalled();
  });
});

const given = (id: string, giver: string, owner: string, state: Task['state'] = 'open'): Task =>
  ({ id, title: 'Write the page', giver, giverName: giver, owner, ownerName: owner, state, at: soon(), updatedAt: soon(), log: [] });

describe('the lines', () => {
  it('hover dims the agents without a link', () => {
    render(board(TEAM, { tasks: [given('t', 'ada', 'cleo')] }));
    fireEvent.pointerEnter(agent('Ada'));
    expect([node('Ada'), node('Cleo'), node('Ben')].map(n => n.classList.contains('dim'))).toEqual([false, false, true]);
    fireEvent.pointerLeave(agent('Ada'));
    expect(document.querySelector('.dim')).toBeNull();
    // Chosen, the same.
    fireEvent.click(agent('Ada'));
    expect(node('Ben')).toHaveClass('dim');
  });

  it('a count tells the tasks, running then waiting, never the messages, and is chosen', () => {
    render(board(TEAM, { links: [link('ada', 'cleo', 40)], tasks: [given('t', 'ada', 'cleo', 'taken'), given('u', 'cleo', 'ada', 'taken'), given('v', 'ada', 'cleo'), given('w', 'ada', 'cleo', 'done')] }));
    const count = screen.getByRole('button', { name: 'Ada and Cleo: 2 running, 1 waiting' });
    expect([...count.querySelectorAll('span')].map(s => s.textContent)).toEqual(['2', '1']);
    expect(count).not.toHaveClass('unseen');
    expect(document.querySelector('.board-lines path')).toHaveClass('task');
    fireEvent.click(count);
    expect(count).toHaveAttribute('aria-expanded', 'true');
    expect([node('Ada'), node('Cleo'), node('Ben')].map(n => n.classList.contains('sel'))).toEqual([true, true, false]);
    expect(document.querySelector('.board-lines path')).toHaveClass('on');
  });

  it('a line with waiting tasks only is told apart, and its count has one number', () => {
    render(board(TEAM, { tasks: [given('t', 'ada', 'cleo')] }));
    expect(screen.getByRole('button', { name: 'Ada and Cleo: 0 running, 1 waiting' })).toHaveTextContent(/^1$/);
    expect(document.querySelector('.board-lines path')).toHaveClass('wait');
    expect(document.querySelector('.board-lines path')).not.toHaveClass('task');
  });

  it('without a task, even a fresh line has no number: an envelope comes with its agents', () => {
    render(board(TEAM, { links: [link('ada', 'ben', 4)] }));
    const letter = screen.getByRole('button', { name: 'Read the exchange between Ada and Ben' });
    expect(letter).toHaveTextContent(/^$/);
    expect(letter).toHaveClass('unseen');
    fireEvent.pointerEnter(agent('Ben'));
    expect(letter).not.toHaveClass('unseen');
  });

  it('an old line is drawn without its count until one of its agents is pointed at', () => {
    render(board(TEAM, { links: [{ ...link('ada', 'ben'), at: new Date(Date.now() - 3_600_000).toISOString() }] }));
    expect(document.querySelectorAll('.board-lines path')).toHaveLength(1);
    expect(document.querySelector('.board-chip')).toHaveClass('unseen');
    fireEvent.pointerEnter(agent('Ben'));
    expect(document.querySelector('.board-chip')).not.toHaveClass('unseen');
  });
});

describe('the count of an old line', () => {
  const old = { ...link('ada', 'ben'), at: new Date(Date.now() - 3_600_000).toISOString() };
  const chip = () => document.querySelector<HTMLElement>('.board-chip');

  it('stays while the pointer goes from the agent to it', () => {
    vi.useFakeTimers();
    try {
      render(board(TEAM, { links: [old] }));
      fireEvent.pointerEnter(agent('Ada'));
      fireEvent.pointerLeave(agent('Ada'));
      act(() => { vi.advanceTimersByTime(200); });
      fireEvent.pointerEnter(chip()!);
      act(() => { vi.advanceTimersByTime(5000); });
      expect(chip()).not.toHaveClass('unseen');
      fireEvent.click(chip()!);
      expect(chip()).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(chip()!);
      fireEvent.pointerLeave(chip()!);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(chip()).toHaveClass('unseen');
    } finally { vi.useRealTimers(); }
  });

  it('is unseen and lets the pointer through, but not under the keyboard', () => {
    const css = declarations('constellation.css', '.board-world > .board-chip.unseen:not(:focus-visible)');
    expect(css).toContain('opacity:0');
    expect(css).toContain('pointer-events:none');
  });
});

describe('the Tab key and the counts', () => {
  const old = (a: string, b: string): SessionLink => ({ ...link(a, b), at: new Date(Date.now() - 3_600_000).toISOString() });
  const chip = (name: RegExp) => screen.getByRole('button', { name });
  const AB = /between Ada and Ben$/, AC = /between Ada and Cleo$/;

  it('goes through the agents, each count once, then the zoom bar, and back', async () => {
    const user = userEvent.setup();
    // The last agent has a line, fresh; the other line is old.
    render(<>{board(TEAM, { links: [link('ada', 'cleo'), old('ada', 'ben')] })}<button type="button">After</button></>);
    const seen: string[] = [];
    for (let i = 0; i < 30 && document.activeElement?.textContent !== 'After'; i++) {
      await user.tab();
      seen.push(document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent!);
    }
    const only = (re: RegExp) => seen.filter(x => re.test(x));
    expect(only(/^(Ada|Ben|Cleo),|^Read the exchange/).map(x => x.split(/, [A-Z]/)[0])).toEqual(['Ada', 'Ben', 'Cleo', 'Read the exchange between Ada and Ben', 'Read the exchange between Ada and Cleo']);
    expect(seen.findIndex(x => /zoom/i.test(x))).toBeGreaterThan(seen.findIndex(x => AC.test(x)));
    expect(seen.at(-1)).toBe('After');
    const back: string[] = [];
    for (let i = 0; i < seen.length - 1; i++) { await user.tab({ shift: true }); back.push(document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent!); }
    expect(back.reverse()).toEqual(seen.slice(0, -1));
  });

  it('the focus shows an unseen count with its line, for as long as it is there', () => {
    render(board(TEAM, { links: [old('ada', 'ben')] }));
    act(() => chip(AB).focus());
    expect(chip(AB)).not.toHaveClass('unseen');
    expect(document.querySelector('.board-lines path')).toHaveClass('lit');
    act(() => chip(AB).blur());
    expect(chip(AB)).toHaveClass('unseen');
    expect(document.querySelector('.board-lines path')).not.toHaveClass('lit');
  });

  it('a focused count stays while the pointer passes over another agent', () => {
    render(board(TEAM, { links: [link('ada', 'ben')] }));
    const el = chip(AB);
    act(() => el.focus());
    fireEvent.pointerEnter(agent('Cleo'));
    expect(el).toBeInTheDocument(); expect(el).toHaveFocus(); expect(el).not.toHaveClass('unseen');
    fireEvent.pointerLeave(agent('Cleo'));
    act(() => el.blur());
    expect(document.querySelector('.dim')).toBeNull();
  });

  it('a relay keeps the focused count', () => {
    const { rerender } = render(board(TEAM, { links: [link('ada', 'ben')] }));
    const el = chip(AB);
    act(() => el.focus());
    // The new name sorts after Ben: the line's own key turns round.
    rerender(board([{ ...TEAM[0]!, state: 'exited' }, session('Zed', { relieves: { id: 'ada', name: 'Ada', at: soon() }, state: 'working' }), ...TEAM.slice(1)], { links: [link('ada', 'ben')] }));
    expect(el).toHaveFocus();
    expect(el).toHaveAccessibleName(/Zed/);
    expect(el).not.toHaveClass('unseen');
  });

  it('the keys act on no agent the focused count is not about, then on the one that gets the focus back', () => {
    const { rerender } = render(board(TEAM, { links: [link('ada', 'ben')] }));
    key('k'); expect(agent('Cleo')).toHaveFocus();
    act(() => chip(AB).focus());
    for (const k of ['e', 'Delete', 'F2', 't', 'Enter']) key(k);
    expect(actions.request).not.toHaveBeenCalled(); expect(menu.rename).not.toHaveBeenCalled(); expect(menu.terminal).not.toHaveBeenCalled();
    expect(document.querySelector('[data-agent][aria-expanded=true]')).toBeNull();
    // One it is about stays chosen.
    key('k'); key('k'); expect(agent('Ben')).toHaveFocus();
    act(() => chip(AB).focus());
    key('e'); expect(actions.request).toHaveBeenLastCalledWith('archive', ['ben']);
    rerender(board(TEAM, { links: [] }));
    expect(agent('Ada')).toHaveFocus();
    key('e'); expect(actions.request).toHaveBeenLastCalledWith('archive', ['ada']);
  });

  it('a focused count that goes gives the focus to an agent left, else to the board', () => {
    const { rerender } = render(board(TEAM, { links: [link('ada', 'ben')] }));
    act(() => chip(AB).focus());
    // Ada leaves, and the line with her.
    rerender(board(TEAM.slice(1), { links: [link('ada', 'ben')] }));
    expect(agent('Ben')).toHaveFocus();
    act(() => agent('Ben').blur());
    expect(document.querySelector('.dim')).toBeNull();
    // Both leave at once.
    rerender(board(TEAM, { links: [link('ada', 'ben')] }));
    act(() => chip(AB).focus());
    rerender(board(TEAM.slice(2), { links: [link('ada', 'ben')] }));
    expect(document.querySelector('.board-stage')).toHaveFocus();
    expect(document.querySelector('.dim')).toBeNull();
    // The line alone.
    rerender(board(TEAM, { links: [link('ada', 'ben')] }));
    act(() => chip(AB).focus());
    rerender(board(TEAM, { links: [] }));
    expect(agent('Ada')).toHaveFocus();
  });
});

describe('a relay', () => {
  it('the agent chosen or focused stays so when another session takes its seat', () => {
    const { rerender } = render(board());
    key('j');
    const next = [{ ...TEAM[0]!, state: 'exited' as const }, session('Abe', { relieves: { id: 'ada', name: 'Ada', at: soon() }, state: 'working' }), ...TEAM.slice(1)];
    rerender(board(next));
    expect(agent('Abe')).toHaveFocus();
    expect(node('Ben')).toHaveClass('dim');
    key('e'); expect(actions.request).toHaveBeenLastCalledWith('archive', ['abe']);
  });
});

describe('no label nor count covers a name, a circle or another count', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  type Rect = { what: string; x0: number; y0: number; x1: number; y1: number };
  const px = (el: HTMLElement, side: 'left' | 'top') => parseFloat(el.style[side]);
  const opening = (name: keyof typeof BOARDS, w: number, h: number) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(h);
    const { sessions, links, tasks } = BOARDS[name];
    render(<LangProvider lang="fr">{board(sessions, { projects: BOARD_PROJECTS, projectIdOf: boardProjectOf, order: mainOrder(sessions, BOARD_PROJECTS), links, tasks, nav: initialNav({ helpers: true, paused: false } as Parameters<typeof initialNav>[0]) })}</LangProvider>);
    return Number(/scale\((.+)\)/.exec(world().style.transform)![1]);
  };

  // The board alone in its window, beside the side panel at 1440 × 900 and 1920 × 1080, a very large one, and a narrow split.
  it.each((['main', 'many', 'long', 'ordinary'] as const).flatMap(name => ([[1184, 884], [1125, 757], [1605, 937], [2500, 1500], [560, 757]] as const).map(([w, h]) => [name, w, h] as const)))('at the opening of the board « %s », %i × %i', (name, w, h) => {
    const s = opening(name, w, h), k = Math.max(1, 0.86 / s), far = s < 0.62, bare = s < 0.42;
    const labels: Rect[] = [], circles: { what: string; x: number; y: number; r: number }[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('.board-agent')) {
      const at = el.closest<HTMLElement>('.board-zone')!, r = parseFloat(el.querySelector<HTMLElement>('.board-ring')!.style.width) / 2;
      const x = px(at, 'left') + px(el, 'left'), y = px(at, 'top') + px(el, 'top') + r, what = el.querySelector('b')!.textContent!;
      circles.push({ what, x, y, r });
      for (const moon of el.querySelectorAll<HTMLElement>('.board-moon')) circles.push({ what: `a helper of ${what}`, x: x + parseFloat(/([-\d.]+)px/.exec(moon.style.left)![1]!), y: y - r + px(moon, 'top'), r: 14 });
      const topic = bare ? null : el.querySelector<HTMLElement>('.board-topic'), line = far ? null : el.querySelector('.board-line');
      // The app's font: 7 px a letter at 13 px, the name's a little wider.
      const texts: [string | null | undefined, number][] = [[what, 8], ...(far ? [] : [[topic?.textContent, 6], [line?.textContent, 5.8]] as [string | null | undefined, number][])];
      const named = Math.min(100 * k, 111, Math.max(...texts.map(([text, each]) => (text?.length ?? 0) * each)) / 2 * k);
      // From afar the topic is one line, no wider than its own room.
      const half = far && topic ? Math.max(named, Math.min(topic.textContent!.length * 6 / 2 + 5, parseFloat(topic.style.maxWidth) / 2 + 5) * k) : named;
      const rows = 20 + (topic ? 18 : 0) + (line ? 18 : 0);
      labels.push({ what, x0: x - half, x1: x + half, y0: y + r + 9, y1: y + r + 7 + rows * k });
      if (topic && far) {
        const box = at.style;
        expect(half, `${what} in its zone`).toBeLessThanOrEqual(Math.max(named, Math.min(px(el, 'left'), parseFloat(box.width) - px(el, 'left'))));
      }
    }
    const chips = [...document.querySelectorAll<HTMLElement>('.board-chip:not(.unseen)')].map((el): Rect => {
      const parts = [...el.querySelectorAll('span')], half = parts.length === 0 ? 15 : 11 + parts.reduce((sum, p) => sum + 9.5 + p.textContent!.length * 3.7, 0) + (parts.length - 1) * 4.5;
      return { what: el.getAttribute('aria-label')!, x0: px(el, 'left') - half * k, x1: px(el, 'left') + half * k, y0: px(el, 'top') - 12.5 * k, y1: px(el, 'top') + 12.5 * k };
    });
    expect(chips.length).toBeGreaterThan(1);
    const over: string[] = [];
    const meet = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    const onCircle = (c: Rect, o: (typeof circles)[number]) => Math.hypot(o.x - Math.min(c.x1, Math.max(c.x0, o.x)), o.y - Math.min(c.y1, Math.max(c.y0, o.y))) < o.r;
    chips.forEach((c, i) => {
      for (const o of [...labels, ...chips.slice(0, i)]) if (meet(c, o)) over.push(`${c.what} over ${o.what}`);
      for (const o of circles) if (onCircle(c, o)) over.push(`${c.what} over the circle of ${o.what}`);
    });
    labels.forEach((l, i) => {
      labels.forEach((o, j) => { if (j < i && meet(l, o)) over.push(`the label of ${l.what} over ${o.what}'s`); });
      for (const o of circles) if (onCircle(l, o)) over.push(`the label of ${l.what} over the circle of ${o.what}`);
    });
    expect(over).toEqual([]);
  });

  it('the envelope of a recent line shows with its agent, long enough for the pointer to reach it', () => {
    vi.useFakeTimers();
    try {
      opening('main', 560, 757);
      const chip = screen.getByRole('button', { name: /entre Iris et Noé$/ }), circle = agent('Noé');
      expect(chip, 'hidden at rest').toHaveClass('unseen');
      fireEvent.pointerEnter(circle);
      expect(chip).not.toHaveClass('unseen');
      fireEvent.pointerLeave(circle);
      act(() => { vi.advanceTimersByTime(200); });
      expect(chip).not.toHaveClass('unseen');
      fireEvent.pointerEnter(chip);
      act(() => { vi.advanceTimersByTime(5000); });
      fireEvent.click(chip);
      expect(chip).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(chip);
      fireEvent.pointerLeave(chip);
      act(() => { vi.advanceTimersByTime(1000); });
      expect(chip).toHaveClass('unseen');
    } finally { vi.useRealTimers(); }
  });

  it('an agent whose counts all show without it is left at once', () => {
    const task: Task = { id: 't', title: 'Read', giver: 'ada', giverName: 'Ada', owner: 'ben', ownerName: 'Ben', state: 'taken', at: soon(), updatedAt: soon(), log: [] };
    render(board(TEAM, { tasks: [task] }));
    fireEvent.pointerEnter(agent('Ada'));
    expect(node('Cleo')).toHaveClass('dim');
    fireEvent.pointerLeave(agent('Ada'));
    expect(node('Cleo')).not.toHaveClass('dim');
  });

  it('between two agents one over the other, a count stands beside the tag of the first, not on it', () => {
    const tag = { x0: -46, y0: 74, x1: 46, y1: 100 };
    const ends = new Map<string, LinkEnd>([
      ['a', { x: 0, y: 0, r: 27, seat: 'a', zone: 'z', name: 'a', waits: true, badge: tag, taken: [{ x: 0, y: 0, r: 29 }, { x0: -100, y0: 34, x1: 100, y1: 100 }] }],
      ['b', { x: 0, y: 138, r: 27, seat: 'b', zone: 'z', name: 'b', waits: false, badge: null, taken: [{ x: 0, y: 138, r: 29 }, { x0: -100, y0: 172, x1: 100, y1: 212 }] }]
    ]);
    const line: BoardLink = { key: 'a\nb', a: 'a', b: 'b', count: 0, at: 0, hot: false, task: given('t', 'a', 'b'), running: 2, waiting: 1 };
    render(<LinkLayer lines={[line]} ends={ends} pointed={null} pair={null} reached={null} flying={new Set()} scale={1} onPair={() => {}} api={{ hover() {}, focus() {}, blur() {} }} atRest={{ current: new Set() }} />);
    const { left, top } = screen.getByRole('button', { name: /^a and b/ }).style;
    expect(Math.abs(parseFloat(left))).toBeGreaterThanOrEqual(46 + 43);
    // Under the topic, which is wider than the tag.
    expect(parseFloat(top) - 15).toBeGreaterThanOrEqual(74);
  });

  it('a task without a free place is told all the same, and moves none of the others', () => {
    const at = (seat: string, x: number, y: number, taken: LinkEnd['taken'] = []): [string, LinkEnd] => [seat, { x, y, r: 10, seat, zone: seat, name: seat, taken, badge: null, waits: false }];
    const task: Task = { id: 't', title: 'Read', giver: 'a', giverName: 'a', owner: 'b', ownerName: 'b', state: 'taken', at: soon(), updatedAt: soon(), log: [] };
    // A gap between two walls where the two lines cross: the short count fits in it, the long one does not.
    const ends = new Map([at('a', 0, 0), at('b', 1000, 0), at('c', 500, -400), at('d', 500, 400), at('wall', 0, 900, [{ x0: -500, y0: -500, x1: 465, y1: 500 }, { x0: 560, y0: -500, x1: 1500, y1: 500 }])]);
    const line = (a: string, b: string, running: number): BoardLink => ({ key: `${a}\n${b}`, a, b, count: 0, at: 0, hot: false, task, running, waiting: 0 });
    const long = line('a', 'b', 1234567), short = line('c', 'd', 5), none = { hover() {}, focus() {}, blur() {} };
    const layer = (lines: BoardLink[]) => <LinkLayer lines={lines} ends={ends} pointed={null} pair={null} reached={null} flying={new Set()} scale={1} onPair={() => {}} api={none} atRest={{ current: new Set() }} />;
    const { rerender } = render(layer([short]));
    const chip = (name: RegExp) => screen.getByRole('button', { name });
    const place = () => { const { left, top } = chip(/^c and d/).style; return [left, top]; };
    const before = place();
    rerender(layer([long, short]));
    expect(chip(/^a and b/)).not.toHaveClass('unseen');
    expect(chip(/^c and d/)).not.toHaveClass('unseen');
    expect(place()).toEqual(before);
  });

  it('an ordinary window opens on what each agent works on, one line each', () => {
    const s = opening('ordinary', 1125, 757);
    expect(s).toBeLessThan(0.62);
    expect(s).toBeGreaterThanOrEqual(0.42);
    const topics = [...document.querySelectorAll<HTMLElement>('.board-topic')];
    expect(topics.length).toBe(10);
    // Room for a dozen letters at least, or it says nothing.
    for (const topic of topics) expect(parseFloat(topic.style.maxWidth), topic.textContent!).toBeGreaterThanOrEqual(Math.min(80, topic.textContent!.length * 6));
    expect(agent('Pim')).toHaveAttribute('title', 'Mouvement des robots sur le tableau');
    expect(agent('Pim')).toHaveAccessibleName(/Mouvement des robots sur le tableau/);
  });
});

describe('the keys and the menu', () => {
  it('J, Entrée, E, F2 act on the chosen agent', () => {
    render(board());
    key('j'); expect(agent('Ada')).toHaveFocus();
    key('j'); expect(agent('Ben')).toHaveFocus();
    key('ArrowUp'); expect(agent('Ada')).toHaveFocus();
    key('k'); expect(agent('Cleo')).toHaveFocus();
    // A focused agent is a button: Entrée is its own click; from elsewhere it opens the chosen one.
    expect(key('Enter', agent('Cleo'))).toBe(false);
    expect(key('Enter')).toBe(true); expect(agent('Cleo')).toHaveAttribute('aria-expanded', 'true');
    key('Escape'); expect(agent('Cleo')).toHaveAttribute('aria-expanded', 'false');
    key('e'); expect(actions.request).toHaveBeenLastCalledWith('archive', ['cleo']);
    key('Delete'); expect(actions.request).toHaveBeenLastCalledWith('delete', ['cleo']);
    key('F2'); expect(menu.rename).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'cleo' }));
    key('t'); expect(menu.terminal).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'cleo' }));
  });

  it('a right click opens the session menu there, the menu key under the agent', () => {
    render(board());
    fireEvent.contextMenu(agent('Ada'), { clientX: 40, clientY: 50 });
    expect(menu.open).toHaveBeenLastCalledWith('ada', { x: 40, y: 50 }, agent('Ada'));
    fireEvent.contextMenu(agent('Ada'));
    expect(menu.open).toHaveBeenLastCalledWith('ada', { x: 0, y: 4 }, agent('Ada'));
  });

  it("a zone's menu starts a session in its project", () => {
    render(board());
    fireEvent.click(within(zone('Docs')).getByRole('button', { name: /Docs/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New session' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'modal', modal: { kind: 'launch', project: 'docs' } });
  });
});

describe('what is drawn again', () => {
  const many = Array.from({ length: 30 }, (_, i) => session(`Bot${i}`, { cwd: i % 2 ? '/w/docs' : '/w/shop', state: 'working' }));

  it('one agent changing redraws only that one', () => {
    const { rerender } = render(board(many));
    draws.clear();
    rerender(board(many.map((s, i) => (i === 7 ? { ...s, state: 'waiting_permission' as const } : { ...s }))));
    expect([...draws]).toEqual([['Bot7', 1]]);
    // A message draws a line, and no agent; the zones are not even laid again.
    draws.clear();
    const before = laid.times;
    rerender(board(many.map((s, i) => ({ ...s, state: i === 7 ? 'waiting_permission' as const : s.state, ...(i === 3 ? { lastMessage: { id: 'm', to: 'Bot4', peer: 'bot4', summary: 's', at: soon() } } : {}) })), { links: [link('bot3', 'bot4', 1)] }));
    expect(draws.size).toBe(0);
    expect(laid.times).toBe(before);
    expect(document.querySelectorAll('.board-lines path')).toHaveLength(1);
  });

  it('a pan draws nothing while it lasts', () => {
    const drawn = vi.fn();
    render(board(many, { wrap: n => <Profiler id="board" onRender={drawn}>{n}</Profiler> }));
    down(world()); move(120, 100);
    drawn.mockClear();
    for (let i = 0; i < 20; i++) move(130 + i, 100);
    expect(drawn).not.toHaveBeenCalled();
    up();
  });

  it('a message moves nobody, even one that makes another agent the busiest', () => {
    const team = [...TEAM, ...['Dan', 'Eli', 'Fay'].map(n => session(n))];
    const show = (links: readonly SessionLink[] | null) => <StrictMode>{board(team, { links })}</StrictMode>;
    const places = () => ['Ada', 'Ben', 'Dan', 'Eli', 'Fay'].map(n => [node(n).style.left, node(n).style.top].join());
    const { rerender } = render(show(null));
    const first = places();
    // The day's first links say who is in the middle; then nobody moves any more.
    rerender(show([link('dan', 'fay', 9), link('ben', 'dan', 8)]));
    const settled = places();
    expect(settled).not.toEqual(first);
    rerender(show([link('dan', 'fay', 9), link('ben', 'dan', 8), link('ada', 'eli', 90), link('ada', 'fay', 80)]));
    expect(places()).toEqual(settled);
  });
});

it('the hint is there while the board is whole, and only then', () => {
  render(board());
  const hint = () => document.querySelector('.board-hint');
  expect(hint()).not.toBeNull();
  key('+'); expect(hint()).toBeNull();
  key('0'); expect(hint()).not.toBeNull();
  down(world()); move(160, 160); up(); expect(hint()).toBeNull();
});

it('paused, nothing moves nor fades, the chat popup aside; reduced motion holds that one too', () => {
  const rule = '.board-stage.still :not(.board-popup):not(.board-popup *)';
  const css = declarations('constellation.css', rule);
  expect(css).toContain('animation:none!important');
  expect(css).toContain('transition:none!important');
  const stage = document.createElement('div');
  stage.className = 'board-stage still';
  stage.innerHTML = '<div class="board-agent"><i></i></div><div class="board-popup"><div class="session-page"><i></i></div></div>';
  expect([...stage.querySelectorAll('*')].map(el => el.matches(rule))).toEqual([true, true, false, false, false]);
  expect(readSheet()).toContain('@media (prefers-reduced-motion: reduce) { .board-stage *, .board-stage *::after { animation: none !important;');
});

it('three levels: everything, then the topic without what it does under .62, then the name and the badge under .42', () => {
  // jsdom applies no sheet of ours: the classes the camera sets, and what the sheet hides under them.
  render(board([session('Ada', { state: 'waiting_permission' }), session('Ben', { state: 'working' })]));
  const style = document.createElement('style');
  style.textContent = readSheet();
  document.head.append(style);
  const shown = () => (['topic', 'line'] as const).filter(what => { const el = node('Ben').querySelector(`.board-${what}`); return el !== null && getComputedStyle(el).display !== 'none'; });
  try {
    expect(shown()).toEqual(['topic', 'line']);
    for (let i = 0; i < 3; i++) key('-');
    expect(shown()).toEqual(['topic']);
    expect(getComputedStyle(node('Ben').querySelector('.board-topic')!).whiteSpace).toBe('nowrap');
    for (let i = 0; i < 3; i++) key('-');
    expect(shown()).toEqual([]);
    expect(node('Ada').querySelector('.board-label b')).toBeVisible();
    expect(node('Ada').querySelector('.board-badge')).toBeVisible();
    expect(node('Ada')).toHaveTextContent('Your approval');
  } finally { style.remove(); }
});

it("a rig's zone says its folder and its project under the pointer", () => {
  render(board([session('Rio', { source: 'rig', rig: { seat: 'dev@crew', name: 'crew' } })]));
  expect(within(zone('crew')).getByText('crew')).toHaveAttribute('title', 'crew\n/w/shop · Shop');
});
