import { act, render, screen, within } from '@testing-library/react';
import type { PhoneServerMessage, PhoneTask } from '@ledge/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { Home } from '../../src/agents/Home';
import { pending, session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { app } from './app-setup';
import { setup } from './setup';

afterEach(() => { localStorage.clear(); });

const ctx = (pct: number) => ({ used: pct * 1000, window: 100_000, at: '2026-10-14T10:00:00.000Z' });
const fleet = () => snapshot([
  session('nova', { name: 'Nova', tool: 'codex', project: 'ledge', branch: 'fix/term-webgl', state: 'working', context: ctx(38), doing: { tool: 'Bash', label: 'pnpm --filter desktop test term', since: '2026-10-14T10:00:00.000Z' } }),
  session('pim', { name: 'Pim', project: 'ledge', branch: 'feat/ide-shell', state: 'waiting_permission', pending: pending({ key: 'kp' }),
    helpers: [{ id: 'h1', kind: 'Explore', task: 'a', state: 'working' }, { id: 'h2', kind: 'Explore', task: 'b', state: 'working' }, { id: 'h3', kind: 'Explore', task: 'c', state: 'exited', finishedAt: '2026-10-14T10:00:00.000Z' }] }),
  session('ida', { name: 'Ida', project: 'ledge', branch: 'mockup', context: ctx(21) }),
  session('lou', { name: 'Lou', project: 'skyline', state: 'exited', exitedAt: new Date().toISOString() }),
  session('tom', { name: 'Tom', tool: 'omp', project: 'skyline', branch: 'main', context: ctx(12) }),
  session('lead', { name: 'lead', project: 'ledge', state: 'working', rig: { name: 'ledge-dev', role: 'orchestrateur' }, context: ctx(44) })
]);
const rows = (region: string) => within(screen.getByRole('region', { name: region })).getAllByRole('link');


describe('Sessions (m2-sessions.html §1)', () => {
  it('a session with a nickname reads « KB Projet 1 (Ida) », the name muted (docs/mockups/ledge-sidebar-names.html, card 2)', () => {
    const t = setup();
    t.deliver(snapshot([session('ida', { name: 'Ida', label: 'KB Projet 1', project: 'ledge' })]));
    render(<Home store={t.store} />);
    const [ida] = rows('ledge');
    expect(ida).toHaveTextContent('KB Projet 1 (Ida)');
    expect(within(ida!).getByText('(Ida)', { exact: false })).toHaveClass('text-muted');
  });
  it('groups by project then by rig, those waiting first and the ended last, each row opening its thread', () => {
    const t = setup();
    t.deliver(fleet());
    render(<Home store={t.store} />);
    expect(screen.getAllByRole('region').map(r => r.getAttribute('aria-label'))).toEqual(['ledge', 'skyline', 'Rig ledge-dev']);
    expect(rows('ledge').map(a => a.getAttribute('href'))).toEqual(['#/thread/pim', '#/thread/nova', '#/thread/ida']);
    expect(rows('skyline').map(a => a.getAttribute('href'))).toEqual(['#/thread/tom', '#/thread/lou']);
    expect(rows('Rig ledge-dev')).toHaveLength(1);
  });

  it('a row: its words, in its state\'s colour, what it does, and the sub-agents at work', () => {
    const t = setup();
    t.deliver(fleet());
    render(<Home store={t.store} />);
    const [pim, nova, ida] = rows('ledge');
    expect(pim).toHaveAttribute('data-standing', 'waiting');
    expect(within(pim!).getByText(/^Autorisation demandée/)).toHaveClass('text-primary');
    expect(within(pim!).getByLabelText('2 sous-agents au travail')).toHaveTextContent('+2');
    expect(within(nova!).getByText('Commande')).toHaveClass('text-info');
    expect(nova).not.toHaveTextContent('pnpm');
    // Every tool has its logo, OMP too.
    expect(screen.getAllByRole('region').flatMap(r => [...r.querySelectorAll('.avatar')]).every(x => x.querySelector('svg'))).toBe(true);
    expect(ida).toHaveTextContent('Disponible');
    expect(rows('skyline')[1]).toHaveTextContent(/Terminée à \d\d:\d\d/);
    // The branch, not the context's percentage.
    expect(document.body).toHaveTextContent('term-webgl');
    expect(document.body).not.toHaveTextContent('%');
  });

  it('the head: « Agents », Réglages and « Nouvelle session » on a phone; no filter', () => {
    const t = setup();
    t.deliver(fleet());
    render(<Home store={t.store} />);
    const head = within(document.querySelector('.pane-head') as HTMLElement);
    expect(head.getByRole('heading', { level: 1, name: 'Agents' })).toBeInTheDocument();
    expect(head.getAllByRole('link').map(a => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([['Réglages', '#/connection'], ['Nouvelle session', '#/new']]);
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('the banner counts the agents who wait, a rig\'s seat too, and opens the first; none when nobody waits', () => {
    const t = setup();
    t.deliver(snapshot([
      session('a', { name: 'Ada', project: 'shop' }),
      session('b', { name: 'Bo', project: 'shop', asks: { text: 'Je garde les deux colonnes ?' } }),
      session('c', { name: 'Cleo', project: 'shop', state: 'waiting_input', rig: { name: 'shop-dev', role: 'dev' } })
    ]));
    render(<Home store={t.store} />);
    expect(screen.getByRole('link', { name: '2 agents t’attendent' })).toHaveAttribute('href', '#/thread/b');
    expect(screen.getByText('Je garde les deux colonnes ?')).toHaveClass('text-attention');
    act(() => t.deliver(snapshot([session('a', { name: 'Ada' })])));
    expect(document.querySelector('[data-banner]')).toBeNull();
  });

  it('an agent whose turn is over but whose script still runs: « Script en cours », since when, and the script; never « Disponible » nor a second time', () => {
    const t = setup(), ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    t.deliver(snapshot([
      session('free', { name: 'Ada', project: 'shop', lastActivityAt: ago(1) }),
      session('run', { name: 'Bo', project: 'shop', lastActivityAt: ago(3), background: [{ id: '1', label: 'Serveur de dev', since: ago(9) }, { id: '2', label: 'Suite complète des tests', since: ago(4) }] })
    ]));
    render(<Home store={t.store} />);
    const [bo, ada] = rows('shop');
    expect(bo).toHaveAttribute('data-standing', 'working');
    expect(bo).toHaveTextContent(/^Bo, Script en cours · 4 minSuite complète des tests\+1, et 1 autre$/);
    expect(ada).toHaveTextContent('Disponible');
    act(() => t.deliver({ type: 'session.updated', session: session('run', { name: 'Bo', project: 'shop', lastActivityAt: ago(0) }) }));
    expect(rows('shop').find(r => /Bo/.test(r.textContent!))).toHaveTextContent('Disponible');
  });

  it('no session at all: the empty tab', () => {
    const t = setup();
    t.deliver(snapshot([]));
    render(<Home store={t.store} />);
    expect(screen.getByRole('heading', { name: 'Aucune session sur ce PC' })).toBeInTheDocument();
  });
});

describe('a decision whose session is no longer listed', () => {
  const task = (id: string, giver: string, over: Partial<PhoneTask> = {}): PhoneTask => ({ id, title: `Quelle base pour ${id} ?`, giver, giverName: 'Mona', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: '2026-10-14T10:00:00.000Z', updatedAt: '2026-10-14T10:00:00.000Z', ...over } as PhoneTask);
  const open = (hash: string, tasks: PhoneTask[], sessions = [session('a', { name: 'Ada' })]) => {
    const t = app('ready', { hash });
    const snap = snapshot(sessions, 'PC-Atelier', undefined, { confirm: true }) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
    act(() => { t.deliver({ ...snap, daemon: { ...snap.daemon, taskAnswer: true } }); t.deliver({ type: 'tasks', tasks }); });
    return t;
  };

  it('stays first on the home, out of any project, counted in the banner and the badge; it opens where it is answered', () => {
    open('#/sessions', [task('le panier', 'gone')]);
    const row = screen.getByRole('link', { name: /Mona/ });
    expect(row).toHaveAttribute('href', '#/thread/gone');
    expect(row).toHaveAttribute('data-standing', 'waiting');
    expect(row.closest('section')).toBeNull();
    expect(within(row).getByText('Quelle base pour le panier ?')).toHaveClass('text-attention');
    expect(screen.getByRole('link', { name: '1 agent t’attend' })).toHaveAttribute('href', '#/thread/gone');
    expect(screen.getByRole('link', { name: 'Agents, 1 en attente de toi' })).toBeInTheDocument();
  });

  it('a role\'s proposal and one about the notes too; several from one session make one row; no agent at all still shows it', () => {
    open('#/sessions', [
      task('un', 'gone'), task('deux', 'gone', { at: '2026-10-14T11:00:00.000Z' }),
      task('role', 'left', { giverName: 'Rita', role: { target: { kind: 'role', id: 'dev' }, why: 'x' } as never })
    ], []);
    expect(document.querySelectorAll('.agent-row')).toHaveLength(2);
    expect(screen.getByText('Quelle base pour un ?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2 agents t’attendent' })).toBeInTheDocument();
  });

  it('its screen says whose it is and takes the answer, though the session is gone', () => {
    open('#/thread/gone', [task('le panier', 'gone')]);
    expect(screen.getByText('Cette session n’existe plus sur le PC.')).toBeInTheDocument();
    const foot = screen.getByRole('contentinfo', { name: 'Décision' });
    expect(within(foot).getByText('Mona')).toBeInTheDocument();
    expect(within(foot).getByText('Quelle base pour le panier ?')).toBeInTheDocument();
  });

  it('once answered, it leaves the home and its count', () => {
    const t = open('#/sessions', [task('le panier', 'gone')]);
    act(() => t.deliver({ type: 'task.updated', task: task('le panier', 'gone', { state: 'done' }) }));
    expect(screen.queryByText(/Mona/)).toBeNull();
    expect(document.querySelector('[data-banner]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Agents' })).toBeInTheDocument();
  });
});
