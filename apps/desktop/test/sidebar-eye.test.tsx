import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import { boot, closeDaemons, PROJECTS, TWO_PROJECTS } from './helpers';

beforeEach(() => localStorage.clear());
afterEach(async () => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); await closeDaemons(); });

/** docs/mockups/ledge-projects-eye.html: the projects with a live agent, or every project; the View menu holds the switch
 *  (docs/mockups/sidebar-projets/index.html, A). */
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const PIM = fakeSession('pim', { name: 'Pim', cwd: '/w/ledge', state: 'working', lastActivityAt: ago(7), topic: 'Clarifier le menu' });
const MAX = fakeSession('max', { name: 'Max', cwd: '/w/ledge', state: 'idle', lastActivityAt: ago(12), topic: 'Relire la maquette' });
const REX = fakeSession('rex', { name: 'Rex', cwd: '/w/ledge', state: 'exited', lastActivityAt: ago(120), topic: 'Corriger l’alignement' });
const ZOE = fakeSession('zoe', { name: 'Zoe', cwd: '/w/pay', state: 'idle', lastActivityAt: ago(60), topic: 'Regarder l’umbrella' });
const projectsBox = (side: ReturnType<typeof within>) => within(side.getByRole('region', { name: 'Projects' }));
const heads = () => [...document.querySelectorAll('.st-tree .st-project .st-main strong')].map(e => e.textContent);

type User = Awaited<ReturnType<typeof boot>>['user'];
const view = (box: ReturnType<typeof within>) => box.getByRole('button', { name: 'View options' });
/** « Hide what is finished » in the View menu: whether it is on, then the menu closed as it was found. */
async function hides(box: ReturnType<typeof within>, user: User): Promise<string | null> {
  await user.click(view(box));
  const on = screen.getByRole('menuitemcheckbox', { name: 'Hide what is finished' }).getAttribute('aria-checked');
  await user.keyboard('{Escape}');
  return on;
}
async function toggleHide(box: ReturnType<typeof within>, user: User): Promise<void> {
  await user.click(view(box));
  await user.click(screen.getByRole('menuitemcheckbox', { name: 'Hide what is finished' }));
}

describe('« Hide what is finished »', () => {
  it('pressed: the projects with a live agent (an idle one counts), their ended sessions folded; the eye releases it', async () => {
    const { side, user } = await boot({ projects: PROJECTS, sessions: [PIM, MAX, REX, ZOE] });
    const box = projectsBox(side);
    await user.click(view(box));
    const item = screen.getByRole('menuitemcheckbox', { name: 'Hide what is finished' });
    expect(item).toHaveAttribute('aria-checked', 'true');
    // The menu gives the number of projects it keeps out, no row of the list does.
    expect(item).toHaveTextContent('Finished, and 1 project with no live agent');
    await user.keyboard('{Escape}');
    // Docs has no session: out. Ledge's idle Max shows; only the ended Rex folds.
    expect(heads()).toEqual(['Ledge', 'Payment Service Platform Migration Europe']);
    expect(box.getByRole('button', { name: /^Max/ })).toBeVisible();
    expect(box.queryByRole('button', { name: /^Rex/ })).toBeNull();
    expect(box.getByRole('button', { name: '1 finished' })).toBeVisible();
    expect(box.queryByRole('button', { name: /with no live agent/ })).toBeNull();
    await toggleHide(box, user);
    // Released: every project, the empty one with no chevron, every session open, the ended ones counted on their project.
    expect(await hides(box, user)).toBe('false');
    expect(heads()).toEqual(['Ledge', 'Payment Service Platform Migration Europe', 'Docs']);
    expect(box.getByRole('button', { name: /^Rex/ })).toBeVisible();
    expect(box.queryByRole('button', { name: /with no live agent/ })).toBeNull();
    expect(document.querySelector('.st-tree .st-project:last-of-type .st-turn')).toBeNull();
  });

  it('a project leaves when its last live agent ends or is archived, and comes back with a live one', async () => {
    const { d, side } = await boot({ projects: PROJECTS, sessions: [PIM, ZOE] });
    const box = projectsBox(side);
    await waitFor(() => expect(heads()).toEqual(['Ledge', 'Payment Service Platform Migration Europe']));
    d.upsert({ ...ZOE, state: 'exited', exitedAt: ago(0) });
    await waitFor(() => expect(heads()).toEqual(['Ledge']));
    d.upsert({ ...ZOE, state: 'working' });
    await waitFor(() => expect(heads()).toEqual(['Ledge', 'Payment Service Platform Migration Europe']));
    d.upsert({ ...ZOE, archivedAt: ago(0) });
    await waitFor(() => expect(heads()).toEqual(['Ledge']));
  });

  it('nobody live: « No live agent. », whose button shows every project; H presses the eye again', async () => {
    const { d, side, user } = await boot({ projects: PROJECTS, sessions: [PIM, REX] });
    const box = projectsBox(side);
    d.upsert({ ...PIM, state: 'exited', exitedAt: ago(0) });
    const empty = await waitFor(() => { const el = box.getByRole('status'); expect(el).toHaveTextContent('No live agent.'); return el; });
    expect(empty).toHaveClass('st-empty');
    expect(empty).toHaveTextContent('No live agent.No project has an agent running. H shows every project.Show every project');
    // The header keeps its menu.
    expect(await hides(box, user)).toBe('true');
    await user.click(within(empty).getByRole('button', { name: 'Show every project' }));
    expect(await hides(box, user)).toBe('false');
    expect(heads()).toEqual(['Ledge', 'Payment Service Platform Migration Europe', 'Docs']);
    // H from the box's button, or from the eye, releases it too: that state has no tree to take the key (review).
    await toggleHide(box, user);
    expect(await hides(box, user)).toBe('true');
    within(box.getByRole('status')).getByRole('button', { name: 'Show every project' }).focus();
    await user.keyboard('h');
    expect(await hides(box, user)).toBe('false');
    view(box).focus();
    await user.keyboard('h');
    expect(await hides(box, user)).toBe('true');
    await user.keyboard('h');
    expect(await hides(box, user)).toBe('false');
    // H in the tree presses it again.
    box.getByRole('button', { name: /^Ledge/ }).focus();
    await user.keyboard('h');
    expect(await hides(box, user)).toBe('true');
    expect(box.getByRole('status')).toHaveTextContent('No live agent.');
  });

  it('projects but no session: the box says so, « New session » above it; released, every project', async () => {
    const { side, user } = await boot({ projects: TWO_PROJECTS, sessions: [] });
    const box = projectsBox(side);
    // The projects come after the snapshot: the header is whole once they are in.
    await box.findByRole('button', { name: 'View options' });
    expect(box.getByRole('status')).toHaveTextContent(/^No session yet\.A session runs an agent in a folder or a project\.$/);
    expect(box.getByRole('button', { name: 'New session' })).toBeVisible();
    view(box).focus();
    await user.keyboard('h');
    expect(heads()).toEqual(['Ledge', 'Payment Service Platform Migration Europe']);
    expect(document.querySelectorAll('.st-tree .st-project .st-turn')).toHaveLength(0);
    expect(box.queryByRole('status')).toBeNull();
    await toggleHide(box, user);
    expect(box.getByRole('status')).toBeVisible();
  });

  it('its texts in French and English', async () => {
    const { fr } = await import('../src/i18n/fr');
    const { en } = await import('../src/i18n/en');
    expect([fr.side.view.hideDone, fr.side.view.hides(0), fr.side.view.hides(1), fr.side.view.hides(3), fr.side.empty.noActive, fr.side.empty.noActiveBody, fr.side.empty.showAll]).toEqual([
      'Masquer ce qui est fini', 'Les sessions terminées', 'Terminées, et 1 projet sans agent actif', 'Terminées, et 3 projets sans agent actif', 'Aucun agent actif.',
      'Aucun projet n’a d’agent en marche. H affiche tous les projets.', 'Afficher tous les projets'
    ]);
    expect([en.side.view.hideDone, en.side.view.hides(0), en.side.view.hides(1), en.side.view.hides(3), en.side.empty.noActive, en.side.empty.noActiveBody, en.side.empty.showAll]).toEqual([
      'Hide what is finished', 'Finished sessions', 'Finished, and 1 project with no live agent', 'Finished, and 3 projects with no live agent', 'No live agent.',
      'No project has an agent running. H shows every project.', 'Show every project'
    ]);
  });
});
