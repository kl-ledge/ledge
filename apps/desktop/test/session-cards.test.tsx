import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { DaemonClient, FleetRoutine } from '@ledge/fleet';
import { createMockDaemon, fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { Routine, ThreadItem } from '@ledge/protocol';
import { TEXT, wrapped } from '@ledge/ui/test/chatCards';
import { App } from '../src/App';
import { createDesktopFleet } from '../src/fleet/useFleet';
import type { ShownPr } from '../src/forge/useForge';
import { loadIde } from '../src/ide/lazy';
import { groupedJobs, cardsOf } from '../src/session/arrivals';
import { cardTab } from '../src/session/cardTab';
import { exchanges } from '../src/session/exchanges';
import { loadWorkspace } from '../src/session/lazy';
import { Thread } from '../src/session/Thread';
import { LangProvider } from '../src/i18n/lang';
import { listSessions, PROJECTS, seedAtelier, type MockDaemon } from './helpers';

const daemons: MockDaemon[] = [];
afterEach(async () => { cleanup(); localStorage.clear(); for (const d of daemons.splice(0)) await d.close(); });
const at = (s: number) => new Date(Date.now() - 600_000 + s * 1000).toISOString();
const prompt = (turn: number, text: string, more: object = {}): ThreadItem => ({ kind: 'prompt', id: `p${turn}`, at: at(turn), turn, text, ...more });
const reply = (turn: number, text: string): ThreadItem => ({ kind: 'reply', id: `a${turn}`, at: at(turn + 0.5), turn, text });

const ROUTINE: Routine = { id: 'rabcdef', name: 'menu-cantine', target: { name: 'Otto', cwd: '/w/ledge', tool: 'claude' }, schedule: { kind: 'recurring', times: ['08:00'], days: ['mon'] }, prompt: 'Lis.', catchUp: 'once', state: 'enabled', createdBy: { kind: 'user' }, createdAt: at(0) };

async function openOtto(items: ThreadItem[], lang: 'fr' | 'en' = 'fr') {
  await Promise.all([loadWorkspace(), loadIde()]);
  seedAtelier();
  localStorage.setItem('desktop.lang', lang);
  localStorage.setItem('desktop.overview', JSON.stringify({ view: 'list', helpers: true, paused: false }));
  const d = await createMockDaemon(); daemons.push(d);
  d.machines([{ id: 'local', label: 'Local' }]); d.projects(PROJECTS);
  for (const s of listSessions()) d.upsert(s);
  d.thread('otto', items);
  render(<App client={createDesktopFleet({ url: d.url, WebSocketImpl: WebSocket })} />);
  const user = userEvent.setup();
  const side = within(await screen.findByRole('complementary', { name: lang === 'fr' ? 'Barre latérale' : 'Sidebar' }));
  await user.click(await within(await side.findByRole('tree')).findByRole('button', { name: /^Otto/ }, { timeout: 5000 }));
  await waitFor(() => expect(document.querySelector('.cw-turn')).not.toBeNull());
  return { d, user, thread: document.querySelector<HTMLElement>('.cw')! };
}

describe('what arrives in a chat (docs/mockups/chat-cards)', () => {
  it('no case shows a tag, a command for the agent, or its raw text; wrapped as a paste or not', async () => {
    const all = Object.values(TEXT);
    const { thread } = await openOtto(all.map((text, i) => prompt(i + 1, i % 2 ? wrapped(text) : text)).flatMap((p, i) => [p, reply(i + 1, 'Vu.')]));
    expect(thread.querySelectorAll('.cc-card, .cc-line, .message-card, .cc-own')).toHaveLength(all.length);
    expect(thread.querySelector('.pa-block')).toBeNull();
    expect(thread.textContent).not.toMatch(/<\/?(ledge|task|pasted)|ledge (task|pr|handover)|SendMessage|undefined/);
  });

  it('what the person quoted or sent from Ledge stays their text, tags included', async () => {
    const { thread } = await openOtto([prompt(1, `Pourquoi ? ${TEXT.taskIn}`), prompt(2, TEXT.routineOn, { typed: 'person' })]);
    expect(thread.querySelectorAll('.cw-bubble')).toHaveLength(2);
    expect(thread.querySelector('.cc-card')).toBeNull();
    expect(thread).toHaveTextContent('<ledge-routine name="menu-cantine"');
  });

  it('a card opens its routine, by the keyboard too; a deleted one opens nothing', async () => {
    const { d, user, thread } = await openOtto([prompt(1, TEXT.routineOn)]);
    const card = thread.querySelector<HTMLElement>('.cc-card')!;
    expect(card).toHaveTextContent('Tu as activé la routinemenu-cantine');
    expect(within(card).getAllByRole('listitem').map(x => x.textContent)).toEqual(['07:30', '11:15', '17:45']);
    expect(within(card).queryByRole('button')).toBeNull();
    act(() => d.push({ type: 'routine.listed', rid: 'x', routines: [ROUTINE] }));
    const open = await within(card).findByRole('button', { name: 'Tu as activé la routine menu-cantine. Ouvrir la routine' });
    open.focus(); await user.keyboard('{Enter}');
    await waitFor(() => expect(document.querySelector('[role="tab"][aria-selected="true"]')).toHaveTextContent('menu-cantine'));
  });

  it('a finished task: its start, the whole of it on demand, its owner\'s chat on a click', async () => {
    const { d, user, thread } = await openOtto([prompt(1, TEXT.taskDone)]);
    const card = thread.querySelector<HTMLElement>('.cc-card')!;
    expect(within(card).queryByRole('button', { name: 'Lire tout le résultat' })).toBeNull();
    act(() => d.push({ type: 'task.updated', task: { id: 't0000a1', title: 'Ranger les recettes', giver: 'otto', giverName: 'Otto', owner: 'nova', ownerName: 'Nova', state: 'done', at: at(0), updatedAt: at(0), log: [], result: 'Tout, jusqu’à **la fin**.' } }));
    const more = await within(card).findByRole('button', { name: 'Lire tout le résultat' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(within(card).getByText('la fin')).toBeVisible();
    expect(document.querySelector('.session-page')).toHaveAttribute('data-session', 'local:otto');
    expect(within(card).getByRole('button', { name: /Ouvrir le chat de Nova$/ })).toBeVisible();
    await user.click(within(card).getByText('la fin'));
    await waitFor(() => expect(document.querySelector('.session-page')).toHaveAttribute('data-session', 'local:nova'));
  });

  it('a line unfolds by the keyboard; one without a detail is no button', async () => {
    const { user, thread } = await openOtto([prompt(1, TEXT.routineRun), prompt(2, TEXT.limit)]);
    const line = within(thread).getByRole('button', { name: /^Routine menu-cantine de 11:15/ });
    expect(within(thread).getByText(/Recopie le menu/)).not.toBeVisible();
    line.focus(); await user.keyboard('{Enter}');
    expect(line).toHaveAttribute('aria-expanded', 'true');
    expect(within(thread).getByText(/Recopie le menu/)).toBeVisible();
    expect(within(thread).getByText(/Limite d’usage/).closest('button')).toBeNull();
  });

  it('a wrapped message joins its conversation, under its sender’s name', async () => {
    const { user, thread } = await openOtto([prompt(1, wrapped(TEXT.messageToSeveral))]);
    const card = thread.querySelector<HTMLElement>('.message-card')!;
    expect(card).toHaveTextContent('Nova à Otto, Iris et Kai · voir son fil · suivre la conversation');
    expect(card.querySelector('.message-body')).toHaveTextContent(/^La salle verte/);
    await user.click(within(card).getByRole('button', { name: 'voir son fil' }));
    await waitFor(() => expect(document.querySelector('.session-page')).toHaveAttribute('data-session', 'local:nova'));
  });

  it('a message beside a task or an image keeps its side and its sender’s name', async () => {
    const { thread } = await openOtto([prompt(1, `${TEXT.message} ${TEXT.taskIn}`), reply(1, 'Vu.'),
      prompt(2, TEXT.message, { images: [{ id: 'a'.repeat(64), mime: 'image/png', width: 40, height: 30, bytes: 10, preview: false }] }), reply(2, 'Vu.')]);
    const cards = [...thread.querySelectorAll('.message-card.received')];
    expect(cards.map(c => c.querySelector('.message-route')!.textContent)).toEqual([expect.stringContaining('Bix'), expect.stringContaining('Bix')]);
    expect(thread.querySelector('.cc-own')).toBeNull();
    expect(thread.querySelector('.cc-card')).not.toBeNull();
  });
  it('in English too', async () => {
    const { thread } = await openOtto([prompt(1, TEXT.routineOn), prompt(2, TEXT.jobFailed)], 'en');
    expect(thread).toHaveTextContent('You turned on the routine');
    expect(thread).toHaveTextContent('Every day');
    expect(thread).toHaveTextContent('Export du catalogue: failed (code 1)');
  });
});

describe('commands that end well in a row', () => {
  const names = (items: ThreadItem[], unread: string | null = null) => groupedJobs(exchanges(items), unread).map(x => cardsOf(x)?.map(c => (c.type === 'jobs' ? c.names.length : c.type)));
  it('join, until something is said, fails, or is new', () => {
    expect(names([prompt(1, TEXT.jobDone), prompt(2, wrapped(TEXT.jobDone)), prompt(3, TEXT.jobDone), reply(3, 'Vu.')])).toEqual([[3]]);
    expect(names([prompt(1, TEXT.jobDone), reply(1, 'Vu.'), prompt(2, TEXT.jobDone)])).toEqual([['job'], ['job']]);
    expect(names([prompt(1, TEXT.jobDone), prompt(2, TEXT.jobFailed), prompt(3, TEXT.jobDone)])).toEqual([['job'], ['job'], ['job']]);
    expect(names([prompt(1, TEXT.jobDone), prompt(2, TEXT.jobDone), prompt(3, TEXT.jobDone)], 'p2')).toEqual([['job'], [2]]);
    expect(names([prompt(1, TEXT.jobDone), prompt(2, 'Et alors ?')])).toEqual([['job'], undefined]);
  });
});

describe('unread commands joined as one line', () => {
  it('start at « Nouveau », and what the agent did since is unfolded', () => {
    const items: ThreadItem[] = [prompt(1, 'Lance'), reply(1, 'Oui.'), prompt(2, TEXT.jobDone), prompt(3, TEXT.jobDone),
      { kind: 'tool', id: 't3', at: at(3), turn: 3, tool: 'Read', label: '/w/ledge/a.ts', status: 'success', files: [] }, reply(3, 'Vu.'), prompt(4, 'Merci'), reply(4, 'De rien.')];
    const client = { send: () => {}, onMessage: () => () => {}, onStatus: () => () => {}, status: () => 'open', fleet: { machines: () => [], subscribe: () => () => {}, contextNear: () => 0.8, tasks: () => [], onTasks: () => () => {} } } as unknown as DaemonClient;
    const draw = (unread: string | null) => <LangProvider lang="fr"><Thread client={client} session={fakeSession('otto', { name: 'Otto', cwd: '/w/ledge', state: 'idle' })} helper={null} items={items} xs={exchanges(items)} now={Date.now()} unread={unread} since=""
      dispatch={() => {}} flash={null} onChange={() => {}} onDocument={() => {}} planOpen={null} onPlan={() => {}} convOpen={null} onTerminal={() => {}} /></LangProvider>;
    const { rerender } = render(draw(null));
    expect(screen.queryByRole('separator')).toBeNull();
    expect(document.querySelectorAll('.cw-work')).toHaveLength(1);
    rerender(draw('p2'));
    expect(screen.getByRole('separator').nextElementSibling).toHaveTextContent('2 commandes');
    expect(document.querySelectorAll('.cw-work')).toHaveLength(0);
  });
});

describe('what a card opens', () => {
  const s = { id: 'local:otto', machineId: 'local' };
  const r = (id: string, name: string, machineId = 'local') => ({ id, name, machineId }) as FleetRoutine;
  const pr = (id: string, ref: string, sessions: string[] = []) => ({ id, ref, sessions, url: `https://git.example.test/${id}` }) as ShownPr;
  it('the routine of that name on the thread’s machine, when there is exactly one', () => {
    expect(cardTab({ kind: 'routine', name: 'a' }, s, [r('r1', 'a', 'vm'), r('r2', 'a')], [])).toEqual({ kind: 'routine', ref: 'local:r2' });
    expect(cardTab({ kind: 'routine', name: 'a' }, s, [r('r1', 'a', 'vm')], [])).toBeNull();
    expect(cardTab({ kind: 'routine', name: 'a' }, s, [r('r1', 'a'), r('r2', 'a')], [])).toBeNull();
  });
  it('the request by its address, else the session’s own of that number, else the only one', () => {
    const prs = [pr('x#12', '#12'), pr('y#12', '#12', ['local:otto']), pr('z!7', '!7')];
    expect(cardTab({ kind: 'pr', ref: '#12' }, s, [], prs)?.ref).toBe('y#12');
    expect(cardTab({ kind: 'pr', ref: '#12', url: 'https://git.example.test/x#12' }, s, [], prs)?.ref).toBe('x#12');
    expect(cardTab({ kind: 'pr', ref: '!7' }, s, [], prs)?.ref).toBe('z!7');
    expect(cardTab({ kind: 'pr', ref: '#7' }, s, [], prs)).toBeNull();
    expect(cardTab({ kind: 'pr', ref: '#12' }, { ...s, id: 'local:nova' }, [], prs)).toBeNull();
  });
});
