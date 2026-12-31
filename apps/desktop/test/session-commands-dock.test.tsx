import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import type { BackgroundCommand, Helper, Session, ThreadItem } from '@ledge/protocol';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import { boot, PROJECTS } from './helpers';

// The « Commandes » tray above the reply field (docs/mockups/ledge-shell-dock.md, approved 2026-12-31, all (a)).
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();

async function openWith(sessionPatch: Partial<Session>, items: ThreadItem[], lang: 'fr' | 'en' = 'fr') {
  if (lang === 'fr') localStorage.setItem('desktop.lang', 'fr');
  const session = fakeSession('otto', { name: 'Otto', cwd: '/w/atlas', tool: 'claude', state: 'working', ...sessionPatch });
  const env = await boot({ projects: PROJECTS, sessions: [session], list: true, ...(lang === 'fr' ? { lang: 'fr' } : {}) });
  env.d.thread('otto', items);
  await env.user.click(env.side.getByRole('button', { name: /^Otto/ }));
  await waitFor(() => expect(document.querySelector('.session-page')?.getAttribute('data-session')).toMatch(/otto/));
  return { ...env, session };
}

const cmdDock = () => document.querySelector<HTMLElement>('.cmd-dock');
const saDock = () => document.querySelector<HTMLElement>('.sa-dock:not(.cmd-dock)');
const items: ThreadItem[] = [{ kind: 'prompt', id: 'p1', at: ago(2400), turn: 1, text: 'Surveille les PR.' }];
const watch: BackgroundCommand = { id: 'toolu_watch', label: 'Surveiller les PR et la branche front', since: ago(38 * 60) };
const e2e: BackgroundCommand = { id: 'toolu_e2e', label: 'Lancer la suite e2e du lot 13', since: ago(6 * 60 + 20) };

afterEach(() => { cleanup(); localStorage.clear(); });

describe('the « Commandes » tray', () => {
  it('lists the background commands oldest first, with their time, a tooltip, and no action on a click', async () => {
    const { user } = await openWith({ state: 'idle', background: [watch, e2e] }, items);
    await waitFor(() => expect(cmdDock()).not.toBeNull());
    const dock = cmdDock()!;
    expect(dock).toHaveAttribute('role', 'region');
    expect(dock).toHaveAccessibleName('Commandes en arrière-plan');
    expect(dock.querySelector('.sa-head')).toHaveTextContent('Commandes');
    expect(dock.querySelector('.sa-pill')).toHaveTextContent('2 en arrière-plan');
    const rows = [...dock.querySelectorAll<HTMLElement>('.sa-row')];
    expect(rows.map(r => r.querySelector('.sa-row-act')?.textContent)).toEqual([watch.label, e2e.label]);
    expect(rows[0]!.querySelector('.sa-row-time')).toHaveTextContent('38 min');
    const at = new Date(watch.since).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    expect(rows[0]).toHaveAttribute('title', `${watch.label} · lancée à ${at}`);
    // A row is not a button: a click does nothing.
    expect(rows[0]!.tagName).not.toBe('BUTTON');
    await user.click(rows[0]!);
    expect(cmdDock()).not.toBeNull();
    // Docked on the field, as the subagents' tray.
    expect(dock.closest('.session-reply')).not.toBeNull();
    expect(dock).not.toHaveClass('detached');
  });

  it('folds to one line with the labels after a « · », and unfolds', async () => {
    const { user } = await openWith({ state: 'idle', background: [watch, e2e] }, items);
    await waitFor(() => expect(cmdDock()).not.toBeNull());
    const head = cmdDock()!.querySelector<HTMLButtonElement>('.sa-head')!;
    await user.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    expect(cmdDock()!.querySelector('.sa-list')).toBeNull();
    expect(head).toHaveTextContent(`· ${watch.label}, ${e2e.label}`);
    await user.click(head);
    expect(cmdDock()!.querySelector('.sa-list')).not.toBeNull();
  });

  it('shows while the agent works, a row leaves when its command ends, and the tray with the last one', async () => {
    const { d, session } = await openWith({ state: 'working', background: [watch, e2e] }, items);
    await waitFor(() => expect(cmdDock()?.querySelectorAll('.sa-row')).toHaveLength(2));
    d.upsert({ ...session, background: [e2e] });
    await waitFor(() => expect(cmdDock()?.querySelectorAll('.sa-row')).toHaveLength(1));
    expect(cmdDock()!.querySelector('.sa-pill')).toHaveTextContent('1 en arrière-plan');
    d.upsert({ ...session, background: undefined });
    await waitFor(() => expect(cmdDock()).toBeNull());
  });

  it('stacks on top of the subagents tray, each folding on its own', async () => {
    const helpers: Helper[] = [{ id: 'h1', kind: 'Explore', task: 'Chercher les appels', state: 'working' }];
    const withHelper: ThreadItem[] = [...items, { kind: 'helper', id: 'h1', at: ago(30), turn: 1, task: 'Chercher les appels', agentType: 'Explore', state: 'working' }];
    const { user } = await openWith({ state: 'working', helpers, background: [watch] }, withHelper);
    await waitFor(() => expect(cmdDock()).not.toBeNull());
    expect(saDock()).not.toBeNull();
    expect(cmdDock()).toHaveClass('stacked');
    // « Commandes » on top, « Sous-agents » against the field.
    expect(cmdDock()!.compareDocumentPosition(saDock()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cmdDock()!.nextElementSibling).toBe(saDock());
    await user.click(cmdDock()!.querySelector('.sa-head')!);
    expect(cmdDock()!.querySelector('.sa-list')).toBeNull();
    expect(saDock()!.querySelector('.sa-list')).not.toBeNull();
  });

  it('is not stacked alone, and not there for a session with no background command', async () => {
    await openWith({ state: 'working', background: [watch] }, items);
    await waitFor(() => expect(cmdDock()).not.toBeNull());
    expect(cmdDock()).not.toHaveClass('stacked');
    cleanup(); localStorage.clear();
    await openWith({ state: 'idle' }, items);
    expect(cmdDock()).toBeNull();
  });

  it('speaks English', async () => {
    await openWith({ state: 'idle', background: [watch] }, items, 'en');
    await waitFor(() => expect(cmdDock()).not.toBeNull());
    expect(cmdDock()).toHaveAccessibleName('Background commands');
    expect(cmdDock()!.querySelector('.sa-head')).toHaveTextContent('Commands');
    expect(cmdDock()!.querySelector('.sa-pill')).toHaveTextContent('1 in the background');
    const at = new Date(watch.since).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    expect(cmdDock()!.querySelector('.sa-row')).toHaveAttribute('title', `${watch.label} · running since ${at}`);
  });
});

describe('the thread\'s foot: a running command\'s description (question 4, (a))', () => {
  const run = (patch: Partial<Extract<ThreadItem, { kind: 'tool' }>>): ThreadItem[] => [
    ...items,
    { kind: 'tool', id: 'toolu_fg', at: ago(14), turn: 1, tool: 'Bash', label: 'git log --oneline origin/main..HEAD | head -20', status: 'running', files: [], ...patch } as ThreadItem
  ];
  const foot = () => document.querySelector<HTMLElement>('.cw-foot');

  it('shows the description Claude Code gave the command', async () => {
    await openWith({ state: 'working' }, run({ description: 'Voir ce qui a changé' }));
    await waitFor(() => expect(foot()).not.toBeNull());
    expect(foot()!.querySelector('code')).toHaveTextContent(/^Voir ce qui a changé$/);
    expect(foot()).toHaveTextContent('Commande');
  });

  it('cuts a long description as a command, and keeps its first line', async () => {
    await openWith({ state: 'working' }, run({ description: 'Voir ce qui a changé depuis le dernier passage sur la branche\nsecond line' }));
    await waitFor(() => expect(foot()).not.toBeNull());
    expect(foot()!.querySelector('code')!.textContent).toBe('Voir ce qui a changé depuis le dernier…');
  });

  it('shows the command when there is no description (Codex, Cursor, Antigravity, an older daemon)', async () => {
    await openWith({ state: 'working' }, run({}));
    await waitFor(() => expect(foot()).not.toBeNull());
    expect(foot()!.querySelector('code')!.textContent).toMatch(/^git log --oneline/);
  });
});
