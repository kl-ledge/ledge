import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import { boot, closeDaemons, listSessions, PROJECTS, boardZone } from './helpers';

beforeEach(() => localStorage.clear());
afterEach(async () => { cleanup(); await closeDaemons(); });

/** The IDE's tab in front of its group (the old top bar named the place: the IDE's tabs do). */
const activeTab = () => screen.queryAllByRole('tab').filter(t => t.closest('.dv-tabs-container')).find(t => t.getAttribute('aria-selected') === 'true');
const abar = () => within(screen.getByRole('toolbar', { name: 'Atelier' }));

describe('the sidebar tree', () => {
  it('lists projects and their sessions, and hides Bix behind « 1 finished »', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    const tree = within(side.getByRole('tree', { name: 'Projects, branches and sessions' }));
    expect(tree.getByRole('button', { name: /^Ledge/ })).toBeVisible();
    expect(tree.getByRole('button', { name: /^Payment/ })).toBeVisible();
    expect(tree.getByRole('button', { name: /^No project/ })).toBeVisible();
    expect(tree.getByRole('button', { name: /^Otto/ })).toBeVisible();
    expect(tree.getByRole('button', { name: /^Nova/ })).toBeVisible();
    expect(tree.getByRole('button', { name: /^Rio/ })).toBeVisible();
    expect(tree.queryByRole('button', { name: /^Bix/ })).toBeNull();
    // No two sessions share a branch: each sits on its project.
    expect(tree.getByRole('treeitem', { name: /Nova/ })).toHaveAttribute('aria-level', '2');
    expect(tree.getByRole('treeitem', { name: /Otto/ })).toHaveAttribute('aria-level', '2');
    await user.click(tree.getByRole('button', { name: '1 finished' }));
    expect(tree.getByRole('button', { name: /^Bix/ })).toBeVisible();
    expect(tree.queryByRole('button', { name: 'Archive' })).toBeNull();
  });

  it('a stored list preference opens the atelier', async () => {
    localStorage.setItem('desktop.overview', JSON.stringify({ view: 'list', helpers: true, paused: false }));
    await boot({ projects: PROJECTS, sessions: listSessions() });
    expect(screen.queryByRole('tab', { name: 'List' })).toBeNull();
    expect(boardZone('Ledge')).toBeVisible();
    expect(JSON.parse(localStorage.getItem('desktop.overview')!).view).toBe('atelier');
  });

  it('a click on a project folds it and leaves the open session in place; its menu shows it in the Atelier', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    await user.click(side.getByRole('button', { name: /^Otto/ }));
    await waitFor(() => expect(activeTab()).toHaveAccessibleName('Otto'));
    const ledge = side.getByRole('button', { name: /^Ledge/ });
    await user.click(ledge);
    expect(side.queryByRole('button', { name: /^Otto/ })).toBeNull();
    expect(activeTab()).toHaveAccessibleName('Otto');
    // Folded, it says what its sessions said, and it is the tree's tab stop in the open one's place.
    expect(ledge.closest('.st-row')!.querySelector('.st-tally')).toBeVisible();
    expect(ledge.closest('.st-row')).toHaveAttribute('data-waits', '1');
    expect(ledge).toHaveAttribute('tabindex', '0');
    // Its counts unfold it as its name does.
    await user.click(ledge.closest('.st-row')!.querySelector('.st-tally')!);
    expect(side.getByRole('button', { name: /^Otto/ })).toBeVisible();
    expect(ledge.closest('.st-row')!.querySelector('.st-tally')).not.toBeVisible();
    fireEvent.contextMenu(side.getByRole('button', { name: /^Payment/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Show in the Atelier' }));
    await waitFor(() => expect(activeTab()).toHaveAccessibleName('Atelier'));
    expect(abar().getByText('Payment Service Platform Migration Europe')).toBeVisible();
  });

  it('one heading for a branch two sessions share, at the first of them; a branch of one is on its row, main as any other', async () => {
    const at = (n: number) => new Date(Date.UTC(2026, 9, 18, 10, n)).toISOString();
    const on = (id: string, n: number, branch: string, worktree = false) => fakeSession(id, { name: id, cwd: '/w/ledge', state: 'working', branch, worktree, startedAt: at(n) });
    const { side, user } = await boot({ projects: PROJECTS, sessions: [on('Ana', 1, 'main'), on('Bob', 2, 'feat/x', true), on('Cy', 3, 'solo', true), on('Dan', 4, 'feat/x', true)] });
    const tree = within(side.getByRole('tree', { name: 'Projects, branches and sessions' }));
    const keys = () => tree.getAllByRole('treeitem').map(r => (r.querySelector('.st-names') ?? r.querySelector('.st-main'))!.textContent).slice(1);
    expect(keys()).toEqual(['Anamain', 'feat/x', 'Bob', 'Dan', 'Cysolo']);
    const heading = tree.getByRole('button', { name: 'feat/x' });
    // « wt » is in the tooltip.
    expect(heading).toHaveAttribute('title', 'Branch feat/x · Linked worktree');
    expect(tree.getByRole('button', { name: /^Cy/ })).toHaveAttribute('title', 'Branch solo · Linked worktree');
    expect(tree.getByRole('treeitem', { name: /^Bob/ })).toHaveAttribute('aria-level', '3');
    await user.click(heading);
    expect(keys()).toEqual(['Anamain', 'feat/x2', 'Cysolo']);
  });

  it('a right click on Otto opens the session menu', async () => {
    const { side } = await boot({ projects: PROJECTS, sessions: listSessions() });
    fireEvent.contextMenu(side.getByRole('button', { name: /^Otto/ }));
    expect((await screen.findAllByRole('menuitem', { name: /^Open/ }))[0]).toBeVisible();
  });

  it('the tree tab stop is the open session, or the first row when none is open', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    const stops = () => [...side.getByRole('tree').querySelectorAll('[data-tree-key]')]
      .flatMap(el => el instanceof HTMLElement && el.tabIndex === 0 ? [el.dataset.treeKey] : []);
    expect(stops()).toEqual(['p:ledge']);
    await user.click(side.getByRole('button', { name: /^Otto/ }));
    expect(stops()).toEqual(['local:otto']);
  });

  it('the subagents pill (on Terminal, where the dock is not shown) unfolds the open session in the tree and scrolls to its row', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    await user.click(side.getByRole('button', { name: /^Otto/ }));
    expect(side.queryByRole('button', { name: /^Explore/ })).toBeNull();
    // On the thread view, SubagentsDock replaces the bar's kids pill (D4); switch to Terminal to exercise the pill.
    const tab = screen.getAllByRole('tab').find(t => t.closest('.dv-tabs-container') && t.getAttribute('aria-label') === 'Otto')!;
    fireEvent.contextMenu(tab);
    await user.click(within(await screen.findByRole('menu', { name: /Otto/ })).getByRole('menuitem', { name: /Switch to the terminal/ }));
    const row = side.getByRole('button', { name: /^Otto/ });
    const scrolled = vi.fn();
    row.scrollIntoView = scrolled;
    await user.click(await screen.findByRole('button', { name: '1 subagent' }));
    expect(await side.findByRole('button', { name: /^Explore/ })).toBeVisible();
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
  });

  it('the View menu: finished, branches, dense, fold and unfold all, manage; no new-project in the header', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    const projects = within(side.getByRole('region', { name: 'Projects' }));
    expect(projects.queryByRole('button', { name: 'New project' })).toBeNull();
    const choose = async (role: 'menuitemcheckbox' | 'menuitem', name: string) => {
      await user.click(projects.getByRole('button', { name: 'View options' }));
      await user.click(within(screen.getByRole('menu', { name: 'View options' })).getByRole(role, { name }));
      expect(screen.queryByRole('menu')).toBeNull();
    };
    await user.click(projects.getByRole('button', { name: 'View options' }));
    expect(within(screen.getByRole('menu', { name: 'View options' })).getAllByRole('menuitemcheckbox').map(b => [b.getAttribute('aria-label'), b.getAttribute('aria-checked'), b.getAttribute('aria-keyshortcuts')])).toEqual([
      ['Hide what is finished', 'true', 'H'], ['Group by branch', 'true', 'B'], ['Dense view', 'false', 'D']
    ]);
    expect(screen.getByRole('menuitemcheckbox', { name: 'Hide what is finished' })).toHaveAccessibleDescription(/^Finished/);
    // The arrows walk the switches and the items alike.
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Fold all' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(projects.getByRole('button', { name: 'View options' })).toHaveFocus();

    await choose('menuitemcheckbox', 'Hide what is finished');
    expect(side.getByRole('button', { name: /^Bix/ })).toBeVisible();
    await choose('menuitemcheckbox', 'Dense view');
    expect(screen.getByRole('complementary', { name: /sidebar/i })).toHaveClass('st-dense');
    await choose('menuitem', 'Fold all');
    expect(side.queryByRole('button', { name: /^Otto/ })).toBeNull();
    expect(side.getByRole('button', { name: /^Ledge/ })).toBeVisible();
    await choose('menuitem', 'Unfold all');
    expect(side.getByRole('button', { name: /^Otto/ })).toBeVisible();
    await choose('menuitem', 'Manage projects…');
    expect(await screen.findByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  });

  it('« New session » opens the launch window as Ctrl N does, a project\'s « + » on that project', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    const add = side.getByRole('button', { name: 'New session in Payment Service Platform Migration Europe' });
    expect(add).toBeVisible();
    await user.click(add);
    const form = within(await screen.findByRole('dialog', { name: 'New session' }));
    expect(form.getByRole('button', { name: /^Project: Payment/ })).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(side.getByRole('button', { name: 'New session' }));
    expect(within(await screen.findByRole('dialog', { name: 'New session' })).getByRole('button', { name: /^Project: Ledge/ })).toBeVisible();
  });

  it('not grouped, each session has its branch after its name', async () => {
    localStorage.setItem('desktop.sidebar', JSON.stringify({ hideDone: true, dense: false, byBranch: false }));
    const wren = fakeSession('wren', { name: 'Wren', cwd: '/w/ledge', state: 'working', branch: 'desktop' });
    const { side } = await boot({ projects: PROJECTS, sessions: [...listSessions(), wren] });
    const tree = within(side.getByRole('tree', { name: 'Projects, branches and sessions' }));
    expect(tree.queryByRole('button', { name: 'desktop' })).toBeNull();
    for (const name of [/^Otto/, /^Wren/]) {
      const row = tree.getByRole('treeitem', { name });
      expect(row).toHaveAttribute('aria-level', '2');
      expect(row.querySelector('.st-names > .st-on')).toHaveTextContent(/^desktop$/);
    }
    expect(tree.getByRole('treeitem', { name: /^Otto/ }).querySelector('.st-names > .st-aname')).toHaveTextContent(/^Otto$/);
    // No branch known (no repository): none.
    expect(tree.getByRole('treeitem', { name: /Nova/ }).querySelector('.st-on')).toBeNull();
  });

  it('B in the tree groups the sessions that share a branch, or not', async () => {
    const wren = fakeSession('wren', { name: 'Wren', cwd: '/w/ledge', state: 'working', branch: 'desktop' });
    const { side, user } = await boot({ projects: PROJECTS, sessions: [...listSessions(), wren] });
    const tree = within(side.getByRole('tree', { name: 'Projects, branches and sessions' }));
    tree.getByRole('button', { name: /^Otto/ }).focus();
    await user.keyboard('b');
    expect(tree.getByRole('treeitem', { name: /^Otto/ })).toHaveAttribute('aria-level', '2');
    expect(JSON.parse(localStorage.getItem('desktop.sidebar')!).byBranch).toBe(false);
    tree.getByRole('button', { name: /^Otto/ }).focus();
    await user.keyboard('b');
    expect(tree.getByRole('treeitem', { name: /^Otto/ })).toHaveAttribute('aria-level', '3');
  });

  it('« N finished » shows them with no link to hide them; H hides them again', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    await user.click(side.getByRole('button', { name: '1 finished' }));
    expect(side.getByRole('button', { name: /^Bix/ })).toBeVisible();
    expect(side.queryByRole('button', { name: '1 finished' })).toBeNull();
    expect(side.queryByRole('button', { name: /^Hide (the finished one|finished)$/ })).toBeNull();
    side.getByRole('button', { name: /^Otto/ }).focus();
    await user.keyboard('hh');
    expect(side.queryByRole('button', { name: /^Bix/ })).toBeNull();
    expect(side.getByRole('button', { name: '1 finished' })).toBeVisible();
  });

  it('a finished session one opened keeps its row once another is open, until H', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    await user.click(side.getByRole('button', { name: '1 finished' }));
    await user.click(side.getByRole('button', { name: /^Bix/ }));
    // H twice: only the open one is left of the finished ones.
    side.getByRole('button', { name: /^Bix/ }).focus();
    await user.keyboard('hh');
    expect(side.getByRole('button', { name: /^Bix/ })).toBeVisible();
    await user.click(side.getByRole('button', { name: /^Otto/ }));
    expect(side.getByRole('treeitem', { name: /^Otto/ })).toHaveAttribute('aria-selected', 'true');
    expect(side.getByRole('button', { name: /^Bix/ })).toBeVisible();
    side.getByRole('button', { name: /^Otto/ }).focus();
    await user.keyboard('hh');
    expect(side.queryByRole('button', { name: /^Bix/ })).toBeNull();
  });

  it('H hides finished ones; the open session stays in view', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    expect(side.queryByRole('button', { name: /^Bix/ })).toBeNull();
    side.getByRole('button', { name: /^Otto/ }).focus();
    await user.keyboard('h');
    await user.click(side.getByRole('button', { name: /^Bix/ }));
    const row = side.getByRole('treeitem', { name: /Bix/ });
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(row).toHaveAttribute('aria-current', 'true');
    side.getByRole('button', { name: /^Bix/ }).focus();
    await user.keyboard('h');
    expect(side.getByRole('button', { name: /^Bix/ })).toBeVisible();
    expect(side.getByRole('treeitem', { name: /Bix/ })).toHaveAttribute('aria-selected', 'true');
  });

  // Issue #28, the « Atelier » skin (spec 2026-11-26-ide-atelier-skin §5): a principal that waits says « À toi » in place of its time.
  it('under the skin, a waiting principal says what it waits for (#40 PR 3, design-ux: « Approval », « Question ») in place of its time; one at work turns; an offline one says so', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: listSessions() });
    const tree = within(side.getByRole('tree', { name: 'Projects, branches and sessions' }));
    const time = (name: RegExp) => tree.getByRole('treeitem', { name }).querySelector('.st-time')!;
    // Otto waits for an authorisation (coral), Kit for an answer (amber, by the question's class).
    expect(time(/^Otto/).querySelector('.at-tag')).toHaveTextContent('Approval');
    expect(time(/^Otto/)).toHaveClass('t-approval');
    expect(time(/^Kit/).querySelector('.at-tag')).toHaveTextContent('Question');
    expect(time(/^Kit/)).toHaveClass('t-question');
    // A session at work has its ring; an offline one says so, even though its state was a wait's.
    expect(time(/^Nova/).querySelector('.at-tag')).toBeNull();
    expect(within(time(/^Nova/) as HTMLElement).getByRole('img', { name: 'working' })).toBeInTheDocument();
    expect(time(/^Rio/).querySelector('.at-tag')).toBeNull();
    expect(time(/^Rio/)).toHaveTextContent('offline');
    // A sub-agent at work has its ring too, never the pill.
    await user.click(side.getByRole('button', { name: 'Show Otto’s subagents' }));
    const explore = (await side.findByRole('button', { name: /^Explore/ })).closest('[role=treeitem]')!;
    expect(explore.querySelector('.st-time .st-ring')).not.toBeNull();
    expect(explore.querySelector('.at-tag')).toBeNull();
  });

  it('under the skin, a sub-agent that waits for an authorisation keeps its time, coloured, not the pill', async () => {
    const otto = fakeSession('otto', { name: 'Otto', cwd: '/w/ledge', state: 'working', branch: 'desktop', helpers: [{ id: 'h1', kind: 'Explore', task: 'Lire', state: 'waiting_permission' }] });
    const { side } = await boot({ projects: PROJECTS, sessions: [otto] });
    const tree = within(side.getByRole('tree', { name: 'Projects, branches and sessions' }));
    const helper = tree.getByRole('treeitem', { name: /^Explore/ }).querySelector('.st-time')!;
    expect(helper).toHaveClass('t-approval');
    expect(helper.querySelector('.at-tag')).toBeNull();
    expect(tree.getByRole('treeitem', { name: /^Otto/ }).querySelector('.at-tag')).toBeNull();
  });

  it('under the skin, a session in error says « Error », with the error class (the outlined pill, the owner\'s choice A)', async () => {
    const zed = fakeSession('zed', { name: 'Zed', cwd: '/w/ledge', state: 'error', branch: 'desktop', topic: 'Corriger le build' });
    const { side } = await boot({ projects: PROJECTS, sessions: [...listSessions(), zed] });
    const time = within(side.getByRole('tree', { name: 'Projects, branches and sessions' })).getByRole('treeitem', { name: /^Zed/ }).querySelector('.st-time')!;
    expect(time).toHaveClass('t-error');
    expect(time.querySelector('.at-tag')).toHaveTextContent('Error');
  });
});
