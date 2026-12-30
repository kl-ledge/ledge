import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Profiler, StrictMode, type ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Projects, Session, SessionLink, Task } from '@ledge/protocol';
import './pointer';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import { initialNav } from '../src/nav/state';
import { LangProvider } from '../src/i18n/lang';
import { mainOrder } from '../src/nav/agents';
import { Board, type BoardProps } from '../src/atelier/constellation/Board';

// How many times each agent's name was drawn: the node draws its own only when something it shows changed.
const draws = vi.hoisted(() => new Map<string, number>());
vi.mock('@ledge/ui/ui/SessionName', async original => {
  const real = await original<typeof import('@ledge/ui/ui/SessionName')>();
  return { ...real, SessionName: (p: Parameters<typeof real.SessionName>[0]) => { draws.set(p.session.name, (draws.get(p.session.name) ?? 0) + 1); return real.SessionName(p); } };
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
const filing = { seated: null, canFile: vi.fn(() => true), file: vi.fn() };
const dispatch = vi.fn();
type Given = Partial<Omit<BoardProps, 'sessions'>> & { wrap?: (n: ReactNode) => ReactNode };
function board(sessions: readonly Session[] = TEAM, { wrap = n => n, ...o }: Given = {}) {
  return (
    <ScreenKeysContext value={screenKeys}>{wrap(
      <Board nav={initialNav({ helpers: false, paused: false } as Parameters<typeof initialNav>[0])} dispatch={dispatch} sessions={sessions} projects={PROJECTS} order={mainOrder([...sessions], PROJECTS)} projectIdOf={projectIdOf}
        filing={filing as unknown as BoardProps['filing']} actions={actions} menu={menu as unknown as BoardProps['menu']} links={[]} renderChat={() => null} {...o} />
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
const move = (x: number, y: number) => fireEvent.pointerMove(window, { pointerId: 1, clientX: x, clientY: y });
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
    // Given up by Escape: back where it was, and nothing kept.
    down(within(zone('Docs')).getByRole('heading')); move(300, 300); fireEvent.keyDown(window, { key: 'Escape' }); up();
    expect(zone('Docs')).toHaveStyle({ left: `${put.x}px`, top: `${put.y}px` });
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

describe('the lines', () => {
  it('hover dims the agents without a link', () => {
    render(board(TEAM, { links: [link('ada', 'cleo')] }));
    fireEvent.pointerEnter(agent('Ada'));
    expect([node('Ada'), node('Cleo'), node('Ben')].map(n => n.classList.contains('dim'))).toEqual([false, false, true]);
    fireEvent.pointerLeave(agent('Ada'));
    expect(document.querySelector('.dim')).toBeNull();
    // Chosen, the same.
    fireEvent.click(agent('Ada'));
    expect(node('Ben')).toHaveClass('dim');
  });

  it('a count says who, how many, and is chosen; a task alone has no number', () => {
    const task: Task = { id: 't', title: 'Write the page', giver: 'ada', giverName: 'Ada', owner: 'cleo', ownerName: 'Cleo', state: 'open', at: soon(), updatedAt: soon(), log: [] };
    render(board(TEAM, { links: [link('ada', 'ben', 4)], tasks: [task] }));
    const count = screen.getByRole('button', { name: 'Ada and Ben, 4 messages today, read the exchange' });
    expect(count).toHaveTextContent(/^4$/);
    expect(screen.getByRole('button', { name: 'Ada and Cleo, Open task: Write the page, read the exchange' })).toHaveTextContent(/^Task$/);
    fireEvent.click(count);
    expect(count).toHaveAttribute('aria-expanded', 'true');
    expect([node('Ada'), node('Ben'), node('Cleo')].map(n => n.classList.contains('sel'))).toEqual([true, true, false]);
  });

  it('an old line is drawn without its count until one of its agents is pointed at', () => {
    render(board(TEAM, { links: [{ ...link('ada', 'ben'), at: new Date(Date.now() - 3_600_000).toISOString() }] }));
    expect(document.querySelectorAll('.board-lines path')).toHaveLength(1);
    expect(document.querySelector('.board-chip')).toBeNull();
    fireEvent.pointerEnter(agent('Ben'));
    expect(document.querySelector('.board-chip')).toHaveTextContent('2');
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
    // A message draws a line, and no agent.
    draws.clear();
    rerender(board(many.map((s, i) => ({ ...s, state: i === 7 ? 'waiting_permission' as const : s.state, ...(i === 3 ? { lastMessage: { id: 'm', to: 'Bot4', peer: 'bot4', summary: 's', at: soon() } } : {}) })), { links: [link('bot3', 'bot4', 1)] }));
    expect(draws.size).toBe(0);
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

it('under .62 only name and badge', () => {
  // jsdom applies no sheet of ours: the class the camera sets, and what the sheet hides under it.
  render(board([session('Ada', { state: 'waiting_permission' })]));
  expect(world()).not.toHaveClass('far');
  for (let i = 0; i < 3; i++) key('-');
  expect(world()).toHaveClass('far');
  expect(node('Ada')).toHaveTextContent('Your approval');
  const style = document.createElement('style');
  style.textContent = readSheet();
  document.head.append(style);
  expect(node('Ada').querySelector('.board-topic')).not.toBeVisible();
  expect(node('Ada').querySelector('.board-label b')).toBeVisible();
  expect(node('Ada').querySelector('.board-badge')).toBeVisible();
  style.remove();
});
