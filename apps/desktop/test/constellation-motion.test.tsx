import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Projects, Session, SessionLink, Task } from '@ledge/protocol';
import { setPack, type Pack } from '@ledge/ui/pack';
import './pointer';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import { initialNav } from '../src/nav/state';
import { mainOrder } from '../src/nav/agents';
import { Board, type BoardProps } from '../src/atelier/constellation/Board';
import { SHIFT_ID } from '../src/atelier/constellation/motion/useBoardShift';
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

interface Played { el: Element; frames: Keyframe[]; ms: number; delay: number; easing: string | undefined; cancelled: boolean; onfinish: (() => void) | null; cancel(): void }
let played: Played[] = [];
/** What slides to its new place (motion/useBoardShift.ts), apart from who comes and goes. */
let slid: Played[] = [];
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
const filing = { seated: null, carry: vi.fn(), canFile: vi.fn(() => true), file: vi.fn() };
const navOf = (paused: boolean, project = 'all') => { const nav = initialNav({ helpers: false, paused } as Parameters<typeof initialNav>[0]); return { ...nav, place: { ...nav.place, project } } as typeof nav; };
const machines = (...ids: string[]) => ids.map(id => ({ id, ready: true }));
const NAV = navOf(false), PAUSED = navOf(true), ONLY_SHOP = navOf(false, 'shop');
const board = (sessions: readonly Session[], links: readonly SessionLink[] | null = LINKS, o: Partial<BoardProps> = {}) => (
  <ScreenKeysContext value={screenKeys}>
    <Board nav={NAV} dispatch={vi.fn()} sessions={sessions} projects={PROJECTS} order={mainOrder([...sessions], PROJECTS)} projectIdOf={projectIdOf}
      filing={filing as unknown as BoardProps['filing']} actions={actions} menu={menu as unknown as BoardProps['menu']} links={links} renderChat={() => null} renderPair={() => null} onOpenTab={() => {}} canShowScreen={() => true} machines={machines('local')} {...o} />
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
  localStorage.clear(); vi.clearAllMocks(); played = []; slid = []; reduced.on = false;
  Element.prototype.animate = function (this: Element, frames: Keyframe[], o: KeyframeAnimationOptions) {
    const one: Played = { el: this, frames, ms: Number(o.duration), delay: Number(o.delay ?? 0), easing: o.easing, cancelled: false, onfinish: null, cancel() { this.cancelled = true; } };
    (o.id === SHIFT_ID ? slid : played).push(one);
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

  it('a star leaves the sender, then the message; the line has no count to pop', async () => {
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
    expect(played.some(p => p.el.matches('.board-chip') && p.ms === 360)).toBe(false);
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

  it('a task given is one too, and its count pops', async () => {
    const { rerender } = render(board(team()));
    const task: Task = { id: 't', title: 'Read', giver: 'local:dan', giverName: 'Dan', owner: 'local:ben', ownerName: 'Ben', state: 'open', at: ago(), updatedAt: ago(), log: [] };
    rerender(board(team(), LINKS, { tasks: [task] }));
    expect(stars()[0]).toHaveClass('task');
    await finish();
    const pop = played.find(p => p.el.matches('.board-chip') && p.ms === 360);
    expect((pop!.el as HTMLElement).dataset.line).toBe(BEN_DAN);
  });

  /** Every star that has left so far. */
  const left = () => played.filter(p => p.el.matches('.board-traveller')).length;
  const say = (sessions: readonly Session[], to: string, id: string) => wrote(sessions, 'ada', to).map(s => (s.id === 'local:ada' ? { ...s, lastMessage: { ...s.lastMessage!, id } } : s));

  it.each([['a daemon that sends no links', null], ['links that say nothing yet', []]])('is the first of the day only, whoever else is written to between: %s', async (_, links) => {
    const { rerender } = render(board(team(), links));
    const stars: number[] = [];
    for (const [i, to] of ['ben', 'cleo', 'ben', 'cleo', 'ben'].entries()) {
      rerender(board(say(team(), to, `m${i}`), links));
      await settle(); await finish();
      stars.push(left());
    }
    expect(stars).toEqual([1, 2, 2, 2, 2]);
    expect(letters()).toHaveLength(5);
  });

  it('two written to at once, before their links come: one star each, and both messages travel', async () => {
    const { rerender } = render(board(team(), []));
    rerender(board(say(team(), 'ben', 'm1'), []));
    await settle();
    rerender(board(say(team(), 'cleo', 'm2'), []));
    await settle();
    rerender(board(say(team(), 'cleo', 'm2'), [link('ada', 'ben', 1), link('ada', 'cleo', 1)]));
    await settle();
    await finish();
    expect(left()).toBe(2);
    expect(letters()).toHaveLength(2);
    expect(extras()).toHaveLength(0);
  });

  it('one drawn while paused has been seen; the next day, it is a first one again', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 12) });
    const { rerender } = render(board(team(), [], { nav: PAUSED }));
    rerender(board(say(team(), 'ben', 'm1'), [], { nav: PAUSED }));
    rerender(board(say(team(), 'cleo', 'm2'), []));
    rerender(board(say(team(), 'ben', 'm3'), []));
    expect(left()).toBe(1);
    vi.setSystemTime(new Date(2026, 11, 31, 9));
    rerender(board(team(), []));
    rerender(board(say(team(), 'ben', 'm4'), []));
    expect(left()).toBe(2);
  });

  it.each([['late', 30], ['ahead', -30]])("plays whatever another machine's clock says: %s", (_, min) => {
    const { rerender } = render(board(team(), []));
    rerender(board(team(), [link('ada', 'ben', 2, min)]));
    expect(stars()).toHaveLength(1);
  });

  const given = (at: string, extra: Partial<Task> = {}): Task => ({ id: 't', title: 'Read', giver: 'local:dan', giverName: 'Dan', owner: 'local:ben', ownerName: 'Ben', state: 'open', at, updatedAt: at, log: [], ...extra });
  it('two that only share an older task still have their first contact of the day to come', () => {
    const older = given(ago(2 * 24 * 60));
    const { rerender } = render(board(team(), LINKS, { tasks: [older] }));
    // Its note is no contact: neither is the line that comes back with it.
    rerender(board(team(), LINKS));
    rerender(board(team(), LINKS, { tasks: [{ ...older, updatedAt: ago() }] }));
    expect(left()).toBe(0);
    rerender(board(team(), LINKS));
    rerender(board(team(), [...LINKS, link('ben', 'dan', 1)]));
    expect(left()).toBe(1);
  });

  it('a new task between two whose older one is over is their first contact of the day', () => {
    const older = given(ago(2 * 24 * 60));
    const { rerender } = render(board(team(), LINKS, { tasks: [older] }));
    rerender(board(team(), LINKS));
    rerender(board(team(), LINKS, { tasks: [{ ...given(ago()), id: 'new' }] }));
    expect(left()).toBe(1);
  });

  it('a task given today, then counted by the daemon, plays once', () => {
    const { rerender } = render(board(team()));
    rerender(board(team(), LINKS, { tasks: [given(ago())] }));
    expect(left()).toBe(1);
    // Done before the count comes: its line goes, then comes back.
    rerender(board(team(), LINKS));
    rerender(board(team(), [...LINKS, link('ben', 'dan', 1)]));
    expect(left()).toBe(1);
  });

  it("a machine's first links come in silence, what follows is new", () => {
    const far = ['Eve', 'Fay', 'Gus'].map(n => ({ ...session(n, { machineId: 'far' }), id: `far:${n.toLowerCase()}` })), all = [...team(), ...far];
    const there = (a: string, b: string): SessionLink => ({ a: `far:${a}`, b: `far:${b}`, n: 1, at: ago() });
    const both = { machines: machines('local', 'far') };
    const { rerender } = render(board(all, LINKS, both));
    rerender(board(all, [...LINKS, there('eve', 'fay')], both));
    expect(played).toHaveLength(0);
    rerender(board(all, [...LINKS, there('eve', 'fay'), there('fay', 'gus')], both));
    expect(stars()).toHaveLength(1);
  });

  it("the day's links that come after the agents are no contact, nor are the open tasks", () => {
    const { rerender } = render(board(team(), null));
    rerender(board(team(), [link('ada', 'ben', 1)]));
    rerender(board(team(), [link('ada', 'ben', 1)], { tasks: [{ id: 't', title: 'Read', giver: 'local:dan', giverName: 'Dan', owner: 'local:ben', ownerName: 'Ben', state: 'open', at: ago(30), updatedAt: ago(30), log: [] }] }));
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
    // Its times are its own: eased, it would be half gone after 0.9 s.
    expect(played.find(p => p.el.matches('.board-relay'))).toMatchObject({ ms: 2200, easing: 'linear' });
    expect(played.find(p => p.ms === 800)!.el.closest('.board-agent')).toBe(agent('Zed').parentElement);
    await finish();
    atRest();
  });

  const relieved = (all: readonly Session[], name: string, heir: string): Session[] => {
    const old = all.find(s => s.name === name)!;
    return [...all.map(s => (s === old ? { ...s, state: 'exited' as const } : s)), session(heir, { relieves: { id: old.id, name, at: ago() } })];
  };

  it('during its arrival, the arrival alone goes on', async () => {
    const { rerender } = render(board(team()));
    rerender(board([...team(), session('Eve')]));
    rerender(board(relieved([...team(), session('Eve')], 'Eve', 'Zed')));
    expect(played.filter(p => p.ms === 800)).toHaveLength(0);
    expect(agent('Zed').parentElement!.querySelectorAll('.board-halo')).toHaveLength(1);
    expect(ghosts()).toHaveLength(0);
    await finish();
    atRest();
  });

  it("in the same update as another agent's exit, each plays its own", async () => {
    const { rerender } = render(board(team()));
    rerender(board(relieved(team(), 'Ada', 'Zed').filter(s => s.name !== 'Ben')));
    expect(ghosts()).toHaveLength(1);
    expect(ghosts()[0]).toHaveTextContent('Ben');
    expect(played.filter(p => p.ms === 800).map(p => p.el.closest('.board-agent'))).toEqual([agent('Zed').parentElement]);
    await finish();
    atRest();
  });

  it('the one relieved, resumed, arrives on a seat of its own and leaves its heir alone', async () => {
    const all = relieved(team(), 'Ada', 'Zed');
    const { rerender } = render(board(all.filter(s => s.name !== 'Ada'), LINKS, { archived: [{ ...all[0]!, archivedAt: ago() }] }));
    rerender(board(all.map(s => (s.name === 'Ada' ? { ...s, state: 'idle' as const, handover: { state: 'done' as const, at: ago(), to: 'local:zed' } } : s)) as Session[]));
    expect(agent('Ada').parentElement).toHaveAttribute('data-seat', 'local:ada#2');
    expect(document.querySelectorAll('.board-halo')).toHaveLength(1);
    expect(agent('Ada').parentElement).toContainElement(document.querySelector('.board-halo'));
    expect(ghosts()).toHaveLength(0);
    await finish();
    atRest();
  });
});

describe('a pack', () => {
  const colours = { base: '#14222e', coral: '#4fc3d9' }, url = (n: string) => `blob:http://localhost/${n}`;
  const strip = (extra: object = {}) => ({ image: url('leaves'), frames: 12, ...extra });
  type Animations = NonNullable<NonNullable<Pack['atelier']>['animations']>;
  const wear = (animations: Animations, extra: Partial<Pack> = {}) => act(() => setPack({ id: 'p', name: 'P', palette: { dark: colours, light: colours }, mascots: { claude: { rest: url('rest'), moving: url('moving') } }, atelier: { animations }, ...extra }));
  afterEach(() => act(() => setPack(null)));
  const strips = () => document.querySelectorAll<HTMLElement>('.board-strip');
  const figures = () => [...document.querySelectorAll<HTMLElement>('.board-face')];
  const everyExtra = () => document.querySelectorAll('.board-strip, .board-face').length + extras().length;
  const WALK: Animations = { arrive: { moves: 'walk', image: 'moving', duration: 1000 }, leave: { moves: 'walk', image: 'moving', duration: 900 }, relay: { moves: 'hop', duration: 700 }, connect: { effect: strip({ size: 64, loop: true }), line: '#ffe08a', duration: 1100 } };
  const FALL: Animations = { arrive: { duration: 900, moves: [{ at: 0, y: -260, opacity: 0 }, { at: 0.6, y: 0, opacity: 1 }], effect: strip({ size: 240, at: 0.55 }) } };
  const eveComes = () => { const { rerender } = render(board(team())); rerender(board([...team(), session('Eve')], [...LINKS, ...EVE])); return rerender; };

  it('moves its mascot in, then its lines are drawn and the real one is there', async () => {
    wear(WALK);
    eveComes();
    const [figure] = figures(), walk = played.find(p => p.el === figure)!;
    expect(agent('Eve')).toContainElement(figure!);
    expect(figure!.querySelector('img')).toHaveAttribute('src', url('moving'));
    expect([walk.ms, walk.frames.at(-1)!.transform]).toEqual([1000, 'translate(0px, 0px) rotate(0deg) scale(1)']);
    // It comes from outside, turned towards its place.
    const from = /translate\((-?210)px/.exec(String(walk.frames[0]!.transform))![1];
    expect(figure!.querySelector<HTMLElement>('img')!.style.scale).toBe(from === '210' ? '-1 1' : '1 1');
    expect(played.filter(p => p.el.matches('.board-wires path')).map(p => p.delay)).toEqual([950, 995, 1040]);
    expect(document.querySelectorAll('.board-halo')).toHaveLength(0);
    await finish();
    atRest();
    expect(everyExtra()).toBe(0);
    expect(agent('Eve').querySelector('img')).toHaveAttribute('src', url('rest'));
  });

  it.each([['moving', true], ['as it is', false]])('its mascot %s turns the way it looks, on both sides', (_, shown) => {
    wear({ leave: { moves: [{ at: 1, x: 100, rotate: 30 }], ...(shown ? { image: 'moving' as const } : {}) } });
    const { rerender } = render(board(team()));
    rerender(board([]));
    const gone = figures().map(f => /translate\((-?)100px, 0px\) rotate\((.+?)deg/.exec(String(played.find(p => p.el === f)!.frames.at(-1)!.transform))!.slice(1).join('|'));
    expect(new Set(gone)).toEqual(new Set(shown ? ['|30', '-|-30'] : ['|30', '-|30']));
  });

  it.each([['another pack', { id: 'q', name: 'Q', mascots: { claude: { rest: url('other') } } } as Pack], ['Ledge’s own look', null]])('%s put on meanwhile ends what the former one plays', async (_, next) => {
    wear(WALK);
    eveComes();
    expect(figures()).toHaveLength(1);
    act(() => setPack(next));
    atRest();
    expect(everyExtra()).toBe(0);
  });

  it('plays its strip over the agent, once, from its moment', async () => {
    wear(FALL);
    eveComes();
    expect(strips()).toHaveLength(1);
    expect(strips()[0]!.style.backgroundImage).toContain(url('leaves'));
    const passes = played.find(p => p.el === strips()[0] && p.frames[1]!.backgroundPosition)!;
    expect([Math.round(passes.delay), passes.ms, passes.easing, passes.frames[1]!.backgroundPosition]).toEqual([495, 700, 'steps(12)', '-2880px 0px']);
    await finish();
    atRest();
    expect(everyExtra()).toBe(0);
  });

  it('a missing moment plays Étoile', async () => {
    wear({ leave: WALK.leave });
    eveComes();
    expect(document.querySelectorAll('.board-halo')).toHaveLength(1);
    expect(figures()).toHaveLength(0);
    await finish();
    atRest();
  });

  it.each([
    ['in a theme it has no colours for', WALK, { palette: {} }],
    ['for a tool it gives no mascot', WALK, { mascots: { codex: { rest: url('c') } } }]
  ])('%s, Étoile plays', (_, animations, extra) => {
    wear(animations, extra);
    eveComes();
    expect(document.querySelectorAll('.board-halo')).toHaveLength(1);
    expect(figures()).toHaveLength(0);
  });

  it('without its images, the movement plays with the mascot as it is, and no strip', () => {
    wear({ arrive: { ...FALL.arrive!, image: 'moving', effect: strip({ image: 'leaves.webp' }) } }, { mascots: { claude: { rest: url('rest'), moving: 'moving.webp' } } });
    eveComes();
    expect(figures()[0]!.querySelector('img')).toHaveAttribute('src', url('rest'));
    expect(strips()).toHaveLength(0);
  });

  it('takes its mascot out, whose copy goes even when its strip lasts longer', async () => {
    wear({ leave: { moves: [{ at: 1, x: 100 }], duration: 200, effect: strip({ loop: true }) } });
    const { rerender } = render(board(team()));
    rerender(board(team().filter(s => s.name !== 'Ben')));
    expect(ghosts()[0]!.querySelectorAll('.board-face, .board-strip')).toHaveLength(2);
    // The figure is over after 150 + 200 ms.
    expect(played.find(p => p.el === figures()[0])).toMatchObject({ delay: 150, ms: 200 });
    await finish();
    atRest();
    expect(everyExtra()).toBe(0);
  });

  it('a relay keeps « Relève »', async () => {
    wear(WALK);
    const { rerender } = render(board(team()));
    const [ada, ...rest] = team() as [Session, ...Session[]];
    rerender(board([{ ...ada, state: 'exited' }, ...rest, session('Zed', { relieves: { id: ada.id, name: ada.name, at: ago() } })]));
    expect(tags()).toEqual(['Handover']);
    expect(played.find(p => p.el === figures()[0])).toMatchObject({ ms: 700, easing: 'linear' });
    await finish();
    atRest();
    expect(everyExtra()).toBe(0);
  });

  it("its strip draws the line of a first contact, in the pack's colour until it is there; the envelope waits for it", async () => {
    wear(WALK);
    const { rerender } = render(board(team()));
    rerender(board(wrote(team(), 'dan', 'ben')));
    await settle();
    const [star] = stars() as unknown as [HTMLElement];
    expect(star.querySelector('.board-star')).toBeNull();
    expect(star.querySelector('.board-strip')).not.toBeNull();
    expect(star.style.getPropertyValue('--tone')).toBe('#ffe08a');
    expect(document.querySelector<SVGElement>('.board-wires')!.style.getPropertyValue('--tone')).toBe('#ffe08a');
    expect(played.find(p => p.el === star)).toMatchObject({ delay: 200, ms: 1100 });
    expect(letters()).toHaveLength(0);
    await finish();
    expect(letters()).toHaveLength(1);
    expect(everyExtra()).toBe(0);
    // Nothing of it stays on the board's own line.
    expect(document.querySelector('.board-lines')!.outerHTML).not.toContain('ffe08a');
  });

  it('a task given keeps the colour that says so', () => {
    wear(WALK);
    const { rerender } = render(board(team()));
    rerender(board(team(), LINKS, { tasks: [{ id: 't', title: 'Read', giver: 'local:dan', giverName: 'Dan', owner: 'local:ben', ownerName: 'Ben', state: 'open', at: ago(), updatedAt: ago(), log: [] }] }));
    expect((stars()[0] as HTMLElement).style.getPropertyValue('--tone')).toBe('');
  });

  it('pause stops a pack too', async () => {
    wear({ ...WALK, arrive: FALL.arrive });
    const rerender = eveComes();
    const now = [...team(), session('Eve')];
    rerender(board(wrote(now, 'dan', 'ben').filter(s => s.name !== 'Cleo'), [...LINKS, ...EVE]));
    await settle();
    expect(everyExtra()).toBeGreaterThan(4);
    rerender(board(wrote(now, 'dan', 'ben').filter(s => s.name !== 'Cleo'), [...LINKS, ...EVE], { nav: PAUSED }));
    atRest();
    expect(everyExtra()).toBe(0);
  });

  it('an agent leaving during its arrival leaves nothing behind', () => {
    wear(FALL);
    eveComes()(board(team()));
    atRest();
    expect(everyExtra()).toBe(0);
  });
});

describe('a relieved session resumed', () => {
  const zed = session('Zed', { relieves: { id: 'local:ada', name: 'Ada', at: ago(20) } });
  const ada = { ...session('Ada'), handover: { state: 'done' as const, at: ago(20), to: 'local:zed' } };
  const others = team().slice(1), back = [ada, ...others, zed] as Session[];
  // The day's exchanges are dated once, whoever's line they are on.
  const last = ago(5), at = (min: number) => new Date(Date.parse(last) - min * 60_000).toISOString();
  const day = (a: string, b: string, n: number, min: number) => ({ ...link(a, b, n), at: at(min) });
  const before = [day('ben', 'zed', 7, 0), day('cleo', 'zed', 2, 25)];
  const apart = [day('ada', 'ben', 5, 0), day('ben', 'zed', 2, 7), day('ada', 'cleo', 1, 26), day('cleo', 'zed', 1, 25)];
  const old = { archived: [{ ...ada, state: 'exited' as const, archivedAt: ago(19) }] };

  it('takes its old exchanges back from its heir: no first contact', async () => {
    const { rerender } = render(board([...others, zed], before, old));
    rerender(board(back, before));
    expect(agent('Ada').parentElement).toHaveAttribute('data-seat', 'local:ada#2');
    await finish();
    // The daemon tells the shared count apart a moment later: Ada's own was even the latest.
    rerender(board(back, apart));
    expect(stars()).toHaveLength(0);
    // What it says next is new.
    rerender(board(back, [...apart, link('ada', 'dan', 1)]));
    expect(stars()).toHaveLength(1);
  });
});

describe('the board goes away', () => {
  it('in the middle of everything: nothing is left running, and what waits is told', async () => {
    vi.useFakeTimers();
    const { rerender, unmount } = render(board(team()));
    rerender(board([...wrote(team(), 'dan', 'ben').slice(1), session('Eve')], [...LINKS, ...EVE]));
    await settle();
    expect(running().length).toBeGreaterThan(0);
    unmount();
    expect(running()).toHaveLength(0);
    expect(extras()).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(6000); });
    expect(letters()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what plays nothing', () => {
  const inDocs = () => [...team(), session('Eve', { cwd: '/w/docs' })];

  it('opening animates nothing, the first snapshot included', () => {
    const { rerender } = render(board([], null, { machines: [{ id: 'local', ready: false }] }));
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

  it('a machine that goes and comes back with others than it left, one that joins, one that is lost', () => {
    const far = (name: string, extra: Partial<Session> = {}): Session => ({ ...session(name, { machineId: 'far', ...extra }), id: `far:${name.toLowerCase()}` });
    const both = { machines: machines('local', 'far') }, down = { machines: [{ id: 'local', ready: true }, { id: 'far', ready: false }] };
    const { rerender } = render(board([...team(), far('Eve'), far('Fay')], LINKS, both));
    rerender(board([...team(), far('Eve', { offline: true }), far('Fay', { offline: true })], LINKS, down));
    rerender(board([...team(), far('Eve'), far('Gus'), far('Hal')], LINKS, both));
    // Taken off the list of machines: it is there, then it is not.
    rerender(board(team()));
    rerender(board([...team(), far('Eve'), far('Gus')], LINKS, both));
    expect(played).toHaveLength(0);
  });

  it('but the only agent of a machine that was there does arrive, however long ago it first started', () => {
    const { rerender } = render(board([], []));
    rerender(board([session('Ada')], []));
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

describe('a zone that takes another size', () => {
  const live = () => slid.filter(p => !p.cancelled);
  const of = (el: Element | null) => live().filter(p => p.el === el);
  const nodeOf = (name: string) => agent(name).parentElement!;
  const zone = () => document.querySelector<HTMLElement>('.board-zone')!;
  const at = (name: string) => [parseFloat(zone().style.left) + parseFloat(nodeOf(name).style.left), parseFloat(zone().style.top) + parseFloat(nodeOf(name).style.top)] as const;
  const wire = () => [...document.querySelectorAll<SVGPathElement>('.board-lines path')].find(p => p.dataset.line === 'local:ada\nlocal:cleo')!;
  const without = (name: string) => team().filter(s => s.name !== name);

  it('its ground, its title, its agents and their lines go there in 480 ms, from where they stood', () => {
    const { rerender } = render(board(team()));
    const ground = document.querySelector<HTMLElement>('.board-ground')!, { width, height } = ground.style, before = at('Cleo');
    const d = wire().getAttribute('d')!;
    rerender(board(without('Ben')));
    expect(ground.style.width).not.toBe(width);
    expect(live().every(p => p.ms === 480)).toBe(true);
    expect(of(ground)[0]!.frames.map(f => [f.width, f.height])).toEqual([[width, height], [ground.style.width, ground.style.height]]);
    const now = at('Cleo');
    expect(of(nodeOf('Cleo'))[0]!.frames).toEqual([{ translate: `${before[0] - now[0]}px ${before[1] - now[1]}px` }, { translate: '0px 0px' }]);
    expect(of(zone().querySelector('h2'))).toHaveLength(1);
    const line = wire();
    expect(of(line)[0]!.frames).toEqual([{ d: `path("${d}")` }, { d: `path("${line.getAttribute('d')}")` }]);
    // The one who leaves plays its exit where it was.
    expect(ghosts()).toHaveLength(1);
    act(() => { for (const p of slid) p.onfinish?.(); });
    expect(live()).toHaveLength(0);
  });

  it('one still on its way goes on from where it is seen', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const { rerender } = render(board(team()));
    const from = at('Cleo');
    rerender(board(without('Ben')));
    const to = at('Cleo');
    // Half of the time is seven eighths of the way.
    clock.mockReturnValue(1240);
    rerender(board(without('Ben').filter(s => s.name !== 'Dan')));
    expect(of(nodeOf('Cleo'))).toHaveLength(1);
    const now = at('Cleo'), [x, y] = String(of(nodeOf('Cleo'))[0]!.frames[0]!.translate).split(' ').map(parseFloat) as [number, number];
    expect(x).toBeCloseTo(from[0] / 8 + to[0] * 7 / 8 - now[0]);
    expect(y).toBeCloseTo(from[1] / 8 + to[1] * 7 / 8 - now[1]);
  });

  it('nothing slides for a relay, a message, a filter, the opening, nor under the hand', () => {
    const [ada, ...rest] = team() as [Session, ...Session[]], docs = session('Eve', { cwd: '/w/docs' });
    const { rerender } = render(board([...team(), docs], null));
    rerender(board([...team(), docs]));
    rerender(board([...wrote(team(), 'dan', 'ben'), docs]));
    rerender(board([{ ...ada, state: 'exited' }, ...rest, docs, session('Zed', { relieves: { id: ada.id, name: ada.name, at: ago() } })]));
    rerender(board([...team(), docs], LINKS, { nav: ONLY_SHOP }));
    rerender(board([...team(), docs]));
    fireEvent.pointerDown(document.querySelector('.board-zone h2')!, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: 90, clientY: 60 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    expect(slid).toHaveLength(0);
  });

  it.each([['the pause', PAUSED, false], ['the setting', NAV, true]])('held still by %s, it is there at once', (_, nav, setting) => {
    reduced.on = setting;
    const { rerender } = render(board(team(), LINKS, { nav }));
    rerender(board(without('Ben'), LINKS, { nav }));
    expect(slid).toHaveLength(0);
    expect(zone().style.width).toBe('800px');
  });
});
