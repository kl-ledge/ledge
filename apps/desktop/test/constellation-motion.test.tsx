import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Projects, Session, SessionLink, Task } from '@ledge/protocol';
import './pointer';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import { initialNav } from '../src/nav/state';
import { mainOrder } from '../src/nav/agents';
import { Board, type BoardProps } from '../src/atelier/constellation/Board';
import { changesOf, type BoardShot } from '../src/atelier/constellation/motion/changes';

const PROJECTS: Projects = { projects: ['shop', 'docs'].map((id, i) => ({ id, name: id === 'shop' ? 'Shop' : 'Docs', color: i ? 'amber' as const : 'blue' as const, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] })), rules: [] };
const projectIdOf = (s: Session) => PROJECTS.projects.find(p => s.cwd === `/w/${p.id}`)?.id ?? null;
const ago = (min = 0) => new Date(Date.now() - min * 60_000).toISOString();
const session = (name: string, extra: Partial<Session> = {}) => fakeSession(`local:${name.toLowerCase()}`, { name, cwd: '/w/shop', state: 'idle', source: 'launcher', tmuxSession: `t-${name}`, startedAt: ago(300), lastActivityAt: ago(), machineId: 'local', ...extra });
const team = () => ['Ada', 'Ben', 'Cleo', 'Dan'].map(n => session(n));
const link = (a: string, b: string, n = 3, min = 0): SessionLink => ({ a: `local:${a}`, b: `local:${b}`, n, at: ago(min) });
const LINKS = [link('ada', 'ben'), link('ada', 'cleo')];
const EVE = [link('ada', 'eve'), link('ben', 'eve'), link('cleo', 'eve')];
const wrote = (sessions: readonly Session[], from: string, to: string): Session[] =>
  sessions.map(s => (s.id === `local:${from}` ? { ...s, lastMessage: { id: `m-${from}-${to}`, to, peer: to, summary: 'Hello', at: ago() } } : s));

interface Played { el: Element; frames: Keyframe[]; ms: number; delay: number; cancelled: boolean; onfinish: (() => void) | null; cancel(): void }
let played: Played[] = [];
/** Ends what plays, in the order of its times, and what follows. */
const finish = () => act(async () => {
  for (let left = true; left;) {
    const now = played.filter(p => !p.cancelled && p.onfinish).sort((a, b) => a.delay + a.ms - b.delay - b.ms);
    left = now.length > 0;
    // Each ends once; one that is not taken away stays, as a real one would.
    for (const p of now) { const end = p.onfinish; p.onfinish = null; end?.(); }
    await Promise.resolve();
  }
});
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const reduced = vi.hoisted(() => ({ on: false }));
vi.mock('../src/motionPreferences', async original => ({ ...await original<typeof import('../src/motionPreferences')>(), useMotionPreferences: () => ({ reduced: reduced.on, app: reduced.on, setReduced() {} }) }));

const screenKeys: ScreenKeys = { current: null };
const actions = { request: vi.fn(), resume: vi.fn(), restore: vi.fn(), pending: null, confirm: vi.fn(), cancel: vi.fn(), allowed: () => true };
const menu = { menu: null, open: vi.fn(), rename: vi.fn(), terminal: vi.fn() };
const filing = { seated: null, canFile: vi.fn(() => true), file: vi.fn() };
const navOf = (paused: boolean, project = 'all') => { const nav = initialNav({ helpers: false, paused } as Parameters<typeof initialNav>[0]); return { ...nav, place: { ...nav.place, project } } as typeof nav; };
const NAV = navOf(false), PAUSED = navOf(true), ONLY_SHOP = navOf(false, 'shop');
const board = (sessions: readonly Session[], links: readonly SessionLink[] | null = LINKS, o: Partial<BoardProps> = {}) => (
  <ScreenKeysContext value={screenKeys}>
    <Board nav={NAV} dispatch={vi.fn()} sessions={sessions} projects={PROJECTS} order={mainOrder([...sessions], PROJECTS)} projectIdOf={projectIdOf}
      filing={filing as unknown as BoardProps['filing']} actions={actions} menu={menu as unknown as BoardProps['menu']} links={links} renderChat={() => null} renderPair={() => null} onOpenTab={() => {}} canShowScreen={() => true} {...o} />
  </ScreenKeysContext>
);
const agent = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const letters = () => played.filter(p => p.el.classList.contains('board-fly'));
const stars = () => document.querySelectorAll('.board-traveller');
const ghosts = () => document.querySelectorAll('.board-gone');
const tags = () => [...document.querySelectorAll('.board-relay')].map(t => t.textContent);
/** Everything the animations add to the board. */
const extras = () => document.querySelectorAll('.board-halo, .board-wires, .board-traveller, .board-gone, .board-relay, .board-pulse');
const running = () => played.filter(p => !p.cancelled);
/** At its final state: no element more, and no animation holding anything. */
const atRest = () => { expect(extras()).toHaveLength(0); expect(running()).toHaveLength(0); };

beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks(); played = []; reduced.on = false;
  Element.prototype.animate = function (this: Element, frames: Keyframe[], o: KeyframeAnimationOptions) {
    const one: Played = { el: this, frames, ms: Number(o.duration), delay: Number(o.delay ?? 0), cancelled: false, onfinish: null, cancel() { this.cancelled = true; } };
    played.push(one);
    return one as unknown as Animation;
  } as unknown as typeof Element.prototype.animate;
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); delete (Element.prototype as { animate?: unknown }).animate; });

describe('what changed', () => {
  const shot = (seats: Record<string, string>, links: string[] = [], talkers: Record<string, string> = {}): BoardShot => ({ seats: new Map(Object.entries(seats)), links: new Set(links), talkers: new Map(Object.entries(talkers)) });
  const three = { a: 'a', b: 'b', c: 'c' };

  it('nothing at the opening', () => { expect(changesOf(null, shot(three, ['a\nb']))).toEqual([]); });
  it('an arrival with three links gives one arrive, no connect', () => {
    expect(changesOf(shot(three), shot({ ...three, d: 'd' }, ['a\nd', 'b\nd', 'c\nd']))).toEqual([{ kind: 'arrive', seat: 'd' }]);
  });
  it('a first message between two shown agents gives one connect, from the sender', () => {
    expect(changesOf(shot(three), shot(three, ['a\nb'], { 'a\nb': 'b' }))).toEqual([{ kind: 'connect', key: 'a\nb', from: 'b', to: 'a' }]);
  });
  it('a second message gives nothing', () => {
    expect(changesOf(shot(three, ['a\nb'], { 'a\nb': 'a' }), shot(three, ['a\nb'], { 'a\nb': 'b' }))).toEqual([]);
  });
  it('a relay is not a leave and an arrive, nor a new contact with those it knew', () => {
    expect(changesOf(shot(three, ['a\nb']), shot({ ...three, a: 'z' }, ['b\nz']))).toEqual([{ kind: 'relay', seat: 'a' }]);
  });
});

describe('an arrival', () => {
  it('traces its circle, then its lines, and ends at the final state', async () => {
    const { rerender } = render(board(team()));
    rerender(board([...team(), session('Eve')], [...LINKS, ...EVE]));
    expect(document.querySelectorAll('.board-halo')).toHaveLength(1);
    expect(agent('Eve').parentElement).toContainElement(document.querySelector('.board-halo'));
    const wires = played.filter(p => p.el.matches('.board-wires path'));
    expect(wires.map(p => [p.delay, p.ms])).toEqual([[620, 420], [665, 420], [710, 420]]);
    // Eve's end first, whichever end of the line that is.
    const own = [...document.querySelectorAll<SVGPathElement>('.board-lines path')].filter(p => p.dataset.line!.includes('eve'));
    expect(wires.map(p => p.frames[0]!.strokeDashoffset)).toEqual(own.map(p => (p.dataset.from === 'local:eve' ? 1 : -1)));
    expect(own.every(p => running().some(r => r.el === p && r.frames.every(f => f.opacity === 0)))).toBe(true);
    expect(stars()).toHaveLength(0);
    await finish();
    atRest();
  });

  it('several together start 110 ms apart, the last one draws the line they share', () => {
    const { rerender } = render(board(team()));
    rerender(board([...team(), session('Eve'), session('Fay')], [...LINKS, link('eve', 'fay')]));
    const at = (name: string) => played.find(p => p.el === agent(name).querySelector('.board-ring'))!.delay - 520;
    expect(Math.round(Math.abs(at('Fay') - at('Eve')))).toBe(110);
    const [wire] = played.filter(p => p.el.matches('.board-wires path'));
    expect(played.filter(p => p.el.matches('.board-wires path'))).toHaveLength(1);
    expect(wire!.delay).toBeCloseTo(110 + 620, 0);
  });

  it('a click during the arrival opens the chat', () => {
    const { rerender } = render(board(team()));
    rerender(board([...team(), session('Eve')]));
    fireEvent.click(agent('Eve'));
    expect(screen.getByRole('dialog')).toHaveAccessibleName("Eve's chat");
    expect(document.querySelectorAll('.board-halo')).toHaveLength(1);
  });

  it('an agent leaving during its arrival leaves nothing behind', async () => {
    const { rerender } = render(board(team()));
    rerender(board([...team(), session('Eve')], [...LINKS, ...EVE]));
    rerender(board(team()));
    atRest();
    await finish();
    atRest();
  });

  it('one that takes over from a session closed today says so', async () => {
    const old = session('Eve', { state: 'exited', startedAt: ago(200), exitedAt: ago(1), archivedAt: ago(1) });
    const { rerender } = render(board(team(), LINKS, { archived: [old] }));
    rerender(board([...team(), { ...session('Eve', { startedAt: ago() }), id: 'local:eve2' }], LINKS, { archived: [old] }));
    expect(tags()).toEqual(['Handover']);
    await finish();
    atRest();
  });

  it('a window that shows nothing says no end: a line still becomes ready, and nothing stays', async () => {
    vi.useFakeTimers();
    const { rerender } = render(board(team()));
    rerender(board([...team(), session('Eve')], [...LINKS, ...EVE]));
    expect(extras().length).toBeGreaterThan(0);
    await act(async () => { vi.advanceTimersByTime(3000); });
    atRest();
  });
});

describe('an exit', () => {
  it('is played by a copy, where the agent was, that nothing reaches', async () => {
    const { rerender } = render(board(team()));
    const box = document.querySelector<HTMLElement>('.board-zone')!, was = agent('Ben').parentElement!;
    const at = [parseFloat(box.style.left) + parseFloat(was.style.left), parseFloat(box.style.top) + parseFloat(was.style.top)];
    rerender(board(team().filter(s => s.name !== 'Ben')));
    expect(ghosts()).toHaveLength(1);
    const ghost = ghosts()[0] as HTMLElement;
    expect([parseFloat(ghost.style.left), parseFloat(ghost.style.top)]).toEqual(at);
    expect(ghost).toHaveAttribute('aria-hidden', 'true');
    expect(ghost).toHaveAttribute('inert');
    expect(ghost.querySelector('[data-agent]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Ben,/ })).toBeNull();
    expect(played.filter(p => p.el.matches('.board-wires path'))).toHaveLength(1);
    await finish();
    atRest();
  });

  it('back before it is over, it arrives and the copy goes', () => {
    const { rerender } = render(board(team()));
    rerender(board(team().filter(s => s.name !== 'Ben')));
    rerender(board(team()));
    expect(ghosts()).toHaveLength(0);
    expect(agent('Ben').parentElement!.querySelector('.board-halo')).not.toBeNull();
  });

  it('read in the popup, it stays; once closed, it leaves', () => {
    const { rerender } = render(board(team()));
    fireEvent.click(agent('Ben'));
    const ben = { ...session('Ben'), state: 'exited' as const, archivedAt: ago() }, rest = team().filter(s => s.name !== 'Ben');
    rerender(board(rest, LINKS, { archived: [ben] }));
    expect(ghosts()).toHaveLength(0);
    fireEvent.click(agent('Ben'));
    expect(ghosts()).toHaveLength(1);
    expect(document.activeElement?.closest('.board-gone') ?? null).toBeNull();
  });
});

describe('a first contact', () => {
  const met = () => wrote(team(), 'dan', 'ben');
  const BEN_DAN = 'local:ben\nlocal:dan';

  it('a star leaves the sender, then the count and the message', async () => {
    const { rerender } = render(board(team()));
    rerender(board(met()));
    await settle();
    expect(stars()).toHaveLength(1);
    const line = [...document.querySelectorAll<SVGPathElement>('.board-lines path')].find(p => p.dataset.line === BEN_DAN)!;
    const star = played.find(p => p.el === stars()[0])!, [x, y] = line.getAttribute('d')!.split(' ').slice(-2);
    // Dan's end is the line's last point.
    expect(line.dataset.from).toBe('local:ben');
    expect(star.frames[0]!.transform).toBe(`translate(${x}px, ${y}px)`);
    expect([star.delay, star.ms, star.frames.length]).toEqual([200, 720, 25]);
    expect(played.find(p => p.el.matches('.board-wires path'))!.frames.map(f => f.strokeDashoffset).filter((_, i) => i % 24 === 0)).toEqual([-1, -0]);
    expect(letters()).toHaveLength(0);
    await finish();
    const pop = played.find(p => p.el.matches('.board-chip') && p.ms === 360);
    expect((pop!.el as HTMLElement).dataset.line).toBe(BEN_DAN);
    expect(letters()).toHaveLength(1);
    expect(extras()).toHaveLength(0);
  });

  it('a second message plays none', async () => {
    const { rerender } = render(board(wrote(team(), 'ada', 'ben')));
    rerender(board(wrote(team(), 'ben', 'ada')));
    await settle();
    expect(stars()).toHaveLength(0);
    expect(letters()).toHaveLength(1);
  });

  it('a task given is one too', () => {
    const { rerender } = render(board(team()));
    const task: Task = { id: 't', title: 'Read', giver: 'local:dan', giverName: 'Dan', owner: 'local:ben', ownerName: 'Ben', state: 'open', at: ago(), updatedAt: ago(), log: [] };
    rerender(board(team(), LINKS, { tasks: [task] }));
    expect(stars()[0]).toHaveClass('task');
  });

  it("the day's links that come after the agents are no contact, nor is a day's talk learnt late", () => {
    const { rerender } = render(board(team(), null));
    rerender(board(team(), [link('ada', 'ben', 1)]));
    rerender(board(team(), [link('ada', 'ben', 1), link('ben', 'cleo', 12), link('cleo', 'dan', 1, 30)]));
    expect(played).toHaveLength(0);
  });

  it('an agent leaving during a connect ends it', async () => {
    const { rerender } = render(board(team()));
    rerender(board(met()));
    await settle();
    rerender(board(met().filter(s => s.name !== 'Ben')));
    await settle();
    expect(stars()).toHaveLength(0);
    expect(document.querySelectorAll('.board-pulse')).toHaveLength(0);
    expect(ghosts()).toHaveLength(1);
    // The line the star had not drawn does not come back to leave: Ada's alone does.
    expect(document.querySelectorAll('.board-wires path')).toHaveLength(1);
    await finish();
    atRest();
    expect(letters()).toHaveLength(0);
  });

  it('waits for one that is still arriving', () => {
    const { rerender } = render(board(team()));
    const all = [...team(), session('Eve')];
    rerender(board(all));
    rerender(board(wrote(all, 'eve', 'ada')));
    expect(played.find(p => p.el === stars()[0])!.delay).toBeGreaterThan(700);
  });

  it.each([['the pause', () => {}, PAUSED], ['the setting', () => { reduced.on = true; }, NAV], ['a hidden window', () => { vi.spyOn(document, 'hidden', 'get').mockReturnValue(true); document.dispatchEvent(new Event('visibilitychange')); }, NAV]] as const)('%s ends it at once, and its message is not kept waiting', async (_, stop, nav) => {
    const { rerender } = render(board(team()));
    rerender(board(met()));
    await settle();
    stop();
    rerender(board(met(), LINKS, { nav }));
    await settle();
    atRest();
    expect(document.querySelectorAll('.board-fly')).toHaveLength(0);
  });
});

describe('a relay', () => {
  it('turns the logo of the same agent and says « Relève »', async () => {
    const { rerender } = render(board(team()));
    const [ada, ...rest] = team() as [Session, ...Session[]];
    const heir = session('Zed', { relieves: { id: ada.id, name: ada.name, at: ago() } });
    rerender(board([{ ...ada, state: 'exited' }, ...rest, heir]));
    expect(ghosts()).toHaveLength(0);
    expect(stars()).toHaveLength(0);
    expect(tags()).toEqual(['Handover']);
    expect(played.find(p => p.ms === 800)!.el.closest('.board-agent')).toBe(agent('Zed').parentElement);
    await finish();
    atRest();
  });
});

describe('what plays nothing', () => {
  const inDocs = () => [...team(), session('Eve', { cwd: '/w/docs' })];

  it('opening animates nothing, the first snapshot included', () => {
    const { rerender } = render(board([], null));
    rerender(board(team(), null));
    rerender(board(team()));
    expect(played).toHaveLength(0);
  });

  it('changing the filter animates nothing', () => {
    const { rerender } = render(board(inDocs()));
    rerender(board(inDocs(), LINKS, { nav: ONLY_SHOP }));
    expect(screen.queryByRole('button', { name: /^Eve,/ })).toBeNull();
    rerender(board(inDocs()));
    expect(agent('Eve')).toBeInTheDocument();
    expect(played).toHaveLength(0);
  });

  it('a session filed in another project neither arrives nor leaves, under a filter too', () => {
    const moved = inDocs().map(s => (s.name === 'Eve' ? { ...s, cwd: '/w/shop' } : s));
    const { rerender } = render(board(inDocs()));
    rerender(board(moved));
    rerender(board(moved, LINKS, { nav: ONLY_SHOP }));
    rerender(board(inDocs(), LINKS, { nav: ONLY_SHOP }));
    expect(screen.queryByRole('button', { name: /^Eve,/ })).toBeNull();
    rerender(board(moved, LINKS, { nav: ONLY_SHOP }));
    expect(agent('Eve')).toBeInTheDocument();
    expect(played).toHaveLength(0);
  });

  it('a machine that goes and comes back, with others than it left, nor one just joined', () => {
    const far = (name: string, extra: Partial<Session> = {}) => session(name, { machineId: 'far', ...extra });
    const { rerender } = render(board([...team(), far('Eve'), far('Fay')]));
    rerender(board([...team(), far('Eve', { offline: true }), far('Fay', { offline: true })]));
    rerender(board([...team(), far('Eve'), far('Gus'), far('Hal')]));
    rerender(board([...team(), far('Eve'), far('Gus'), far('Hal'), session('Ivy', { machineId: 'new' }), session('Jon', { machineId: 'new' })]));
    expect(played).toHaveLength(0);
    // The first one launched on a machine that had none does arrive.
    rerender(board([...team(), far('Eve'), far('Gus'), far('Hal'), session('Ivy', { machineId: 'new' }), session('Jon', { machineId: 'new' }), session('Kim', { machineId: 'other', startedAt: ago() })]));
    expect(document.querySelectorAll('.board-halo')).toHaveLength(1);
  });

  it.each([['pause', { nav: PAUSED }, false], ['reduced motion', {}, true]])('%s: no animation, final state', (_, o, less) => {
    reduced.on = less;
    const { rerender } = render(board(team(), LINKS, o));
    rerender(board([...wrote(team(), 'dan', 'ben').slice(1), session('Eve')], [...LINKS, ...EVE], o));
    expect(played).toHaveLength(0);
    expect(extras()).toHaveLength(0);
    // Nor once it moves again: it was drawn meanwhile.
    reduced.on = false;
    rerender(board([...wrote(team(), 'dan', 'ben').slice(1), session('Eve')], [...LINKS, ...EVE]));
    expect(played).toHaveLength(0);
  });

  it('nor without Element.animate, nor in a hidden window, whose changes are not kept for its return', () => {
    const { rerender } = render(board(team()));
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    rerender(board([...team(), session('Eve')]));
    hidden.mockReturnValue(false);
    rerender(board([...team(), session('Eve')], [...LINKS]));
    expect(played).toHaveLength(0);
    delete (Element.prototype as { animate?: unknown }).animate;
    rerender(board([...team(), session('Eve'), session('Fay')]));
    expect(extras()).toHaveLength(0);
  });
});
