import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { useState, type ReactNode } from 'react';
import type { DaemonClient } from '@ledge/fleet';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Projects, Session } from '@ledge/protocol';
import { givePointer } from './pointer';
import { mainOrder } from '../src/nav/agents';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import { initialNav } from '../src/nav/state';
import { useKeys } from '../src/nav/useKeys';
import { ConfirmDialog } from '../src/manage/ConfirmDialog';
import { SessionMenuHost } from '../src/manage/SessionMenu';
import { useContextMenu } from '../src/manage/useContextMenu';
import { useSessionActions } from '../src/manage/useSessionActions';
import { useMessageClock } from '../src/atelier/MessageLayer';
import { askedFrom, windowGone } from '../src/shell/askedFrom';
import { Board, type BoardProps } from '../src/atelier/constellation/Board';
import { useCamera, type CameraApi } from '../src/atelier/constellation/useCamera';

// A tab that is detached keeps its elements: the dock moves them, mounted, into the page of another window, and back.
const reduced = vi.hoisted(() => ({ on: true }));
vi.mock('../src/motionPreferences', async original => ({ ...await original<typeof import('../src/motionPreferences')>(), useMotionPreferences: () => ({ reduced: reduced.on, app: reduced.on, setReduced() {} }) }));

let frame: HTMLIFrameElement, other: Window & typeof globalThis, tab: HTMLElement;
const move = (to: Document) => act(async () => { to.body.append(tab); await Promise.resolve(); });
const size = (proto: HTMLElement) => {
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => 1000 });
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get: () => 700 });
};
beforeEach(() => {
  reduced.on = true;
  frame = document.body.appendChild(document.createElement('iframe'));
  other = frame.contentWindow as typeof other;
  givePointer(other);
  tab = document.body.appendChild(document.createElement('div'));
  tab.className = 'ide-atelier';
  size(HTMLElement.prototype); size(other.HTMLElement.prototype);
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); tab.remove(); frame.remove();
  for (const side of ['clientWidth', 'clientHeight']) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[side];
});

/** Detached, then back in its tab. */
const PLACES = [['in a detached window', async () => { await move(other.document); return other; }], ['back in its tab', async () => { await move(other.document); await move(document); return window; }]] as const;

describe.each(PLACES)("the camera's listeners, %s", (_, place) => {
  let cam: CameraApi;
  function Stage() {
    cam = useCamera({ w: 2000, h: 1200 });
    return <div ref={cam.stageRef} data-stage=""><div ref={cam.worldRef}><b /></div></div>;
  }
  const stage = () => tab.querySelector<HTMLElement>('[data-stage]')!;
  const mount = async () => { render(createPortal(<Stage />, tab)); return place(); };

  it('the floor pans, and is let go', async () => {
    const view = await mount(), from = cam.live();
    fireEvent.pointerDown(stage(), { pointerId: 1, button: 0, clientX: 300, clientY: 300 });
    fireEvent.pointerMove(view, { pointerId: 1, clientX: 340, clientY: 320, buttons: 1 });
    expect(cam.live()).toEqual({ s: from.s, x: from.x + 40, y: from.y + 20 });
    expect(stage().classList).toContain('panning');
    fireEvent.pointerUp(view, { pointerId: 1 });
    expect(stage().classList).not.toContain('panning');
    expect(cam.camera).toEqual(cam.live());
    fireEvent.pointerMove(view, { pointerId: 1, clientX: 400, clientY: 400, buttons: 1 });
    expect(cam.live().x).toBe(from.x + 40);
  });

  it('two fingers pinch, and a cancelled one lets go', async () => {
    const view = await mount(), { s } = cam.live(), finger = { pointerType: 'touch', button: 0 };
    fireEvent.pointerDown(stage(), { ...finger, pointerId: 1, clientX: 400, clientY: 300 });
    fireEvent.pointerDown(stage(), { ...finger, pointerId: 2, clientX: 500, clientY: 300 });
    fireEvent.pointerMove(view, { ...finger, pointerId: 2, clientX: 550, clientY: 300 });
    expect(cam.live().s).toBeCloseTo(s * 1.5);
    fireEvent.pointerCancel(view, { ...finger, pointerId: 2 });
    fireEvent.pointerUp(view, { ...finger, pointerId: 1 });
    expect(cam.camera).toEqual(cam.live());
  });

  it('Space is let go with its key, and with the window', async () => {
    const view = await mount();
    const hold = () => { act(() => { cam.keys({ key: ' ', target: stage(), repeat: false } as unknown as KeyboardEvent); }); expect(stage().classList).toContain('can-pan'); };
    hold(); fireEvent.keyUp(view, { key: ' ' }); expect(stage().classList).not.toContain('can-pan');
    hold(); fireEvent.blur(view); expect(stage().classList).not.toContain('can-pan');
  });

  it('the wheel rests by its own window, and Ctrl turns zoom', async () => {
    await mount();
    const { s } = cam.live();
    fireEvent.wheel(stage(), { ctrlKey: true, deltaY: -100, clientX: 500, clientY: 350 });
    expect(cam.live().s).toBeGreaterThan(s);
    await act(() => new Promise(done => setTimeout(done, 180)));
    expect(cam.camera).toEqual(cam.live());
  });

  it('a glide counts the frames and the time of the window it is seen in', async () => {
    const view = await mount();
    reduced.on = false;
    act(() => cam.panBy(0, 0));
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(view, 'requestAnimationFrame').mockImplementation(f => frames.push(f));
    vi.spyOn(view.performance, 'now').mockReturnValue(5000);
    act(() => cam.zoomTo(1));
    expect(frames).toHaveLength(1);
    act(() => frames[0]!(5160));
    expect(cam.live().s).toBeGreaterThan(cam.camera.s);
    expect(cam.live().s).toBeLessThan(1);
    act(() => frames[1]!(5400));
    expect(cam.camera.s).toBe(1);
  });

  it('in a hidden window it goes there at once; whether another one is hidden does not count', async () => {
    const view = await mount();
    reduced.on = false;
    act(() => cam.panBy(0, 0));
    vi.spyOn(view === window ? other.document : document, 'hidden', 'get').mockReturnValue(true);
    const mine = vi.spyOn(view.document, 'hidden', 'get').mockReturnValue(false);
    act(() => cam.zoomTo(1)); expect(cam.live().s).not.toBe(1);
    mine.mockReturnValue(true);
    act(() => cam.zoomTo(1)); expect(cam.live().s).toBe(1);
  });

  it('its size is watched from the window it is in', async () => {
    const watched: string[] = [];
    const observer = (name: string) => class { observe() { watched.push(name); } unobserve() {} disconnect() { watched.splice(watched.indexOf(name), 1); } } as unknown as typeof ResizeObserver;
    vi.stubGlobal('ResizeObserver', observer('main'));
    (other as { ResizeObserver: unknown }).ResizeObserver = observer('detached');
    const view = await mount();
    expect(watched).toEqual([view === window ? 'main' : 'detached']);
    vi.unstubAllGlobals();
  });
});

it('a glide under way when its tab moves ends where it was going', async () => {
  let cam!: CameraApi;
  const Stage = () => { cam = useCamera({ w: 2000, h: 1200 }); return <div ref={cam.stageRef}><div ref={cam.worldRef} /></div>; };
  render(createPortal(<Stage />, tab));
  reduced.on = false;
  act(() => cam.panBy(0, 0));
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  act(() => cam.zoomTo(1));
  await move(other.document);
  expect(cam.live().s).toBe(1);
  expect(cam.camera.s).toBe(1);
});

it('a bubble ends by the clock of the window it is seen in', async () => {
  const main = vi.spyOn(window, 'setTimeout'), detached = vi.spyOn(other, 'setTimeout');
  const said = [fakeSession('ada', { lastMessage: { id: 'm', to: 'Ben', peer: 'ben', summary: 'Hello', at: new Date().toISOString() } })];
  const Clock = ({ view }: { view: Window }) => { useMessageClock(said, view); return null; };
  const long = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.filter(([, ms]) => Number(ms) > 4000).length;
  const { rerender } = render(<Clock view={window} />);
  expect([long(main), long(detached)]).toEqual([1, 0]);
  rerender(<Clock view={other} />);
  // jsdom's own timers go through the main one: only the detached window's are told apart.
  expect(long(detached)).toBe(1);
});

const PROJECTS: Projects = { projects: ['shop', 'docs'].map(id => ({ id, name: id === 'shop' ? 'Shop' : 'Docs', color: 'blue' as const, description: '', repos: [{ machine: 'local', path: `/w/${id}` }] })), rules: [] };
const projectIdOf = (s: Session) => PROJECTS.projects.find(p => s.cwd === `/w/${p.id}`)?.id ?? null;
const session = (name: string, o: Partial<Session> = {}) => fakeSession(`local:${name.toLowerCase()}`, { name, cwd: '/w/shop', state: 'working', source: 'launcher', tmuxSession: `t-${name}`, machineId: 'local', lastActivityAt: new Date().toISOString(), ...o });
const TEAM = [session('Ada'), session('Ben', { state: 'idle', source: 'hook_only' })];
const LIVE = initialNav({ view: 'atelier', helpers: false, paused: false } as Parameters<typeof initialNav>[0]);
const file = vi.fn(), send = vi.fn(), sidebar = vi.fn();
const client = { send, fleet: null, subscribe: () => () => {}, getState: () => ({}) } as unknown as DaemonClient;
const keys: ScreenKeys = { current: null };
let listen: (view: Window) => void;

/** The board with the app's own menu, confirmation and keys. */
function Shell({ sessions = TEAM, links = [], children }: { sessions?: Session[]; links?: BoardProps['links']; children?: ReactNode }) {
  const [, dispatch] = useState(0);
  const machines = [{ id: 'local', label: 'Local', daemon: { version: '1.0.0', archive: true, sessionLabel: true } }] as never;
  const menu = useContextMenu({ client, sessions, archived: [], projects: PROJECTS.projects, onShowTerminal: () => {}, onRenameStart: sidebar });
  const actions = useSessionActions({ client, sessions, archived: [], machines, errors: [], notify: () => {} });
  const filing = { seated: null, carry: () => {}, canFile: () => true, file } as unknown as BoardProps['filing'];
  listen = useKeys(() => dispatch(n => n + 1), { state: LIVE, order: sessions, screen: keys, undo: () => false, atelier: true, confirming: actions.pending ? { cancel: actions.cancel } : null, asking: menu.asking ?? (actions.pending ? { cancel: actions.cancel, ...(actions.pending.page && { page: actions.pending.page }) } : null) });
  return <ScreenKeysContext value={keys}>
    {createPortal(<Board nav={LIVE} dispatch={() => {}} sessions={sessions} projects={PROJECTS} order={mainOrder(sessions, PROJECTS)} projectIdOf={projectIdOf} filing={filing} actions={actions} menu={menu} links={links}
      renderChat={() => <textarea aria-label="Reply" />} renderPair={() => null} onOpenTab={() => {}} canShowScreen={() => true} machines={[{ id: 'local', ready: true }]} />, tab)}
    <SessionMenuHost state={menu} actions={actions} filing={filing} projects={PROJECTS.projects} currentOf={projectIdOf} onOpen={() => {}} />
    {actions.pending && <ConfirmDialog c={actions.pending} onConfirm={actions.confirm} onCancel={actions.cancel} />}
    {children}
  </ScreenKeysContext>;
}

describe('what is asked from a detached window is answered there', () => {
  const here = () => within(other.document.body), main = () => within(document.body);
  const agent = (name: string) => here().getByRole('button', { name: new RegExp(`^${name},`) });
  /** A key where the focus is, as the browser sends it; a letter it lets through goes in the field. */
  const press = (key: string) => {
    const el = other.document.activeElement as HTMLElement;
    if (fireEvent.keyDown(el, { key }) && key.length === 1 && el.matches('input')) fireEvent.change(el, { target: { value: (el as HTMLInputElement).value + key } });
  };
  beforeEach(async () => {
    file.mockClear(); send.mockClear(); sidebar.mockClear();
    render(<Shell />);
    await move(other.document);
    listen(other);
  });

  it('F2, then letters: they are the name, and no command', async () => {
    agent('Ben').focus();
    press('j'); while (other.document.activeElement !== agent('Ben')) press('j');
    press('F2');
    const field = here().getByRole('textbox');
    expect(other.document.activeElement).toBe(field);
    for (const letter of 'Echo e') press(letter);
    expect(field).toHaveValue('Echo e');
    expect(sidebar).not.toHaveBeenCalled();
    expect(here().queryByRole('alertdialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
    press('Enter');
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'session.label', id: 'local:ben', label: 'Echo e' });
    expect(here().queryByRole('textbox')).toBeNull();
    await vi.waitFor(() => expect(other.document.activeElement).toBe(agent('Ben')));
  });

  it('Escape leaves the name as it was', async () => {
    fireEvent.contextMenu(agent('Ada'), { clientX: 20, clientY: 20 });
    fireEvent.click(here().getByRole('menuitem', { name: 'Rename' }));
    press('x'); press('Escape');
    expect(here().queryByRole('textbox')).toBeNull();
    expect(send).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(other.document.activeElement).toBe(agent('Ada')));
  });

  it('E asks in that window; Escape cancels it and gives the focus back', () => {
    agent('Ada').focus(); press('j'); while (other.document.activeElement !== agent('Ada')) press('j');
    press('e');
    expect(main().queryByRole('alertdialog')).toBeNull();
    expect(here().getByRole('alertdialog')).toHaveTextContent('Ada');
    press('j'); press('e');
    expect(here().getAllByRole('alertdialog')).toHaveLength(1);
    press('Escape');
    expect(here().queryByRole('alertdialog')).toBeNull();
    expect(other.document.activeElement).toBe(agent('Ada'));
    expect(send).not.toHaveBeenCalled();
  });

  it('a right click opens the menu there; Archive asks there, and does it', () => {
    fireEvent.contextMenu(agent('Ada'), { clientX: 20, clientY: 20 });
    expect(main().queryByRole('menu')).toBeNull();
    const menu = here().getByRole('menu', { name: 'Manage Ada' });
    expect(menu.contains(other.document.activeElement)).toBe(true);
    press('Escape');
    expect(here().queryByRole('menu')).toBeNull();
    expect(other.document.activeElement).toBe(agent('Ada'));
    fireEvent.contextMenu(agent('Ada'), { clientX: 20, clientY: 20 });
    fireEvent.click(here().getByRole('menuitem', { name: 'End and archive…' }));
    fireEvent.click(within(here().getByRole('alertdialog')).getByRole('button', { name: 'End and archive' }));
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'session.archive', id: 'local:ada' });
  });

  it('while the main window asks, its keys are held and Escape cancels', () => {
    fireEvent.keyDown(document.body, { key: 'Shift' });
    act(() => { keys.current!({ key: 'j', target: document.body } as unknown as KeyboardEvent); });
    act(() => { keys.current!({ key: 'e', target: document.body } as unknown as KeyboardEvent); });
    act(() => { keys.current!({ key: 'j', target: document.body } as unknown as KeyboardEvent); });
    fireEvent.keyDown(document.body, { key: 'Shift' });
    const asked = main().queryByRole('alertdialog');
    if (asked) {
      other.document.body.focus();
      fireEvent.keyDown(other.document.body, { key: 'Escape' });
      expect(main().queryByRole('alertdialog')).toBeNull();
    } else throw new Error('the main window did not ask');
  });

  it('the window closed, its question goes with it', () => {
    agent('Ada').focus(); press('j'); while (other.document.activeElement !== agent('Ada')) press('j');
    press('e');
    here().getByRole('alertdialog');
    act(() => { other.dispatchEvent(new other.Event('pagehide')); });
    expect(here().queryByRole('alertdialog')).toBeNull();
    expect(main().queryByRole('alertdialog')).toBeNull();
  });

  it.each(['menu', 'confirm', 'rename'] as const)('a window destroyed without a word releases its %s, as soon as the main window hears the user or the dock drops it', async what => {
    const ask = () => {
      fireEvent.contextMenu(agent('Ada'), { clientX: 20, clientY: 20 });
      if (what !== 'menu') fireEvent.click(here().getByRole('menuitem', { name: what === 'rename' ? 'Rename' : 'End and archive…' }));
    };
    const role = what === 'menu' ? 'menu' : what === 'rename' ? 'textbox' : 'alertdialog';
    ask(); here().getByRole(role);
    act(() => windowGone(other));
    expect(here().queryAllByRole(role).length).toBe(0);
    cleanup(); render(<Shell />); listen(other);
    ask(); here().getByRole(role);
    Object.defineProperty(other, 'closed', { value: true });
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(askedFrom()).toBe(document);
    expect(here().queryAllByRole(role).length).toBe(0);
  });

  it('back in its tab, everything is asked in the main window again', async () => {
    await move(document);
    fireEvent.contextMenu(main().getByRole('button', { name: /^Ada,/ }), { clientX: 20, clientY: 20 });
    expect(main().getByRole('menu', { name: 'Manage Ada' })).toBeVisible();
    fireEvent.click(main().getByRole('menuitem', { name: 'Rename' }));
    expect(sidebar).toHaveBeenCalledOnce();
  });

  it('an agent is carried to another project there', async () => {
    cleanup();
    render(<Shell sessions={[...TEAM, session('Cleo', { cwd: '/w/docs' })]} />);
    listen(other);
    const at = (el: HTMLElement) => ({ x: parseFloat(el.style.left) + parseFloat(el.style.width) / 2, y: parseFloat(el.style.top) + parseFloat(el.style.height) / 2 });
    const { x, y } = at(other.document.querySelector<HTMLElement>('.board-zone[aria-label="Docs"]')!);
    const [, dx, dy, s] = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(other.document.querySelector<HTMLElement>('.board-world')!.style.transform)!.map(Number);
    fireEvent.pointerDown(agent('Ada'), { pointerId: 1, button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(other, { pointerId: 1, clientX: x * s! + dx!, clientY: y * s! + dy!, buttons: 1 });
    const timer = vi.spyOn(other, 'setTimeout');
    fireEvent.pointerUp(other, { pointerId: 1 });
    // The click that ends it is awaited in that window.
    expect(timer).toHaveBeenCalledWith(expect.any(Function), 0);
    expect(file).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'local:ada' }), 'docs');
  });
});

describe.each(PLACES)('an animation, %s', (_, place) => {
  it('is over once that window is hidden', async () => {
    reduced.on = false;
    const cancel = vi.fn();
    const animate = () => ({ cancel, onfinish: null }) as unknown as Animation;
    Element.prototype.animate = animate; other.Element.prototype.animate = animate;
    const { rerender } = render(<Shell />);
    const view = await place();
    rerender(<Shell sessions={[...TEAM, session('Eve')]} />);
    const parts = () => view.document.querySelectorAll('.board-halo, .board-wires, .board-relay').length;
    expect(parts()).toBeGreaterThan(0);
    vi.spyOn(view.document, 'hidden', 'get').mockReturnValue(true);
    view.document.dispatchEvent(new view.Event('visibilitychange'));
    expect(parts()).toBe(0);
    expect(cancel).toHaveBeenCalled();
    delete (Element.prototype as { animate?: unknown }).animate;
  });
});

describe('an envelope under way', () => {
  const LINK = [{ a: 'local:ada', b: 'local:ben', n: 1, at: new Date().toISOString() }];
  const told = () => [{ ...TEAM[0]!, lastMessage: { id: 'm1', to: 'Ben', peer: 'ben', summary: 'Hello', at: new Date().toISOString() } }, TEAM[1]!];
  interface Played { el: Element; onfinish: (() => void) | null; cancelled: boolean; cancel(): void }
  let played: Played[];
  const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  const flying = () => played.filter(p => p.el.classList.contains('board-fly'));
  const left = (page: Document) => ({ fly: page.querySelectorAll('.board-fly').length, lit: page.querySelectorAll('.board-lines .lit').length });
  beforeEach(() => {
    reduced.on = false; played = [];
    for (const page of [document, other.document]) vi.spyOn(page, 'hidden', 'get').mockReturnValue(false);
    const animate = function (this: Element) { const one: Played = { el: this, onfinish: null, cancelled: false, cancel() { this.cancelled = true; } }; played.push(one); return one as unknown as Animation; };
    Element.prototype.animate = animate; other.Element.prototype.animate = animate;
  });
  afterEach(() => { delete (Element.prototype as { animate?: unknown }).animate; });
  const send = async () => {
    const { rerender } = render(<Shell links={LINK} />);
    await settle();
    return async () => { rerender(<Shell sessions={told()} links={LINK} />); await settle(); };
  };

  it.each([['detached', false], ['brought back', true]] as const)('is over when its tab is %s, the ring it opened too', async (_, back) => {
    for (const landed of [false, true]) {
      const write = await send();
      if (back) await move(other.document);
      await write();
      const page = back ? other.document : document, next = back ? document : other.document;
      expect(left(page)).toEqual({ fly: 1, lit: 1 });
      if (landed) { act(() => flying()[0]!.onfinish!()); expect(left(page).fly).toBe(1); }
      const last = played.at(-1)!;
      await move(next); await settle();
      expect(left(next)).toEqual({ fly: 0, lit: 0 });
      expect(last.cancelled).toBe(true);
      expect(flying()).toHaveLength(1);
      cleanup(); played = []; await move(document);
    }
  });

  it('lands and ends by itself when no end is ever told', async () => {
    const write = await send();
    vi.useFakeTimers();
    await write();
    expect(left(document)).toEqual({ fly: 1, lit: 1 });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(left(document).lit).toBe(0);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(left(document).fly).toBe(0);
  });
});
