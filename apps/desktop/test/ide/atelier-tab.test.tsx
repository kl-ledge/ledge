import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import { LedgeDesk } from '../../src/atelier/LedgeDesk';
import { LangProvider } from '../../src/i18n/lang';
import { purgeObsolete } from '../../src/state/obsolete';
import { boot, closeDaemons, listSessions, ottoThread, preloadChunks, toolRow, unfoldPast } from '../helpers';

// The IDE's Atelier tab holds the constellation (docs/superpowers/specs/2026-12-30-atelier-constellation-design.md), wired to the real app.
beforeAll(preloadChunks, 60_000);
beforeEach(() => localStorage.clear());
afterEach(async () => { cleanup(); await closeDaemons(); });

const front = () => screen.queryAllByRole('tab').find(t => t.closest('.dv-tabs-container') && t.getAttribute('aria-selected') === 'true');
const stage = () => document.querySelector<HTMLElement>('.board-stage')!;
const agent = (name: string) => within(stage()).getByRole('button', { name: new RegExp(`^${name},`) });

describe('the Atelier tab', () => {
  it('the Atelier tab shows the board, opens a chat and keeps the tab', async () => {
    const { user } = await boot();
    expect(document.querySelector('.ide-atelier .board-stage')).not.toBeNull();
    expect(document.querySelector('.office-shell')).toBeNull();
    await user.click(agent('Otto'));
    const chat = await screen.findByRole('dialog', { name: /Otto/ });
    await waitFor(() => expect(within(chat).getByRole('textbox', { name: 'Reply to the agent' })).toBeVisible());
    expect(front()).toHaveAccessibleName('Atelier');
    expect(screen.queryByRole('tab', { name: 'Otto' })).toBeNull();
  });

  it('« Open in a tab » opens the session\'s tab on the view the chat shows, and Ctrl + ² flips the chat, not a tab', async () => {
    const { user } = await boot();
    await user.click(agent('Otto'));
    const chat = await screen.findByRole('dialog', { name: /Otto/ });
    await waitFor(() => expect(within(chat).getByRole('textbox', { name: 'Reply to the agent' })).toBeVisible());
    fireEvent.keyDown(document.activeElement!, { key: '²', code: 'Backquote', ctrlKey: true });
    await waitFor(() => expect(within(chat).getByRole('region', { name: 'Terminal' })).toBeVisible());
    expect(front()).toHaveAccessibleName('Atelier');
    await user.click(within(chat).getByRole('button', { name: 'Open in a tab' }));
    await waitFor(() => expect(front()).toHaveAccessibleName('Otto'));
    expect(await screen.findByRole('region', { name: 'Terminal' })).toBeVisible();
  });

  it('a file read in the chat opens the session\'s changes beside the board, the chat still open', async () => {
    const { d, user } = await boot({ sessions: listSessions() });
    d.thread('otto', ottoThread());
    await user.click(agent('Otto'));
    const chat = await screen.findByRole('dialog', { name: /Otto/ });
    await unfoldPast(user);
    await user.click(within(toolRow('t3', chat)).getByRole('button', { name: /View the change/ }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /Changes/ })).toBeVisible());
    expect(screen.getByRole('dialog', { name: /Otto/ })).toBeVisible();
  });

  it('the session in front on the board is the one watched: its tab need not be', async () => {
    const { user } = await boot();
    await user.click(agent('Nova'));
    await screen.findByRole('dialog', { name: /Nova/ });
    await user.click(agent('Otto'));
    expect(await screen.findByRole('dialog', { name: /Otto/ })).toBeVisible();
    expect(screen.queryByRole('dialog', { name: /Nova/ })).toBeNull();
    await user.keyboard('{Escape}{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(front()).toHaveAccessibleName('Atelier');
  });

  // Since #40 the desk opens no chat: while OpenRig's requests wait it gives their number, and a click opens them.
  it("Ledge's desk is no button without a request, and opens them with one", async () => {
    await boot();
    expect(document.querySelector('.ledge-desk')!.tagName).toBe('DIV');
    cleanup();
    const onRequests = vi.fn();
    render(<LangProvider lang="fr"><LedgeDesk count={3} requests={2} paused={false} onRequests={onRequests} /></LangProvider>);
    fireEvent.click(screen.getByRole('button', { name: /^2 demandes/ }));
    expect(onRequests).toHaveBeenCalledOnce();
  });

  it('a filter shows its project alone; one that has nobody left names its folder and offers a session', async () => {
    const { d, side, user } = await boot();
    const zones = () => [...document.querySelectorAll('.board-zone')].map(z => z.getAttribute('aria-label'));
    await user.click(side.getByRole('button', { name: /^Ledge/ }));
    expect(zones()).toEqual(['Ledge']);
    d.upsert(fakeSession('doc', { name: 'Doc', cwd: '/w/docs', state: 'working' }));
    await user.click(await side.findByRole('button', { name: /^Docs/ }));
    d.remove('doc');
    expect(await screen.findByRole('heading', { name: 'No agent in Docs' })).toBeVisible();
    const empty = document.querySelector<HTMLElement>('.empty-project')!;
    expect(empty).toHaveTextContent('The project will appear as soon as a session starts in docs.');
    await user.click(within(empty).getByRole('button', { name: 'New session' }));
    expect(screen.getByRole('dialog', { name: 'New session' })).toBeVisible();
    await user.keyboard('{Escape}');
    await user.click(side.getByRole('button', { name: /^No project/ }));
    expect(zones()).toEqual(['No project']);
  });

  it('J / K walk the agents and wrap, Enter opens the chat of the chosen one', async () => {
    const { user } = await boot();
    await user.keyboard('j'); expect(agent('Otto')).toHaveFocus();
    await user.keyboard('j'); expect(agent('Nova')).toHaveFocus();
    await user.keyboard('{ArrowUp}'); expect(agent('Otto')).toHaveFocus();
    await user.keyboard('k'); expect(agent('Kit')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: /Kit/ })).toBeVisible();
  });

  it('the seats counted by the old view are forgotten at the start', async () => {
    localStorage.setItem('desktop.atelier.seats', '8');
    purgeObsolete();
    await boot();
    expect(stage()).toBeVisible();
    expect(localStorage.getItem('desktop.atelier.seats')).toBeNull();
  });
});
