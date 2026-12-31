import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { forgetSlashCommands } from '@ledge/fleet/slashCommands';
import type { DaemonClient } from '@ledge/fleet';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { ServerMessage, Session, ThreadItem } from '@ledge/protocol';
import type { Decisions } from '../src/fleet/decisions';
import { LangProvider } from '../src/i18n/lang';
import type { SessionActions } from '../src/manage/useSessionActions';
import { ScreenKeysContext, type ScreenKeys } from '../src/nav/screenKeys';
import type { NavState } from '../src/nav/state';
import { askAside, asidesOf, resetAsidesForTests } from '../src/session/asides';
import { createSessionMemory, type SessionMemory } from '../src/session/memory';
import { SessionPage, type SessionPageProps } from '../src/session/SessionPage';

// The session page of a popup, and the same session open in a tab at the same time.
const AT = '2026-12-30T10:00:00.000Z';
const PLAN = '# Plant the hedge\n\nA quiet corner.\n\n1. Dig\n2. Water';
const ITEMS: ThreadItem[] = [{ kind: 'prompt', id: 'p1', at: AT, turn: 1, text: 'Plant it' }, { kind: 'reply', id: 'r1', at: AT, turn: 1, text: 'See [the note](docs/note.md).' }];
const otto = fakeSession('otto', { name: 'Otto', cwd: '/w/garden', state: 'idle', model: 'claude-opus-5-6', branch: 'spring' });
const heard = new Set<(m: ServerMessage) => void>();
const client = { send: vi.fn(), on: () => () => {}, onMessage: (fn: (m: ServerMessage) => void) => { heard.add(fn); return () => { heard.delete(fn); }; } } as unknown as DaemonClient;
const decisions = { busy: () => false, landed: null, decide: vi.fn(() => true), reply: vi.fn(() => true), answer: vi.fn() } as unknown as Decisions;
const nav = { place: { kind: 'overview' } } as unknown as NavState;
const dispatch = vi.fn(), onChanges = vi.fn();
let keys: ScreenKeys, memory: SessionMemory;

function page(session: Session, extra: Partial<SessionPageProps> = {}) {
  return <SessionPage session={session} helper={null} items={ITEMS} nav={nav} dispatch={dispatch} decisions={decisions} waits={new Map()} actions={{} as SessionActions} memory={memory} notify={() => {}}
    onShowKids={() => {}} onPanel={() => {}} split={0.5} onSplit={() => {}} client={client} view="thread" onView={() => {}} files={[]} changes={{ shown: false, listOpen: false, closeList: () => {}, step: () => {} }}
    onAllChanges={() => {}} api={{ current: null }} onOpenShell={() => {}} onChanges={onChanges} {...extra} />;
}
const tree = (pages: ReactNode[]) => <LangProvider lang="en"><ScreenKeysContext value={keys}>{pages.map((p, i) => <div key={i}>{p}</div>)}</ScreenKeysContext></LangProvider>;
const show = (...pages: ReactNode[]) => render(tree(pages));
const fields = () => screen.getAllByRole<HTMLTextAreaElement>('textbox', { name: 'Reply to the agent' });
const escape = () => {
  let taken = false;
  act(() => { taken = keys.current!({ key: 'Escape', target: document.body, repeat: false } as unknown as KeyboardEvent); });
  return taken;
};

beforeEach(() => { keys = { current: null }; memory = createSessionMemory(); heard.clear(); vi.clearAllMocks(); resetAsidesForTests(); });
afterEach(cleanup);

describe('a session shown twice', () => {
  it('a draft typed in the popup shows in the open tab, and back', () => {
    show(page(otto, { ide: true }), page(otto, { compact: true }));
    const [tab, popup] = fields();
    fireEvent.change(popup!, { target: { value: 'Water it' } });
    expect(tab).toHaveValue('Water it');
    fireEvent.change(tab!, { target: { value: 'Water it twice' } });
    expect(popup).toHaveValue('Water it twice');
  });

  it('a sent draft leaves both, a refused one comes back in both', () => {
    show(page(otto, { ide: true }), page(otto, { compact: true }));
    fireEvent.change(fields()[1]!, { target: { value: 'Go' } });
    fireEvent.keyDown(fields()[1]!, { key: 'Enter' });
    expect(fields().map(f => f.value)).toEqual(['', '']);
    act(() => { vi.mocked(decisions.reply).mock.calls[0]![2]!('Go'); });
    expect(fields().map(f => f.value)).toEqual(['Go', 'Go']);
  });

  it('what a stop gives back is written once', () => {
    show(page(otto, { ide: true }), page(otto, { compact: true }));
    act(() => { const m = { type: 'session.queue.restored', id: 'otto', texts: ['Then rake'] } as ServerMessage; for (const fn of [...heard]) fn(m); });
    expect(fields().map(f => f.value)).toEqual(['Then rake', 'Then rake']);
  });

  it('the popup closing leaves the tab its asides', () => {
    askAside(client, 'otto', 'Why a hedge?');
    const { rerender } = show(page(otto, { ide: true }), page(otto, { compact: true }));
    rerender(tree([page(otto, { ide: true })]));
    vi.useFakeTimers();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(asidesOf('otto')).toHaveLength(1);
    // Its tab closed too, nothing shows them.
    rerender(tree([]));
    expect(asidesOf('otto')).toHaveLength(0);
    vi.useRealTimers();
  });

  it('a popup closed without a tab forgets its asides, unless a tab takes over', () => {
    vi.useFakeTimers();
    try {
      for (const taken of [true, false]) {
        askAside(client, 'otto', 'Why a hedge?');
        const { rerender, unmount } = show(page(otto, { compact: true }));
        rerender(tree([]));
        act(() => { vi.advanceTimersByTime(200); });
        if (taken) rerender(tree([page(otto, { ide: true })]));
        act(() => { vi.advanceTimersByTime(5000); });
        expect(asidesOf('otto')).toHaveLength(taken ? 1 : 0);
        unmount();
      }
    } finally { vi.useRealTimers(); }
  });

  it('the « / » list opens in the field that has the focus, and asks once', () => {
    forgetSlashCommands();
    show(page(otto, { ide: true }), page(otto, { compact: true }));
    const [tab, popup] = fields(), lists = () => fields().map(f => f.closest('form')!.querySelector('.slash-menu') !== null);
    const asked = () => vi.mocked(client.send).mock.calls.filter(([m]) => m.type === 'session.commands').length;
    act(() => popup!.focus());
    fireEvent.change(popup!, { target: { value: '/' } });
    expect(lists()).toEqual([false, true]);
    expect(asked()).toBe(1);
    act(() => tab!.focus());
    expect(lists()).toEqual([true, false]);
    fireEvent.keyDown(tab!, { key: 'Escape' });
    expect(lists()).toEqual([false, false]);
  });
});

describe('the compact page', () => {
  it('has the thread and the reply, without the heading nor the bar outside the field', () => {
    show(page(otto, { compact: true }));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(document.querySelector('.pane-heading')).toBeNull();
    expect(document.querySelector('.ide-bar:not(.in-field)')).toBeNull();
    expect(screen.getByText('Plant it')).toBeVisible();
    expect(fields()).toHaveLength(1);
  });

  it('takes the keyboard on arrival, unless a decision waits for its keys', () => {
    show(page(otto, { compact: true }));
    expect(fields()[0]).toHaveFocus();
    cleanup();
    show(page({ ...otto, state: 'waiting_permission', pending: { kind: 'permission', text: 'npm test', source: 'hook' } } as Session, { compact: true }));
    expect(fields()[0]).not.toHaveFocus();
  });

  it('Escape in the empty field goes on to what holds the page, and stops nothing', () => {
    const omp = { ...otto, tool: 'omp', backend: 'omp-rpc', tmuxSession: null, state: 'working' } as unknown as Session;
    show(page(omp, { compact: true }));
    const seen = vi.fn();
    window.addEventListener('keydown', seen);
    fireEvent.keyDown(fields()[0]!, { key: 'Escape' });
    window.removeEventListener('keydown', seen);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(client.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'session.interrupt' }));
  });

  it('a plan is read over the thread, and Escape closes it first', () => {
    show(page({ ...otto, state: 'waiting_permission', pending: { kind: 'plan', text: PLAN, plan: PLAN, source: 'hook' } } as unknown as Session, { compact: true }));
    fireEvent.click(screen.getAllByRole('button', { name: /Read the plan/ })[0]!);
    expect(document.querySelector('.side-pane')).toBeVisible();
    expect(escape()).toBe(true);
    expect(document.querySelector('.side-pane')).toBeNull();
    expect(escape()).toBe(false);
  });

  it('a document opens in the tab, not beside the thread', () => {
    show(page(otto, { compact: true }));
    fireEvent.click(screen.getByText('the note'));
    expect(document.querySelector('.side-pane')).toBeNull();
    expect(dispatch).toHaveBeenCalledWith({ type: 'open', id: 'otto', doc: expect.stringContaining('note.md') });
  });
});
