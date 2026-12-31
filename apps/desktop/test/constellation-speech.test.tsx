import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Projects, Session, SessionLink, Task } from '@ledge/protocol';
import { setPack } from '@ledge/ui/pack';
import { declarations } from './helpers';
import './pointer';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import { initialNav } from '../src/nav/state';
import { mainOrder } from '../src/nav/agents';
import { LangProvider } from '../src/i18n/lang';
import { recipientsOf } from '../src/atelier/peer';
import { Board, type BoardProps } from '../src/atelier/constellation/Board';
import { placeBubbles, type Rect, type Side, type Standing } from '../src/atelier/constellation/speech';

const PROJECTS: Projects = { projects: ['shop', 'docs'].map((id, i) => ({ id, name: id === 'shop' ? 'Shop' : 'Docs', color: i ? 'amber' as const : 'blue' as const, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] })), rules: [] };
const projectIdOf = (s: Session) => PROJECTS.projects.find(p => s.cwd === `/w/${p.id}`)?.id ?? null;
const soon = (ms = 0) => new Date(Date.now() + ms).toISOString();
const session = (name: string, extra: Partial<Session> = {}) => fakeSession(`local:${name.toLowerCase()}`, { name, cwd: '/w/shop', state: 'idle', source: 'launcher', tmuxSession: `t-${name}`, topic: `${name}'s work`, lastActivityAt: soon(), ...extra });
const team = () => ['Ada', 'Ben', 'Cleo', 'Dan', 'Eli'].map(n => session(n));
const link = (a: string, b: string): SessionLink => ({ a: `local:${a}`, b: `local:${b}`, n: 2, at: soon() });
const ALL = [link('ada', 'ben'), link('ada', 'cleo'), link('ben', 'cleo'), link('cleo', 'dan'), link('dan', 'eli')];
/** The same sessions once `from` wrote. */
const wrote = (sessions: readonly Session[], from: string, to: string, summary = 'The list is ready', at = soon()): Session[] =>
  sessions.map(s => (s.id === `local:${from}` ? { ...s, lastMessage: { id: `m-${summary}`, to, ...(sessions.some(x => x.id === `local:${to}`) ? { peer: to } : {}), summary, at } } : s));

interface Played { el: Element; frames: Keyframe[]; ms: number; cancelled: boolean; onfinish: (() => void) | null; cancel(): void }
let played: Played[] = [];
const letters = () => played.filter(p => p.el.classList.contains('board-fly'));
const reduced = vi.hoisted(() => ({ on: false }));
vi.mock('../src/motionPreferences', async original => ({ ...await original<typeof import('../src/motionPreferences')>(), useMotionPreferences: () => ({ reduced: reduced.on, app: reduced.on, setReduced() {} }) }));

/** How long a line takes to be drawn is constellation-motion.test.tsx's: here every line is there at once, or when a test says so. */
const line = vi.hoisted(() => ({ ready: (_key: string): Promise<void> | null => null }));
vi.mock('../src/atelier/constellation/motion/useBoardMotion', () => ({ useBoardMotion: () => ({ ready: (key: string) => line.ready(key), under: { current: null }, over: { current: null } }) }));

const screenKeys: ScreenKeys = { current: null };
const actions = { request: vi.fn(), resume: vi.fn(), restore: vi.fn(), pending: null, confirm: vi.fn(), cancel: vi.fn(), allowed: () => true };
const menu = { menu: null, open: vi.fn(), rename: vi.fn(), terminal: vi.fn() };
const filing = { seated: null, carry: vi.fn(), canFile: vi.fn(() => true), file: vi.fn() };
const navOf = (paused: boolean) => initialNav({ helpers: false, paused } as Parameters<typeof initialNav>[0]);
const NAV = navOf(false), PAUSED = navOf(true);
const board = (sessions: readonly Session[], o: Partial<BoardProps> = {}) => (
  <ScreenKeysContext value={screenKeys}>
    <Board nav={NAV} dispatch={vi.fn()} sessions={sessions} projects={PROJECTS} order={mainOrder([...sessions], PROJECTS)} projectIdOf={projectIdOf}
      filing={filing as unknown as BoardProps['filing']} actions={actions} menu={menu as unknown as BoardProps['menu']} links={ALL} renderChat={() => null} renderPair={() => null} onOpenTab={() => {}} canShowScreen={() => true} machines={[{ id: 'local', ready: true }]} {...o} />
  </ScreenKeysContext>
);
const bubbles = () => [...document.querySelectorAll<HTMLElement>('.board-say')];
const flights = () => document.querySelectorAll('.board-fly');
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const agent = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const key = (k: string) => act(() => { screenKeys.current!({ key: k, target: document.body, repeat: false } as unknown as KeyboardEvent); });

beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks(); played = []; reduced.on = false; line.ready = () => null;
  Element.prototype.animate = function (this: Element, frames: Keyframe[], o: KeyframeAnimationOptions) {
    const one: Played = { el: this, frames, ms: Number(o.duration), cancelled: false, onfinish: null, cancel() { this.cancelled = true; } };
    played.push(one);
    return one as unknown as Animation;
  } as unknown as typeof Element.prototype.animate;
});
afterEach(() => { cleanup(); vi.useRealTimers(); setPack(null); delete (Element.prototype as { animate?: unknown }).animate; });

describe('a bubble', () => {
  it('says who writes to whom, and opens their exchange', () => {
    const before = team();
    const { rerender } = render(<LangProvider lang="fr">{board(before)}</LangProvider>);
    expect(bubbles()).toHaveLength(0);
    rerender(<LangProvider lang="fr">{board(wrote(before, 'cleo', 'ada'))}</LangProvider>);
    expect(bubbles()[0]!.querySelector('b')).toHaveTextContent('Cleo à Ada');
    expect(bubbles()[0]).toHaveTextContent('The list is ready');
    expect(bubbles()[0]!.closest('[aria-live=polite]')!.querySelector('.board-fly')).toBeNull();
    fireEvent.click(bubbles()[0]!);
    expect(screen.getByRole('button', { name: /entre Ada et Cleo$/ })).toHaveAttribute('aria-expanded', 'true');
    // Again: it stays open, a bubble only opens.
    fireEvent.click(bubbles()[0]!);
    expect(screen.getByRole('button', { name: /entre Ada et Cleo$/ })).toHaveAttribute('aria-expanded', 'true');
    // The same exchange as the line's own count, which closes it.
    fireEvent.click(screen.getByRole('button', { name: /entre Ada et Cleo$/ }));
    expect(screen.getByRole('button', { name: /entre Ada et Cleo$/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('three bubbles at most: the oldest leaves, its envelope goes on', async () => {
    let now = team();
    const { rerender } = render(board(now));
    for (const [from, to] of [['ada', 'ben'], ['ben', 'cleo'], ['cleo', 'dan'], ['dan', 'eli']] as const) { now = wrote(now, from, to, `from ${from}`, soon(-1000 + played.length)); rerender(board(now)); await settle(); }
    expect(bubbles().map(b => b.querySelector('span')!.textContent)).toEqual(['from ben', 'from cleo', 'from dan']);
    expect(flights()).toHaveLength(4);
  });

  it('leaves after 5 s', () => {
    vi.useFakeTimers();
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    act(() => { vi.advanceTimersByTime(4900); });
    expect(bubbles()).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(200); });
    expect(bubbles()).toHaveLength(0);
  });

  it('a task handed over is one too, on its own line; what Ledge itself gives has no circle to come from', async () => {
    const { rerender } = render(board(team()));
    const idOf = (n: string) => (n === 'ledge' ? n : `local:${n}`);
    const task = (giver: string, owner: string): Task => ({ id: `${giver}-${owner}`, title: 'Read the page', giver: idOf(giver), giverName: giver, owner: idOf(owner), ownerName: owner, state: 'open', at: soon(), updatedAt: soon(),
      log: [{ at: soon(), by: giver, what: 'give', op: 'give', from: idOf(giver), to: idOf(owner), fromName: giver, toName: owner }] });
    rerender(board(team(), { tasks: [task('ada', 'eli'), task('ledge', 'ben')], links: [] }));
    await settle();
    expect(bubbles()).toHaveLength(1);
    expect(bubbles()[0]).toHaveTextContent('Ada to Eli · taskRead the page');
    expect(letters()).toHaveLength(1);
    expect(flights()[0]).toHaveClass('task');
  });

  it('to someone the board does not show, it is alone and opens the speaker', async () => {
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'studio:Zed')));
    await settle();
    expect(bubbles()[0]).toHaveTextContent('Ada to studio:Zed');
    expect(flights()).toHaveLength(0);
    fireEvent.click(bubbles()[0]!);
    expect(agent('Ada')).toHaveAttribute('aria-expanded', 'true');
  });

  it('says nothing of a message already old when it comes, after a machine was out of reach', async () => {
    vi.useFakeTimers();
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(before.map(s => ({ ...s, offline: true }))));
    await act(async () => { vi.advanceTimersByTime(600_000); });
    const voice = document.querySelector('.board-says')!, spoken: string[] = [];
    const watch = new MutationObserver(all => { for (const m of all) for (const n of m.addedNodes) spoken.push(n.textContent ?? ''); });
    watch.observe(voice, { childList: true, subtree: true });
    rerender(board(wrote(before, 'ada', 'ben', 'Old news', soon(-300_000))));
    await settle();
    expect(bubbles()).toHaveLength(0);
    expect(spoken).toEqual([]);
    expect(played).toHaveLength(0);
    // One from a clock ahead of this one still counts from its arrival.
    rerender(board(wrote(before, 'ben', 'cleo', 'Ahead', soon(300_000))));
    await settle();
    expect(spoken).toHaveLength(1);
    expect(letters()).toHaveLength(1);
    watch.disconnect();
  });

  it.each([
    ['hovered', (el: Element) => fireEvent.pointerEnter(el, { pointerType: 'mouse' }), (el: Element) => fireEvent.pointerLeave(el)],
    ['focused', (el: Element) => act(() => (el as HTMLElement).focus()), (el: Element) => act(() => (el as HTMLElement).blur())]
  ])('stays while %s, and at least its 5 s', (_, hold, release) => {
    vi.useFakeTimers();
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    const el = bubbles()[0]!;
    hold(el); release(el);
    expect(bubbles()).toHaveLength(1);
    hold(el);
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(bubbles()).toEqual([el]);
    // Its speaker's next words wait for their turn.
    rerender(board(wrote(before, 'ada', 'cleo', 'And then')));
    expect(bubbles()).toEqual([el]);
    release(el);
    expect(bubbles().map(b => b.querySelector('span')!.textContent)).toEqual(['And then']);
    act(() => { vi.advanceTimersByTime(5100); });
    expect(bubbles()).toHaveLength(0);
  });

  it('held, counts among the three: the oldest one not held leaves', () => {
    let now = team();
    const { rerender } = render(board(now));
    const say = (from: string, to: string, ms: number) => { now = wrote(now, from, to, `from ${from}`, soon(ms)); rerender(board(now)); };
    say('ada', 'ben', -900); say('ben', 'cleo', -800);
    fireEvent.pointerEnter(bubbles()[0]!, { pointerType: 'mouse' });
    say('cleo', 'dan', -700); say('dan', 'eli', -600);
    expect(bubbles().map(b => b.querySelector('span')!.textContent)).toEqual(['from ada', 'from cleo', 'from dan']);
  });

  it('a held one goes with its speaker, and does not come back with it', () => {
    vi.useFakeTimers();
    const before = team(), after = wrote(before, 'ada', 'ben');
    const { rerender } = render(board(before));
    rerender(board(after));
    fireEvent.pointerEnter(bubbles()[0]!, { pointerType: 'mouse' });
    act(() => { vi.advanceTimersByTime(6000); });
    rerender(board(after.filter(s => s.id !== 'local:ada')));
    expect(bubbles()).toHaveLength(0);
    rerender(board(after));
    expect(bubbles()).toHaveLength(0);
  });

  it('that had the focus gives it back to the other agent when its speaker leaves, and the keys act on that one', () => {
    const before = team(), after = wrote(before, 'ada', 'ben');
    const { rerender } = render(board(before));
    for (let i = 0; i < 6 && document.activeElement !== agent('Cleo'); i++) key('j');
    expect(agent('Cleo')).toHaveFocus();
    rerender(board(after));
    act(() => bubbles()[0]!.focus());
    key('e'); expect(actions.request).not.toHaveBeenCalled();
    rerender(board(after.filter(s => s.id !== 'local:ada')));
    expect(agent('Ben')).toHaveFocus();
    key('e'); expect(actions.request).toHaveBeenLastCalledWith('archive', ['local:ben']);
  });
});

describe('an envelope', () => {
  it('travels from the sender, whichever end of the line it is, and rings the other', async () => {
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ben', 'ada')));
    await settle();
    expect(letters().map(p => [p.ms, p.frames.map(f => f.offsetDistance)])).toEqual([[1300, ['0%', '100%']]]);
    const line = document.querySelector('.board-lines path.lit')!.getAttribute('d')!;
    const [from, mid, to] = [...line.matchAll(/-?[\d.]+ -?[\d.]+/g)].map(m => m[0]);
    expect((flights()[0] as HTMLElement).style.offsetPath).toBe(`path('M${to}Q${mid} ${from}')`);
    act(() => letters()[0]!.onfinish!());
    expect(document.querySelector('.board-lines path.lit')).toBeNull();
    const ring = played.at(-1)!;
    expect(agent('Ada')).toContainElement(ring.el as HTMLElement);
    act(() => ring.onfinish!());
    expect(flights()).toHaveLength(0);
    expect(bubbles()).toHaveLength(1);
  });

  it('a message to two agents flies twice under one bubble', async () => {
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'Ben, Cleo')));
    await settle();
    expect(letters()).toHaveLength(2);
    expect(new Set([...flights()].map(f => (f as HTMLElement).style.offsetPath)).size).toBe(2);
    expect(bubbles()).toHaveLength(1);
    expect(bubbles()[0]).toHaveTextContent('Ada to Ben, Cleo');
  });

  it('waits for its line, and never leaves without one', async () => {
    vi.useFakeTimers();
    const before = team();
    const { rerender } = render(board(before, { links: [] }));
    const after = wrote(before, 'ada', 'Ben, Cleo');
    rerender(board(after, { links: [] }));
    await settle();
    expect(letters()).toHaveLength(0);
    rerender(board(after, { links: [link('ada', 'ben')] }));
    await settle();
    expect(letters()).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(5100); });
    rerender(board(after, { links: ALL }));
    await settle();
    expect(letters()).toHaveLength(1);
  });

  it('the envelope waits for ready', async () => {
    let open = () => {};
    const ready = line.ready = vi.fn(() => new Promise<void>(done => { open = done; }));
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ben', 'ada')));
    await settle();
    expect(ready).toHaveBeenCalledExactlyOnceWith('local:ada\nlocal:ben');
    expect(bubbles()).toHaveLength(1);
    expect(letters()).toHaveLength(0);
    open(); await settle();
    expect(letters()).toHaveLength(1);
  });

  it.each([['never settles', false], ['settles late', true]])('a ready that %s leaves nothing and flies nothing', async (_, late) => {
    vi.useFakeTimers();
    let open = () => {};
    line.ready = () => new Promise<void>(done => { open = done; });
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    await settle();
    expect(flights()).toHaveLength(1);
    // The line is being drawn all that time: it has twice as long.
    await act(async () => { vi.advanceTimersByTime(9900); });
    expect(flights()).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(200); });
    expect(flights()).toHaveLength(0);
    if (late) open();
    await settle();
    expect(played).toHaveLength(0);
    expect(document.querySelector('.board-lines path.lit')).toBeNull();
  });

  it('one whose line takes longer than 5 s to be drawn leaves once it is there', async () => {
    vi.useFakeTimers();
    let open = () => {};
    line.ready = () => new Promise<void>(done => { open = done; });
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    await settle();
    await act(async () => { vi.advanceTimersByTime(6500); });
    open(); await settle();
    expect(letters()).toHaveLength(1);
  });

  it('the time its lines were being drawn does not count, the time without a line does', async () => {
    vi.useFakeTimers();
    line.ready = () => new Promise<void>(() => {});
    const before = team();
    const { rerender } = render(board(before));
    const after = wrote(before, 'ada', 'Ben, Cleo');
    rerender(board(after));
    await settle();
    await act(async () => { vi.advanceTimersByTime(2000); });
    // They drop: only the daemon's links draw the lines of a message to several.
    rerender(board(after, { links: [] }));
    await settle();
    await act(async () => { vi.advanceTimersByTime(4900); });
    rerender(board(after, { links: ALL })); await settle();
    expect(flights()).toHaveLength(2);
    rerender(board(after, { links: [] })); await settle();
    await act(async () => { vi.advanceTimersByTime(200); });
    rerender(board(after, { links: ALL })); await settle();
    expect(flights()).toHaveLength(0);
  });

  it('one whose line starts being drawn just before the 5 s wakes nobody until the drawing ends', async () => {
    vi.useFakeTimers();
    let open = () => {};
    line.ready = () => new Promise<void>(done => { open = done; });
    const before = team(), after = wrote(before, 'ada', 'Ben, Cleo');
    const { rerender } = render(board(before));
    rerender(board(after, { links: [] })); await settle();
    await act(async () => { vi.advanceTimersByTime(4995); });
    rerender(board(after, { links: ALL })); await settle();
    const armed = vi.spyOn(globalThis, 'setTimeout');
    await act(async () => { vi.advanceTimersByTime(3000); });
    // One for each of the two envelopes, when their 5 s end.
    expect(armed.mock.calls.length).toBeLessThan(5);
    expect(flights()).toHaveLength(2);
    armed.mockRestore();
    // The drawing stops for want of a line: what it lasted is given back, no more.
    rerender(board(after, { links: [] })); await settle();
    await act(async () => { vi.advanceTimersByTime(20); });
    expect(flights()).toHaveLength(0);
    open();
  });

  it('one that left in time ends its way after the 5 s', async () => {
    vi.useFakeTimers();
    let open = () => {};
    line.ready = () => new Promise<void>(done => { open = done; });
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    await settle();
    await act(async () => { vi.advanceTimersByTime(4500); });
    open(); await settle();
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(letters()[0]!.cancelled).toBe(false);
    expect(flights()).toHaveLength(1);
  });

  it.each([['paused', { nav: PAUSED }, false], ['motion reduced', {}, true]])('no envelope while still, the bubble stays: %s', async (_, o, less) => {
    reduced.on = less;
    const before = team();
    const { rerender } = render(board(before, o));
    rerender(board(wrote(before, 'ada', 'ben'), o));
    await settle();
    expect(bubbles()).toHaveLength(1);
    expect(flights()).toHaveLength(0);
    // Nor once it moves again: it was said meanwhile.
    reduced.on = false;
    rerender(board(wrote(before, 'ada', 'ben')));
    await settle();
    expect(played).toHaveLength(0);
  });

  it('without Element.animate, the bubble alone', async () => {
    delete (Element.prototype as { animate?: unknown }).animate;
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    await settle();
    expect(bubbles()).toHaveLength(1);
    expect(flights()).toHaveLength(0);
  });

  it('what was said before the opening, or comes with the first sessions, does not fly', async () => {
    const said = wrote(team(), 'ada', 'ben');
    const { unmount } = render(board(said));
    await settle();
    expect(bubbles()).toHaveLength(1);
    expect(played).toHaveLength(0);
    unmount();
    const { rerender } = render(board([]));
    rerender(board(said));
    await settle();
    expect(played).toHaveLength(0);
  });

  it('leaves nothing behind when paused, when its agent or its line goes, or with the board', async () => {
    const before = team(), after = wrote(before, 'ada', 'ben');
    const ends: [string, (show: (n: React.ReactNode) => void, close: () => void) => void][] = [
      ['paused', show => show(board(after, { nav: PAUSED }))], ['the agent', show => show(board(after.filter(s => s.id !== 'local:ben')))],
      ['the line', show => show(board(after.map(s => ({ ...s, lastMessage: undefined })), { links: [] }))], ['the board', (_, close) => close()]
    ];
    for (const [what, end] of ends) {
      played = [];
      const { rerender, unmount } = render(board(before));
      rerender(board(after));
      await settle();
      expect(letters(), what).toHaveLength(1);
      end(rerender, unmount);
      await settle();
      expect(letters()[0]!.cancelled, what).toBe(true);
      expect(flights(), what).toHaveLength(0);
      expect(document.querySelector('.board-lines path.lit'), what).toBeNull();
      cleanup();
    }
  });

  it('cut short, does not start again when the board goes on or the line comes back', async () => {
    const before = team(), after = wrote(before, 'ada', 'ben');
    const quiet = after.map(s => ({ ...s, lastMessage: undefined }));
    for (const cut of [board(after, { nav: PAUSED }), board(quiet, { links: [] })]) {
      played = [];
      const { rerender } = render(board(before));
      rerender(board(after)); await settle();
      rerender(cut); await settle();
      rerender(board(after.map(s => ({ ...s, lastMessage: undefined })))); await settle();
      expect(letters()).toHaveLength(1);
      expect(flights()).toHaveLength(0);
      cleanup();
    }
  });

  it("wears the pack's image", async () => {
    setPack({ id: 'p', name: 'P', palette: { dark: { base: '#112233', coral: '#445566' } }, atelier: { message: 'blob:http://x/1' } } as unknown as Parameters<typeof setPack>[0]);
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    await settle();
    expect(flights()[0]).toHaveClass('pack');
    expect(flights()[0]!.querySelector('img')).toHaveAttribute('src', 'blob:http://x/1');
  });
});

describe('where a bubble stands', () => {
  const stage = { w: 800, h: 600 }, size = { w: 200, h: 60 };
  const rect = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });
  /** A circle of 40 and its label under it. */
  const at = (x: number, y: number, o: Partial<Standing> = {}): Standing => ({ x, y, taken: [{ x, y, r: 40 }, rect(x - 50, y + 45, x + 50, y + 80)], badge: null, waits: false, ...o });
  const meet = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const partsOf = (a: Standing): Rect[] => a.taken.map(t => ('r' in t ? rect(t.x - t.r, t.y - t.r, t.x + t.r, t.y + t.r) : t));
  type Bubble = { from: string; w: number; h: number; side?: Side | null };
  const place = (bubbles: readonly Bubble[], agents: Record<string, Standing>, o: { camera?: { x: number; y: number; s: number }; stage?: { w: number; h: number }; fixed?: Rect[] } = {}) =>
    placeBubbles({ bubbles: bubbles.map(b => ({ side: null, ...b })), agents: new Map(Object.entries(agents)), camera: { x: 0, y: 0, s: 1 }, stage, fixed: [], ...o })
      .map((p, i) => p && { side: p.side, box: rect(p.at.x, p.at.y, p.at.x + bubbles[i]!.w, p.at.y + bubbles[i]!.h) });
  const one = (agents: Record<string, Standing>, o: Parameters<typeof place>[2] & { side?: Side } = {}) => place([{ from: 'me', ...size, side: o.side ?? null }], agents, o)[0]!;

  it('over its agent, in the middle', () => { expect(one({ me: at(400, 300) })).toEqual({ side: 'over', box: rect(300, 192, 500, 252) }); });

  it('shifted, it keeps the edge of its agent’s circle; beside, its height', () => {
    // The agents in the way, one after the other.
    const busy: Record<string, Standing> = { me: at(400, 300) };
    const next = (name: string, x: number, y: number) => { busy[name] = at(x, y); return one(busy); };
    expect(next('a', 300, 160)).toEqual({ side: 'over-right', box: rect(360, 192, 560, 252) });
    expect(next('b', 540, 150)).toMatchObject({ side: 'right', box: { x0: 448, y1: 330 } });
    expect(next('c', 600, 300)).toMatchObject({ side: 'left', box: { x1: 352, y1: 330 } });
    expect(next('d', 200, 300)).toMatchObject({ side: 'under', box: { x0: 300, y0: 388 } });
  });

  it('covers a label rather than a circle or a badge, and any of them rather than an agent waiting for the user', () => {
    // Everywhere but over it and at its right, two circles.
    const walls = { up: at(300, 200), left: at(250, 300), down: at(400, 460), up2: at(520, 200) };
    const label = at(560, 230), badge = at(560, 230, { badge: rect(510, 285, 610, 310) });
    expect(one({ me: at(400, 300), ...walls, it: label }).side).toBe('right');
    expect(one({ me: at(400, 300), ...walls, it: badge }).side).not.toBe('right');
    expect(one({ me: at(400, 300), up: at(400, 210, { waits: true }), left: at(250, 300), right: at(560, 300), down: at(400, 460) }).side).not.toMatch(/^over/);
  });

  it('a tag wider than its label counts too', () => {
    // Over « me », only the tag's end: neither the circle nor the label.
    const wide = { ...at(560, 170), taken: [{ x: 560, y: 170, r: 20 }, rect(550, 195, 570, 210)], badge: rect(480, 212, 640, 232) };
    expect(one({ me: at(400, 300), it: wide }).side).not.toBe('over');
  });

  // « Jardin partagé » and « Atelier vélo » of the main board, as drawn in a window of 1184 by 884.
  const drawn = (ring: Rect, label: Rect, o: Partial<Standing> = {}): Standing => {
    const x = (ring.x0 + ring.x1) / 2, y = (ring.y0 + ring.y1) / 2;
    return { x, y, taken: [{ x, y, r: (ring.x1 - ring.x0) / 2 }, label], badge: null, waits: false, ...o };
  };
  const THREE: Record<string, Standing> = {
    iris: drawn(rect(274, 306, 337, 370), rect(232, 374, 378, 440)),
    milo: drawn(rect(400, 199, 463, 262), rect(373, 267, 489, 322), { badge: rect(391, 303, 471, 320), waits: true }),
    zoe: drawn(rect(400, 413, 463, 477), rect(358, 481, 504, 567), { badge: rect(391, 548, 471, 566), waits: true }),
    noe: drawn(rect(156, 421, 203, 469), rect(117, 473, 242, 523)),
    lea: drawn(rect(156, 207, 203, 254), rect(116, 259, 243, 309)),
    basile: drawn(rect(702, 171, 765, 234), rect(661, 239, 807, 304)),
    capucine: drawn(rect(854, 171, 917, 234), rect(812, 239, 958, 310), { badge: rect(845, 291, 925, 308), waits: true })
  };

  it('on the board of three talks, none stands over an agent waiting for the user, nor over a circle', () => {
    const said: Bubble[] = [{ from: 'iris', w: 250, h: 70 }, { from: 'basile', w: 250, h: 88 }, { from: 'milo', w: 85, h: 52 }];
    const placed = place(said, THREE, { stage: { w: 1184, h: 884 } });
    expect(placed.map(p => p!.side)).toEqual(['left', 'over', 'over']);
    placed.forEach((p, i) => {
      for (const [name, a] of Object.entries(THREE)) {
        const [ring, label] = partsOf(a);
        expect(meet(p!.box, ring!), `${said[i]!.from} ${name}`).toBe(false);
        if (a.waits || name === said[i]!.from) expect(meet(p!.box, label!), `${said[i]!.from} ${name}`).toBe(false);
      }
    });
  });

  it('keeps its side while the camera moves, whatever comes under it, until it would leave the stage', () => {
    const agents = { me: at(400, 300), other: at(400, 210) };
    expect(one(agents, { side: 'over' })).toMatchObject({ side: 'over', box: { y0: 192 } });
    expect(one(agents, { side: 'over', camera: { x: 30, y: -100, s: 1 } }).side).toBe('over');
    // Along the top, there is no more room over it.
    expect(one(agents, { side: 'over', camera: { x: 0, y: -240, s: 1 } }).side).not.toMatch(/^over/);
  });

  it('whole in the stage and never on its agent, wherever that one is, out of sight too', () => {
    for (let x = -300; x <= 1100; x += 50) for (let y = -300; y <= 900; y += 50) {
      const me = at(x, y), { box } = one({ me });
      expect(partsOf(me).some(p => meet(box, p)), `${x} ${y}`).toBe(false);
      expect(box.x0 >= 0 && box.y0 >= 0 && box.x1 <= 800 && box.y1 <= 600, `${x} ${y}`).toBe(true);
    }
  });

  it('an agent larger than its small window leaves it a corner, or it is not shown at all', () => {
    const me = at(0, 0), small = { w: 420, h: 300 };
    let hidden = 0;
    for (let x = 0; x <= 420; x += 20) for (let y = 0; y <= 300; y += 20) {
      const camera = { x, y, s: 3 }, placed = one({ me }, { camera, stage: small });
      if (!placed) { hidden++; continue; }
      expect(partsOf(me).some(p => meet(placed.box, rect(p.x0 * 3 + x, p.y0 * 3 + y, p.x1 * 3 + x, p.y1 * 3 + y))), `${x} ${y}`).toBe(false);
    }
    expect(hidden).toBeGreaterThan(0);
  });

  it('three close ones do not cover one another, and a new one moves none', () => {
    const agents = { a: at(300, 300), b: at(400, 300), c: at(500, 300) };
    const three = ['a', 'b', 'c'].map((from): Bubble => ({ from, ...size }));
    const placed = place(three, agents).map(p => p!);
    const [x, y, z] = placed.map(p => p.box) as [Rect, Rect, Rect];
    expect([meet(x, y), meet(x, z), meet(y, z)]).toEqual([false, false, false]);
    const two = place(three.slice(0, 2), agents).map(p => p!);
    expect(two).toEqual(placed.slice(0, 2));
    expect(place(three.map((b, i) => ({ ...b, side: two[i]?.side ?? null })), agents)).toEqual(placed);
  });

  it('off what stands still over the board, its agent in sight or not', () => {
    const corner = rect(0, 0, 240, 100), bar = rect(560, 540, 800, 600);
    for (const [x, y] of [[100, 120], [-200, -200], [100, -300], [780, 700], [700, 560]] as const) {
      const me = at(x, y), { box } = one({ me }, { fixed: [corner, bar] });
      expect([meet(box, corner), meet(box, bar), ...partsOf(me).map(p => meet(box, p))], `${x} ${y}`).toEqual([false, false, false, false]);
    }
  });

  it('never on its agent, even with no free place left', () => {
    for (let x = 0; x <= 800; x += 50) for (let y = 0; y <= 600; y += 50) {
      const me = at(x, y);
      expect(partsOf(me).some(p => meet(one({ me }, { fixed: [rect(0, 0, 800, 600)] }).box, p)), `${x} ${y}`).toBe(false);
    }
  });

  it('points at its agent from the side it is on', () => {
    const sizes = (['clientWidth', 'clientHeight'] as const).map(k => vi.spyOn(HTMLElement.prototype, k, 'get').mockReturnValue(1000));
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.board-say') ? 200 : 0; });
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    for (const spy of [...sizes, width]) spy.mockRestore();
    const el = bubbles()[0]!, [x] = /-?\d+/.exec(el.style.transform)!, world = /translate\((-?[\d.]+)px, .*scale\(([\d.]+)\)/.exec(document.querySelector<HTMLElement>('.board-world')!.style.transform)!;
    const node = agent('Ada').parentElement!, zone = node.parentElement!;
    expect(el.dataset.side).toMatch(/^(over|under)/);
    const middle = (parseFloat(zone.style.left) + parseFloat(node.style.left)) * Number(world[2]) + Number(world[1]);
    expect(Math.abs(Number(x) + parseFloat(el.style.getPropertyValue('--tip')) - middle)).toBeLessThanOrEqual(1);
  });

  it('out of sight while its agent is carried, or a zone’s menu is open', () => {
    const sizes = (['clientWidth', 'clientHeight'] as const).map(k => vi.spyOn(HTMLElement.prototype, k, 'get').mockReturnValue(1000));
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    const seen = () => bubbles()[0]!.style.opacity !== '0';
    expect(seen()).toBe(true);
    fireEvent.pointerDown(agent('Ada'), { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: 60, clientY: 60 });
    expect(seen()).toBe(false);
    expect(bubbles()[0]).toHaveAttribute('tabindex', '-1');
    expect(bubbles()).toHaveLength(1);
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 60, clientY: 60 });
    expect(seen()).toBe(true);
    expect(bubbles()[0]).toHaveAttribute('tabindex', '0');
    for (const spy of sizes) spy.mockRestore();
    expect(declarations('constellation.css', '.board-world:has(.room-menu) ~ .board-says')).toContain('opacity:0');
  });

  it("measures Ledge's corner and the zoom bar, and stays off them", () => {
    // The corner takes the whole top: the bubble cannot be over its agent.
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.ledge-corner') ? 400 : this.matches('.board-say') ? 60 : 0; });
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.ledge-corner') ? 5000 : this.matches('.board-say') ? 200 : 0; });
    const sizes = (['clientWidth', 'clientHeight'] as const).map(k => vi.spyOn(HTMLElement.prototype, k, 'get').mockReturnValue(1000));
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    const y = Number(/, (-?\d+)px\)$/.exec(bubbles()[0]!.style.transform)![1]);
    for (const spy of [height, width, ...sizes]) spy.mockRestore();
    expect(y).toBeGreaterThanOrEqual(400);
  });

  it('keeps off the open popup, wherever the camera takes it', async () => {
    // The drag of the test before swallows the clicks until the next task.
    await new Promise(done => setTimeout(done, 0));
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.board-say') ? 60 : 0; });
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.board-say') ? 200 : 0; });
    const sizes = (['clientWidth', 'clientHeight'] as const).map(k => vi.spyOn(HTMLElement.prototype, k, 'get').mockReturnValue(1000));
    const before = team();
    const { rerender } = render(board(before));
    fireEvent.click(agent('Ada'));
    rerender(board(wrote(before, 'ben', 'cleo')));
    const pair = (el: HTMLElement, at: string) => /(-?\d+)px,? (-?\d+)px/.exec(at)!.slice(1).map(Number).concat(parseFloat(el.style.width) || 200, parseFloat(el.style.height) || 60) as [number, number, number, number];
    const apart = () => {
      const popup = document.querySelector<HTMLElement>('.board-popup')!, say = bubbles()[0]!;
      const [x, y, w, h] = pair(popup, popup.style.translate), [a, b, c, d] = pair(say, say.style.transform);
      return a >= x + w || a + c <= x || b >= y + h || b + d <= y;
    };
    expect(apart()).toBe(true);
    for (const by of [120, -300, 90]) {
      act(() => { document.querySelector('.board-stage')!.dispatchEvent(new WheelEvent('wheel', { deltaX: by, bubbles: true, cancelable: true })); });
      expect(apart()).toBe(true);
    }
    for (const spy of [height, width, ...sizes]) spy.mockRestore();
  });

  it('keeps off the popup turned to its wider view', async () => {
    await new Promise(done => setTimeout(done, 0));
    const spies = [['offsetHeight', 60], ['offsetWidth', 200]].map(([k, v]) => vi.spyOn(HTMLElement.prototype, k as 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.board-say') ? v as number : 0; }));
    const sizes = (['clientWidth', 'clientHeight'] as const).map(k => vi.spyOn(HTMLElement.prototype, k, 'get').mockReturnValue(1400));
    const before = team();
    const { rerender } = render(board(before));
    fireEvent.click(agent('Ben'));
    rerender(board(wrote(before, 'cleo', 'ada')));
    const popup = document.querySelector<HTMLElement>('.board-popup')!;
    const covered = () => {
      const [x, y] = /(-?\d+)px,? (-?\d+)px/.exec(popup.style.translate)!.slice(1).map(Number) as [number, number], [a, b] = /(-?\d+)px, (-?\d+)px/.exec(bubbles()[0]!.style.transform)!.slice(1).map(Number) as [number, number];
      return a < x + parseFloat(popup.style.width) && a + 200 > x && b < y + parseFloat(popup.style.height) && b + 60 > y;
    };
    expect(covered()).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    expect(popup.style.width).toBe('760px');
    expect(covered()).toBe(false);
    for (const spy of [...spies, ...sizes]) spy.mockRestore();
  });

  describe('and an agent’s circle', () => {
    /** Bubbles of 200 × 60 on a stage of 1000 × 1000 whose edge is at 0, 0. */
    let spies: { mockRestore(): void }[] = [];
    beforeEach(async () => {
      await new Promise(done => setTimeout(done, 0));
      spies = [...[['offsetHeight', 60], ['offsetWidth', 200]].map(([k, v]) => vi.spyOn(HTMLElement.prototype, k as 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.matches('.board-say') ? v as number : 0; })),
        ...(['clientWidth', 'clientHeight'] as const).map(k => vi.spyOn(HTMLElement.prototype, k, 'get').mockReturnValue(1000))];
    });
    afterEach(() => { for (const spy of spies) spy.mockRestore(); });
    const stage = () => document.querySelector<HTMLElement>('.board-stage')!;
    /** The centre of an agent's circle, in the window. */
    const centre = (name: string) => {
      const el = agent(name).parentElement!, z = el.closest<HTMLElement>('.board-zone')!, r = parseFloat(el.querySelector<HTMLElement>('.board-ring')!.style.width) / 2;
      const [, x, y, s] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\((.+)\)/.exec(document.querySelector<HTMLElement>('.board-world')!.style.transform)!.map(Number) as [number, number, number, number];
      return { clientX: (parseFloat(z.style.left) + parseFloat(el.style.left)) * s + x, clientY: (parseFloat(z.style.top) + parseFloat(el.style.top) + r) * s + y };
    };

    it('a bubble lets the pointer through to any agent, and takes it elsewhere', () => {
      const before = team();
      const { rerender } = render(board(before));
      rerender(board(wrote(before, 'ada', 'ben')));
      const say = bubbles()[0]!, at = centre('Ben');
      expect(say.style.pointerEvents).toBe('');
      fireEvent.pointerMove(stage(), at);
      expect(say.style.pointerEvents).toBe('none');
      // Drawn again, or the board moved a little under the pointer: still through.
      rerender(board(wrote(before, 'ada', 'ben')));
      expect(say.style.pointerEvents).toBe('none');
      fireEvent.pointerMove(stage(), { clientX: at.clientX, clientY: at.clientY + 400 });
      expect(say.style.pointerEvents).toBe('');
    });

    it('a finger, which nothing announces, opens the agent it lands on', () => {
      const before = team();
      const { rerender } = render(board(before));
      rerender(board(wrote(before, 'ada', 'ben')));
      fireEvent.click(bubbles()[0]!, { ...centre('Cleo'), detail: 1 });
      expect(document.querySelector('.board-popup')).toHaveAttribute('data-popup', 'local:cleo');
    });

    it('chooses its side again once the popup it kept off is closed', () => {
      const before = team();
      const { rerender } = render(board(before));
      fireEvent.click(agent('Ada'));
      rerender(board(wrote(before, 'dan', 'ben')));
      expect(bubbles()[0]!.dataset.side, 'the chat is over Dan').toBe('right');
      fireEvent.click(agent('Ada'));
      expect(document.querySelector('.board-popup')).toBeNull();
      expect(bubbles()[0]!.dataset.side).toBe('over');
    });

    it('but stays under the pointer that reads it', () => {
      const before = team();
      const { rerender } = render(board(before));
      fireEvent.click(agent('Ada'));
      rerender(board(wrote(before, 'dan', 'ben')));
      fireEvent.pointerEnter(bubbles()[0]!);
      fireEvent.click(agent('Ada'));
      expect(bubbles()[0]!.dataset.side).toBe('right');
    });
  });

  it('follows the camera without a draw', () => {
    const before = team();
    const { rerender } = render(board(before));
    rerender(board(wrote(before, 'ada', 'ben')));
    const place = () => document.querySelector<HTMLElement>('.board-flights')!.style.transform;
    const was = place();
    // Not through `act`: React has drawn nothing yet when the place is read.
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    env.IS_REACT_ACT_ENVIRONMENT = false;
    document.querySelector('.board-stage')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    const now = place();
    env.IS_REACT_ACT_ENVIRONMENT = true;
    expect(now).not.toBe(was);
    expect(now).toBe(document.querySelector<HTMLElement>('.board-world')!.style.transform);
  });

  it('lets the pointer through around it', () => {
    expect(declarations('constellation.css', '.board-says')).toContain('pointer-events:none');
    expect(declarations('constellation.css', '.board-says > .board-say')).toContain('pointer-events:auto');
  });
});

describe('who a message reaches', () => {
  const say = (to: string, extra: Partial<Session> = {}) => session('Ada', { id: 'studio:ada', lastMessage: { id: 'm', to, summary: 's', at: soon(), ...extra.lastMessage } });
  const others = [session('Ben', { id: 'studio:ben' }), session('Ben', { id: 'local:ben' }), session('Cleo', { id: 'studio:cleo', cwd: '/w/docs' }), session('Old', { id: 'studio:old', state: 'exited' }), session('Dan', { id: 'studio:dan', source: 'hook_only' })];
  const reach = (s: Session) => recipientsOf(s, { sessions: [s, ...others], projects: PROJECTS, projectIdOf });

  it('a list or a project, on the sender’s machine, among those that can be written to', () => {
    expect(reach(say('ben, Cleo, Old, Dan'))).toEqual(['studio:ben', 'studio:cleo']);
    expect(reach(say('@projet:shop'))).toEqual(['studio:ben']);
    expect(reach(say('@projet:Docs'))).toEqual(['studio:cleo']);
    expect(reach(say('Ben'))).toEqual([]);
  });
});
