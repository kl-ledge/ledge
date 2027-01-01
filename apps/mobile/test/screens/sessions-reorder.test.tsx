import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { PhoneProject, PhoneServerMessage } from '@ledge/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionGroups } from '../../src/model/sessions';
import { LONG_PRESS_MS } from '../../src/screens/longPress';
import { Home } from '../../src/agents/Home';
import { pending, session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { groupOf } from '../../src/screens/SessionMore';
import { setup } from './setup';

// Issue #16 on the phone (docs/mockups/ledge-reorder.html, cards 6 and 7, design-ux d49d1c6e and effaa3f5): the PC's kept order
// replaces the order by state inside a project; a long press then a drag moves a row (e2e), a long press without moving opens the
// actions with Monter / Descendre; a project's heading does the same.
afterEach(() => { localStorage.clear(); vi.useRealTimers(); });

const PROJECTS: PhoneProject[] = [{ id: 'ledge', name: 'ledge', color: 'blue' }, { id: 'skyline', name: 'skyline', color: 'green' }];
const at = (min: number) => new Date(Date.UTC(2026, 10, 26, 9, min)).toISOString();
/** The same, nobody waiting nor at work: one state, so the kept order alone ranks them. */
const calm = (order: Record<string, string[]> = {}): PhoneServerMessage => {
  const f = fleet(order) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  return { ...f, sessions: f.sessions.map(({ pending: _, ...s }) => ({ ...s, state: 'idle' as const })) };
};
const fleet = (order: Record<string, string[]> = {}, caps = true): PhoneServerMessage => {
  const base = snapshot([
    session('pim', { name: 'Pim', project: 'ledge', projectId: 'ledge', state: 'waiting_permission', pending: pending({ key: 'kp' }), startedAt: at(1) }),
    session('ida', { name: 'Ida', project: 'ledge', projectId: 'ledge', startedAt: at(2) }),
    session('nova', { name: 'Nova', project: 'ledge', projectId: 'ledge', state: 'working', startedAt: at(3) }),
    session('echo', { name: 'Echo', project: 'skyline', projectId: 'skyline', startedAt: at(4) })
  ]);
  return { ...base, daemon: { version: '0.70.0', name: 'PC', atelier: true, projectEdit: true, ...(caps ? { sessionOrder: true } : {}) }, projects: PROJECTS, sessionOrder: order } as PhoneServerMessage;
};
const rows = (region: string) => within(screen.getByRole('region', { name: region })).getAllByRole('link').map(a => a.getAttribute('href')!.replace('#/thread/', ''));
const longPress = (el: Element) => {
  fireEvent.pointerDown(el, { button: 0, clientX: 10, clientY: 10 });
  act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
  fireEvent.pointerUp(window, { clientX: 10, clientY: 10 });
};
const result = (t: ReturnType<typeof setup>, type: string, status: 'applied' | 'rejected' | 'failed', reason?: string) =>
  act(() => t.deliver({ type: 'operation.result', op: (t.of(type as never).at(-1) as unknown as { op: string }).op, status, ...(reason ? { reason } : {}) } as PhoneServerMessage));

describe('the kept order (card 7)', () => {
  it('a project group follows the PC\'s order, not the state; a session never listed comes last; rigs as before', () => {
    const kept = { projects: PROJECTS, order: { ledge: ['nova', 'ida'] } };
    const s = (fleet() as unknown as { sessions: Parameters<typeof sessionGroups>[0] }).sessions;
    expect(sessionGroups(s, kept).map(g => [g.name, g.sessions.map(x => x.id)])).toEqual([['ledge', ['nova', 'ida', 'pim']], ['skyline', ['echo']]]);
    // Without a kept order (an older PC), those waiting first, as before.
    expect(sessionGroups(s).find(g => g.name === 'ledge')!.sessions.map(x => x.id)).toEqual(['pim', 'nova', 'ida']);
  });

  it('the home shows that order inside a state; a PC without it keeps the order by state', () => {
    const t = setup();
    t.deliver(calm({ ledge: ['ida', 'nova', 'pim'] }));
    const view = render(<Home store={t.store} />);
    expect(rows('ledge')).toEqual(['ida', 'nova', 'pim']);
    view.unmount();
    const old = setup();
    old.deliver(fleet({ ledge: ['ida', 'nova', 'pim'] }, false));
    render(<Home store={old.store} />);
    expect(rows('ledge')).toEqual(['pim', 'nova', 'ida']);
  });
});

describe('a project\'s worktrees', () => {
  const PC: PhoneProject[] = [{ id: 'atelier', name: 'Atelier de fleurs', color: 'blue' }, { id: 'skyline', name: 'skyline', color: 'green' }];
  // `project` is the folder's name: each worktree has its own.
  const trees = (projects: PhoneProject[], caps = {}) => ({
    ...snapshot([
      session('otto', { name: 'Otto', project: 'fleurs', projectId: 'atelier', branch: 'main', startedAt: at(1) }),
      session('pim', { name: 'Pim', project: 'panier', projectId: 'atelier', branch: 'feat/panier', startedAt: at(2) }),
      session('ida', { name: 'Ida', project: 'panier-tests', projectId: 'atelier', branch: 'feat/panier-tests', startedAt: at(3) }),
      session('bix', { name: 'Bix', project: 'notes', startedAt: at(4) }), session('lu', { name: 'Lu', project: 'brouillon', startedAt: at(5) })
    ].map(s => ({ ...s, ...(projects.length ? {} : { projectId: undefined }) }))),
    daemon: { version: '0.99.0', name: 'PC', ...caps }, projects
  } as PhoneServerMessage);
  const names = () => screen.getAllByRole('region').map(r => r.getAttribute('aria-label'));

  it.each([{ atelier: true }, { atelier: true, sessionOrder: true }])('are under the one project, by its own name; the rest under « Sans projet »: %o', caps => {
    const t = setup();
    t.deliver(trees(PC, caps));
    render(<Home store={t.store} />);
    expect(names()).toEqual(['Atelier de fleurs', 'Sans projet']);
    expect(rows('Atelier de fleurs')).toEqual(['otto', 'pim', 'ida']);
    expect(rows('Sans projet')).toEqual(['bix', 'lu']);
    // Each says its branch, by its last word; out of Git, nothing.
    expect(screen.getByTitle('feat/panier-tests')).toHaveTextContent(/^panier-tests$/);
    expect(screen.getByRole('link', { name: /Bix/ })).not.toHaveTextContent('Branche');
  });

  it('a PC that does not send its projects: by folder, as before', () => {
    const t = setup();
    t.deliver(trees([]));
    render(<Home store={t.store} />);
    expect(names()).toEqual(['fleurs', 'panier', 'panier-tests', 'notes', 'brouillon']);
  });

  it('« Écrire au groupe » writes to the whole project, and says its name', () => {
    const s = (trees(PC) as unknown as { sessions: Parameters<typeof sessionGroups>[0] }).sessions;
    expect(groupOf(s[1]!, s, PC)).toEqual({ name: 'Atelier de fleurs', ids: ['otto', 'pim', 'ida'] });
    expect(groupOf(s[3]!, s, PC)).toEqual({ name: 'Sans projet', ids: ['bix', 'lu'] });
  });

  it('« Écrire au groupe » of a project leaves out OpenRig\'s seats at work in it', () => {
    const s = (trees(PC) as unknown as { sessions: Parameters<typeof sessionGroups>[0] }).sessions;
    const seat = { ...s[1]!, id: 'seat', rig: { name: 'atelier-x', role: 'dev' } };
    expect(groupOf(s[1]!, [...s, seat], PC).ids).toEqual(['otto', 'pim', 'ida']);
    expect(groupOf(seat, [...s, seat], PC).ids).toEqual(['seat']);
  });

  it('a project named « Sans projet » stays apart from what is in none', () => {
    const s = (trees(PC) as unknown as { sessions: Parameters<typeof sessionGroups>[0] }).sessions;
    const groups = sessionGroups(s, null, PC.map((p, i) => (i === 0 ? { ...p, name: 'Sans projet' } : p)));
    expect(groups.filter(g => g.name === 'Sans projet')).toHaveLength(2);
    expect(new Set(groups.map(g => g.id)).size).toBe(groups.length);
  });
});

describe('Monter / Descendre (card 6)', () => {
  it('a long press without moving opens the actions, which gain Monter and Descendre; Descendre sends the project\'s new order', () => {
    vi.useFakeTimers();
    const t = setup();
    t.deliver(calm());
    render(<Home store={t.store} />);
    expect(rows('ledge')).toEqual(['pim', 'ida', 'nova']);
    const first = within(screen.getByRole('region', { name: 'ledge' })).getAllByRole('link')[0]!;
    longPress(first);
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByRole('button', { name: 'Monter' })).toBeDisabled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Descendre' }));
    expect(t.of('session.order').map(m => [m.project, m.ids])).toEqual([['ledge', ['ida', 'pim', 'nova']]]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays among the sessions in the same state; what is sent keeps every other place', () => {
    vi.useFakeTimers();
    const t = setup();
    const at = (n: number) => `2026-10-14T08:0${n}:00.000Z`;
    const p = { project: 'ledge', projectId: 'ledge' };
    const snap = fleet({ ledge: ['f1', 'w', 'f2'] }) as unknown as { sessions: unknown[] };
    t.deliver({ ...snap, sessions: [session('f1', { ...p, name: 'Flo', startedAt: at(0) }), session('w', { ...p, name: 'Wim', state: 'working', startedAt: at(1) }), session('f2', { ...p, name: 'Fay', startedAt: at(2) })] } as never);
    render(<Home store={t.store} />);
    expect(rows('ledge')).toEqual(['w', 'f1', 'f2']);
    const links = () => within(screen.getByRole('region', { name: 'ledge' })).getAllByRole('link');
    longPress(links()[0]!);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Monter' })).toBeDisabled();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descendre' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    longPress(links()[1]!);
    const sheets = screen.getAllByRole('dialog');
    fireEvent.click(within(sheets[sheets.length - 1]!).getByRole('button', { name: 'Descendre' }));
    expect(t.of('session.order').map(m => m.ids)).toEqual([['f2', 'w', 'f1']]);
  });

  it('once the PC applied it, the move is said for screen readers; refused as stale, it is said on screen', async () => {
    vi.useFakeTimers();
    const t = setup();
    t.deliver(calm());
    render(<Home store={t.store} />);
    const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
    longPress(within(screen.getByRole('region', { name: 'ledge' })).getAllByRole('link')[0]!);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descendre' }));
    result(t, 'session.order', 'applied');
    await settle();
    expect(document.querySelector('[data-reorder-said]')).toHaveTextContent('Pim est maintenant 2e sur 3 dans ledge.');
    longPress(within(screen.getByRole('region', { name: 'ledge' })).getAllByRole('link')[0]!);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Descendre' }));
    result(t, 'session.order', 'rejected', 'stale');
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('Pim n\'a pas été déplacé : la liste a changé entre-temps. Réessaie.');
  });

  it('a project\'s heading, held without moving: its name, Monter and Descendre; Descendre sends project.order', () => {
    vi.useFakeTimers();
    const t = setup();
    t.deliver(fleet());
    render(<Home store={t.store} />);
    const heading = screen.getByRole('region', { name: 'ledge' }).firstElementChild!;
    longPress(heading);
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByRole('heading')).toHaveTextContent('ledge');
    expect(within(sheet).getByRole('button', { name: 'Monter' })).toBeDisabled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Descendre' }));
    expect(t.of('project.order').map(m => m.ids)).toEqual([['skyline', 'ledge']]);
  });

  it('offline, or a PC without the kept order: the actions have no Monter', () => {
    vi.useFakeTimers();
    const t = setup();
    t.deliver(fleet({}, false));
    render(<Home store={t.store} />);
    longPress(within(screen.getByRole('region', { name: 'ledge' })).getAllByRole('link')[0]!);
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Monter' })).toBeNull();
  });
});
