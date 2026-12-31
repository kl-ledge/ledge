import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { projectOf } from '@ledge/fleet';
import type { Projects } from '@ledge/protocol';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { UserEvent } from '@testing-library/user-event';
import './pointer';
import { boardAgent, boardZone, boot, closeDaemons, declarations, PROJECTS } from './helpers';
import { LangProvider } from '../src/i18n/lang';
import { fileSession, placeFor, ruleFor, useFiling } from '../src/atelier/filing';
import { Toast, useToast } from '../src/shell/Toast';

const named = (name: string) => Object.assign(new Error(name), { name });
const projects: Projects = { projects: [{ id: 'ledge', name: 'Ledge', color: 'blue', description: '', repos: [{ machine: 'local', path: '/w/ledge' }] }], rules: [] };

describe('fileSession', () => {
  it('puts that session alone in the project (#127); with its folder, writes the folder rule; names each refusal', () => {
    const fleet = { setProjects: vi.fn() };
    const kit = fakeSession('dev:kit', { machineId: 'dev', cwd: '/home/me/scratch/' });
    expect(fileSession(fleet, projects, kit, 'ledge')).toBe('sent');
    expect(fleet.setProjects).toHaveBeenLastCalledWith({ ...projects, sessions: [{ machine: 'dev', session: 'kit', project: 'ledge' }] });
    expect(placeFor(fakeSession('kit', { cwd: '/tmp' }), 'ledge')).toEqual({ machine: 'local', session: 'kit', project: 'ledge' });
    // With its folder: the rule, and a place the session had on its own is forgotten (it would keep it where it was).
    const placed: Projects = { ...projects, sessions: [{ machine: 'dev', session: 'kit', project: 'ledge' }] };
    expect(fileSession(fleet, placed, kit, 'ledge', { folder: true })).toBe('sent');
    expect(fleet.setProjects).toHaveBeenLastCalledWith({ projects: projects.projects, rules: [{ machine: 'dev', path: '/home/me/scratch', project: 'ledge' }], sessions: [] });
    expect(ruleFor(fakeSession('kit', { cwd: '/tmp' }), 'ledge')).toEqual({ machine: 'local', path: '/tmp', project: 'ledge' });
    for (const [error, result] of [['DaemonOffline', 'offline'], ['DaemonOutdated', 'outdated'], ['ZodError', 'invalid']] as const) {
      fleet.setProjects.mockImplementationOnce(() => { throw named(error); });
      expect(fileSession(fleet, projects, kit, 'ledge')).toBe(result);
    }
    fleet.setProjects.mockClear();
    expect(fileSession(fleet, null, kit, 'ledge')).toBe('outdated');
    expect(fleet.setProjects).not.toHaveBeenCalled();
  });
});

describe('useFiling', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <LangProvider lang="en">{children}</LangProvider>;
  const kit = fakeSession('kit', { name: 'Kit', cwd: '/w/ledge/tools' });
  afterEach(() => vi.useRealTimers());

  it('an outdated daemon: says so in plain words, nothing is waited for, nothing is seated', () => {
    const notify = vi.fn();
    const fleet = { setProjects: vi.fn(() => { throw named('DaemonOutdated'); }) };
    const { result } = renderHook(() => useFiling({ fleet, projects, sessions: [kit], projectIdOf: () => null, notify }), { wrapper });
    act(() => result.current.file(kit, 'ledge'));
    expect(notify).toHaveBeenCalledWith('Kit could not be moved: update the local Ledge daemon, it does not know projects yet.');
    expect(result.current.seated).toBeNull();
  });

  it('sent: nothing is said until the broadcast seats the agent, then it is seated for 1.6 s, once', () => {
    vi.useFakeTimers();
    const notify = vi.fn();
    const fleet = { setProjects: vi.fn() };
    const ruled: Projects = { ...projects, rules: [{ machine: 'local', path: '/w/ledge/tools', project: 'ledge' }] };
    const { result, rerender } = renderHook((p: Projects) => useFiling({ fleet, projects: p, sessions: [kit], projectIdOf: s => projectOf(s, p), notify }),
      { wrapper, initialProps: { ...projects, projects: [] } as Projects });
    act(() => result.current.file(kit, 'ledge', { folder: true }));
    expect(fleet.setProjects).toHaveBeenCalledOnce();
    expect(notify).not.toHaveBeenCalled();
    rerender(ruled);
    expect(notify).toHaveBeenCalledExactlyOnceWith('Kit joins the Ledge project. Ledge will remember this folder.');
    expect(result.current.seated).toBe('kit');
    act(() => { vi.advanceTimersByTime(1600); });
    expect(result.current.seated).toBeNull();
    rerender({ ...ruled });
    expect(notify).toHaveBeenCalledOnce();
  });

  it('that session alone (#127): the toast says nothing of the folder', () => {
    const notify = vi.fn();
    const fleet = { setProjects: vi.fn() };
    const placed: Projects = { ...projects, sessions: [{ machine: 'local', session: 'kit', project: 'ledge' }] };
    const { result, rerender } = renderHook((p: Projects) => useFiling({ fleet, projects: p, sessions: [kit], projectIdOf: s => projectOf(s, p), notify }),
      { wrapper, initialProps: { ...projects, projects: [] } as Projects });
    act(() => result.current.file(kit, 'ledge'));
    rerender(placed);
    expect(notify).toHaveBeenCalledExactlyOnceWith('Kit joins the Ledge project.');
    expect(result.current.seated).toBe('kit');
  });

  it('a rule Ledge never confirms: after 8 s, says so in plain words; nothing moves, nothing is seated', () => {
    vi.useFakeTimers();
    const notify = vi.fn();
    const fleet = { setProjects: vi.fn() };
    const { result, unmount } = renderHook(() => useFiling({ fleet, projects, sessions: [kit], projectIdOf: () => null, notify }), { wrapper });
    act(() => result.current.file(kit, 'ledge'));
    act(() => { vi.advanceTimersByTime(7999); });
    expect(notify).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(notify).toHaveBeenCalledExactlyOnceWith('Kit was not moved: Ledge did not confirm. Try again.');
    expect(result.current.seated).toBeNull();
    // Forgotten: nothing more is said later.
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(notify).toHaveBeenCalledOnce();
    // Unmounted while waiting: no timer outlives the hook.
    act(() => result.current.file(kit, 'ledge'));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a broadcast within 8 s: the joined toast only, never the unconfirmed one', () => {
    vi.useFakeTimers();
    const notify = vi.fn();
    const fleet = { setProjects: vi.fn() };
    const ruled: Projects = { ...projects, rules: [{ machine: 'local', path: '/w/ledge/tools', project: 'ledge' }] };
    const { result, rerender } = renderHook((p: Projects) => useFiling({ fleet, projects: p, sessions: [kit], projectIdOf: s => projectOf(s, p), notify }),
      { wrapper, initialProps: { ...projects, projects: [] } as Projects });
    act(() => result.current.file(kit, 'ledge', { folder: true }));
    act(() => { vi.advanceTimersByTime(5000); });
    rerender(ruled);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(notify).toHaveBeenCalledExactlyOnceWith('Kit joins the Ledge project. Ledge will remember this folder.');
  });

  it('the French unconfirmed message', () => {
    vi.useFakeTimers();
    const notify = vi.fn();
    const fr = ({ children }: { children: ReactNode }) => <LangProvider lang="fr">{children}</LangProvider>;
    const { result } = renderHook(() => useFiling({ fleet: { setProjects: vi.fn() }, projects, sessions: [kit], projectIdOf: () => null, notify }), { wrapper: fr });
    act(() => result.current.file(kit, 'ledge'));
    act(() => { vi.advanceTimersByTime(8000); });
    expect(notify).toHaveBeenCalledWith("Kit n'a pas été rangé : Ledge n'a pas confirmé. Réessayez.");
  });

  it('carried: the agent in hand and the project under the pointer are known, then forgotten', () => {
    const { result } = renderHook(() => useFiling({ fleet: { setProjects: vi.fn() }, projects, sessions: [kit], projectIdOf: () => null, notify: vi.fn() }), { wrapper });
    act(() => result.current.carry(kit, 'ledge'));
    expect([result.current.dragging?.id, result.current.over]).toEqual(['kit', 'ledge']);
    act(() => result.current.carry(kit));
    expect([result.current.dragging?.id, result.current.over]).toEqual(['kit', null]);
    act(() => result.current.carry(null));
    expect([result.current.dragging, result.current.over]).toEqual([null, null]);
  });
});

describe('useToast', () => {
  afterEach(() => vi.useRealTimers());
  it('the live region is there before any notice, empty, and the notice appears inside it (so it is announced)', () => {
    const { rerender } = render(<Toast notice={null} />);
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();
    expect(document.querySelector('.toast')).toBeNull();
    rerender(<Toast notice="Kit joins the Ledge project." />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region.querySelector('.toast')).toHaveTextContent('Kit joins the Ledge project.');
    rerender(<Toast notice={null} />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toBeEmptyDOMElement();
  });
  it('shows a notice for 6 s by default; a new one restarts the clock', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToast());
    act(() => result.current.notify('one'));
    expect(result.current.notice).toBe('one');
    act(() => { vi.advanceTimersByTime(5000); });
    act(() => result.current.notify('two'));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current.notice).toBe('two');
    act(() => { vi.advanceTimersByTime(1000); });
    expect(result.current.notice).toBeNull();
  });
});

describe('the filing styles', () => {
  it('the sidebar targets, the toast and a long menu', () => {
    expect(declarations('sidebar.css', '.st-project.drop-over')).toContain('outline:1.5pxsolidvar(--sidebar-primary)');
    expect(declarations('sidebar.css', '.is-dragging .st-project:not(.drop-over)')).toBe('outline:1pxdashedvar(--input);outline-offset:-1px');
    expect(declarations('shell.css', '.toast')).toContain('position:fixed');
    // A thread's verb column is a minimum: « Commande » and its icon widen it rather than running into the command.
    expect(declarations('session.css', '.vb')).toContain('min-width:86px');
    expect(declarations('session.css', '.vb')).not.toMatch(/(^|;)width:86px/);
    const menu = declarations('atelier.css', '.assign-menu');
    expect(menu).toContain('max-height:min(60vh,320px)');
    expect(menu).toContain('overflow:auto');
    expect(declarations('atelier.css', '.assign-menu button')).toContain('flex-shrink:0');
  });
});

beforeEach(() => localStorage.clear());
afterEach(async () => { cleanup(); delete (document as { elementFromPoint?: unknown }).elementFromPoint; await closeDaemons(); });

/** The toast's notice (the IDE has other live regions). */
const toast = () => document.querySelector('.toast');
/** The Atelier tab's bar, which carries the project filter (the old top bar did). */
const abar = () => within(screen.getByRole('toolbar', { name: 'Atelier' }));
const dragging = () => document.querySelector('.ide')!.classList.contains('is-dragging');
/** Kit is pressed and moved until the pointer is over that element, outside the board. */
function carryKit(over: Element) {
  document.elementFromPoint = () => over;
  fireEvent.pointerDown(boardAgent('Kit'), { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: -400, clientY: 40 });
}
const release = () => fireEvent.pointerUp(window, { pointerId: 1 });
/** The agent's menu, on « Move to… ». */
async function moveTo(user: UserEvent, name: string) {
  fireEvent.contextMenu(boardAgent(name));
  await user.click(await screen.findByRole('menuitem', { name: 'Move to…' }));
}

describe('putting an agent away', () => {
  it('a project of the sidebar takes the agent carried from the board: Kit alone goes there (#127), no rule, and is said once there', async () => {
    const { d, side } = await boot();
    const row = side.getByRole('button', { name: /^Payment Service/ }).closest('[role="treeitem"]')!;
    const none = side.getByRole('button', { name: /^No project/ }).closest('[role="treeitem"]')!;
    carryKit(none);
    expect(dragging()).toBe(true);
    expect(screen.getByText('Drop on a project to file Kit.')).toBeVisible();
    expect(none).not.toHaveClass('drop-over');
    document.elementFromPoint = () => row.querySelector('button')!;
    fireEvent.pointerMove(window, { pointerId: 1, buttons: 1, clientX: -400, clientY: 60 });
    expect(row).toHaveClass('drop-over');
    release();
    expect(dragging()).toBe(false);
    expect(row).not.toHaveClass('drop-over');
    expect(screen.queryByText('Drop on a project to file Kit.')).toBeNull();
    await waitFor(() => expect(d.received).toContainEqual({ type: 'projects.set', projects: { ...PROJECTS, sessions: [{ machine: 'local', session: 'kit', project: 'pay' }] } }));
    await waitFor(() => expect(toast()).toHaveTextContent(/^Kit joins the Payment Service Platform Migration Europe project\.$/));
    expect(boardZone('Payment Service Platform Migration Europe')).toContainElement(boardAgent('Kit'));
    expect(boardZone('No project')).toBeNull();
  });

  it('a drag that ends outside any target leaves everything as it was', async () => {
    const { d } = await boot();
    carryKit(document.querySelector('.ide')!);
    expect(dragging()).toBe(true);
    release();
    expect(dragging()).toBe(false);
    expect(d.received.some(m => m.type === 'projects.set')).toBe(false);
  });

  it('the dragged agent goes away mid-drag: the drag stops, and a later release on a project files nothing', async () => {
    const { d, side } = await boot();
    carryKit(side.getByRole('button', { name: /^Ledge/ }));
    expect(dragging()).toBe(true);
    d.remove('kit');
    await waitFor(() => expect(dragging()).toBe(false));
    expect(screen.queryByText('Drop on a project to file Kit.')).toBeNull();
    release();
    await new Promise(r => setTimeout(r, 50));
    expect(d.received.some(m => m.type === 'projects.set')).toBe(false);
  });

  it('Move to… files Kit; New project… opens the project dialog; Escape closes only the menu', async () => {
    const { side, user } = await boot();
    fireEvent.contextMenu(side.getByRole('button', { name: /^No project/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Show in the Atelier' }));      // filter « Sans projet »
    await moveTo(user, 'Kit');
    expect(screen.getByRole('menuitem', { name: /^Ledge(?! with)/ })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: /New project…/ })).toHaveAttribute('title', 'From /tmp');
    await user.keyboard('{Escape}{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(abar().getByRole('button', { name: 'Remove the filter: show every project' })).toBeVisible();
    await moveTo(user, 'Kit');
    await user.click(screen.getByRole('menuitem', { name: /New project…/ }));
    expect(screen.getByRole('dialog', { name: 'New project' })).toBeVisible();
    await user.keyboard('{Escape}');
    await moveTo(user, 'Kit');
    await user.click(screen.getByRole('menuitem', { name: /^Ledge(?! with)/ }));
    await waitFor(() => expect(boardZone('No project')).toBeNull());      // the filter stays, the zone empties
    expect(abar().getByRole('button', { name: 'Remove the filter: show every project' })).toBeVisible();
    // An emptied « Sans projet » filter: an empty board, no project, no crash.
    expect(document.querySelector('.board-stage')).toBeVisible();
    expect(document.querySelectorAll('.board-zone')).toHaveLength(0);
    expect(toast()).toHaveTextContent('Kit joins the Ledge project.');
  });

  it('a session that has a project is offered no new one', async () => {
    const { user } = await boot();
    await moveTo(user, 'Otto');
    expect(screen.queryByRole('menuitem', { name: /New project…/ })).toBeNull();
  });

  it('with the local daemon down, Move to… says so in plain words and Kit stays', async () => {
    const { d, user } = await boot();
    await d.close();
    // The IDE reads only once the local daemon is gone (no machine chips in its sidebar).
    await waitFor(() => expect(document.querySelector('.ide')).toHaveAttribute('data-readonly', 'true'));
    await moveTo(user, 'Kit');
    await user.click(screen.getByRole('menuitem', { name: /^Ledge(?! with)/ }));
    expect(toast()).toHaveTextContent('Kit could not be moved: the local Ledge daemon is not reachable.');
    expect(boardZone('No project')).toContainElement(boardAgent('Kit'));
  });
});
