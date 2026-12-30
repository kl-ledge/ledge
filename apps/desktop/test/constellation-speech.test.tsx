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
import { placeBubbles, type Rect } from '../src/atelier/constellation/speech';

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

const screenKeys: ScreenKeys = { current: null };
const actions = { request: vi.fn(), resume: vi.fn(), restore: vi.fn(), pending: null, confirm: vi.fn(), cancel: vi.fn(), allowed: () => true };
const menu = { menu: null, open: vi.fn(), rename: vi.fn(), terminal: vi.fn() };
const filing = { seated: null, canFile: vi.fn(() => true), file: vi.fn() };
const navOf = (paused: boolean) => initialNav({ helpers: false, paused } as Parameters<typeof initialNav>[0]);
const NAV = navOf(false), PAUSED = navOf(true);
const board = (sessions: readonly Session[], o: Partial<BoardProps> = {}) => (
  <ScreenKeysContext value={screenKeys}>
    <Board nav={NAV} dispatch={vi.fn()} sessions={sessions} projects={PROJECTS} order={mainOrder([...sessions], PROJECTS)} projectIdOf={projectIdOf}
      filing={filing as unknown as BoardProps['filing']} actions={actions} menu={menu as unknown as BoardProps['menu']} links={ALL} renderChat={() => null} {...o} />
  </ScreenKeysContext>
);
const bubbles = () => [...document.querySelectorAll<HTMLElement>('.board-say')];
const flights = () => document.querySelectorAll('.board-fly');
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const agent = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const key = (k: string) => act(() => { screenKeys.current!({ key: k, target: document.body, repeat: false } as unknown as KeyboardEvent); });

beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks(); played = []; reduced.on = false;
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
    expect(screen.getByRole('button', { name: /^Ada et Cleo/ })).toHaveAttribute('aria-expanded', 'true');
    // Again: it stays open, a bubble only opens.
    fireEvent.click(bubbles()[0]!);
    expect(screen.getByRole('button', { name: /^Ada et Cleo/ })).toHaveAttribute('aria-expanded', 'true');
    // The same exchange as the line's own count, which closes it.
    fireEvent.click(screen.getByRole('button', { name: /^Ada et Cleo/ }));
    expect(screen.getByRole('button', { name: /^Ada et Cleo/ })).toHaveAttribute('aria-expanded', 'false');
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

  it('that had the focus gives it back to its speaker, whom the keys then act on', () => {
    vi.useFakeTimers();
    const before = team();
    const { rerender } = render(board(before));
    for (let i = 0; i < 6 && document.activeElement !== agent('Cleo'); i++) key('j');
    expect(agent('Cleo')).toHaveFocus();
    rerender(board(wrote(before, 'ada', 'ben')));
    act(() => bubbles()[0]!.focus());
    key('e'); expect(actions.request).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(5100); });
    expect(agent('Ada')).toHaveFocus();
    key('e'); expect(actions.request).toHaveBeenLastCalledWith('archive', ['local:ada']);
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
    const ready = vi.fn(() => new Promise<void>(done => { open = done; }));
    const before = team();
    const { rerender } = render(board(before, { ready }));
    rerender(board(wrote(before, 'ben', 'ada'), { ready }));
    await settle();
    expect(ready).toHaveBeenCalledExactlyOnceWith('local:ada\nlocal:ben');
    expect(bubbles()).toHaveLength(1);
    expect(letters()).toHaveLength(0);
    open(); await settle();
    expect(letters()).toHaveLength(1);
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
  const at = (x: number, y: number) => ({ agent: { x0: x - 40, y0: y - 40, x1: x + 40, y1: y + 80 }, x, ...size });
  const boxOf = (p: { x: number; y: number }): Rect => ({ x0: p.x, y0: p.y, x1: p.x + size.w, y1: p.y + size.h });
  const meet = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

  it('over its agent', () => { expect(placeBubbles([at(400, 300)], stage)).toEqual([{ x: 300, y: 192 }]); });

  it('whole in the stage and never over its agent, wherever the agent is, out of sight too', () => {
    for (let x = -300; x <= 1100; x += 50) for (let y = -300; y <= 900; y += 50) {
      const one = at(x, y), box = boxOf(placeBubbles([one], stage)[0]!);
      expect(meet(box, one.agent), `${x} ${y}`).toBe(false);
      expect(box.x0 >= 0 && box.y0 >= 0 && box.x1 <= 800 && box.y1 <= 600, `${x} ${y}`).toBe(true);
    }
  });

  it('three close ones do not cover one another, and a new one moves none', () => {
    const three = [at(300, 300), at(400, 300), at(500, 300)];
    const boxes = placeBubbles(three, stage).map(boxOf);
    expect([meet(boxes[0]!, boxes[1]!), meet(boxes[0]!, boxes[2]!), meet(boxes[1]!, boxes[2]!)]).toEqual([false, false, false]);
    expect(placeBubbles(three.slice(0, 2), stage).map(boxOf)).toEqual(boxes.slice(0, 2));
  });

  it('off what stands still over the board, its agent in sight or not', () => {
    const corner: Rect = { x0: 0, y0: 0, x1: 240, y1: 100 }, bar: Rect = { x0: 560, y0: 540, x1: 800, y1: 600 };
    for (const [x, y] of [[100, 120], [-200, -200], [100, -300], [780, 700], [700, 560]] as const) {
      const one = at(x, y), box = boxOf(placeBubbles([one], stage, [corner, bar])[0]!);
      expect([meet(box, corner), meet(box, bar), meet(box, one.agent)], `${x} ${y}`).toEqual([false, false, false]);
    }
  });

  it('beside its agent rather than far over it', () => {
    const wall: Rect = { x0: 200, y0: 100, x1: 600, y1: 250 };
    expect(placeBubbles([at(400, 300)], stage, [wall])[0]).toEqual({ x: 448, y: 290 });
  });

  it('never on its agent, even with no free place left', () => {
    const everywhere: Rect = { x0: 0, y0: 0, x1: 800, y1: 600 };
    for (let x = 0; x <= 800; x += 50) for (let y = 0; y <= 600; y += 50) {
      const one = at(x, y);
      expect(meet(boxOf(placeBubbles([one], stage, [everywhere])[0]!), one.agent), `${x} ${y}`).toBe(false);
    }
  });

  it('rather over something else than on its agent', () => {
    // At the top edge, with every side but its own place taken.
    const one = at(400, 30), sides: Rect[] = [{ x0: 0, y0: 0, x1: 355, y1: 600 }, { x0: 445, y0: 0, x1: 800, y1: 600 }, { x0: 0, y0: 112, x1: 800, y1: 600 }];
    expect(meet(boxOf(placeBubbles([{ ...one, w: 80 }], stage, sides)[0]!), one.agent)).toBe(false);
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
