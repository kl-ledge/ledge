// The state behind the requests of a chat (session/useRequests): which one shows, and that a text never changes recipient by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { Task } from '@ledge/protocol';
import { createSessionMemory } from '../src/session/memory';
import { resetRequestsForTests, revealRequest, useRequests } from '../src/session/useRequests';
import { ANSWER_SILENT, type TasksApi } from '../src/tasks/useTasksApi';

const at = (n: number) => `2026-11-04T10:00:0${n}.000Z`;
const ask = (n: number, extra: Partial<Task> = {}): Task => ({ id: `t${n}`, title: `t${n}`, text: '- Yes\n- No', giver: 'otto', giverName: 'otto', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: at(n), updatedAt: at(n), log: [], ...extra });
beforeEach(() => resetRequestsForTests());
afterEach(() => cleanup());

function chat(tasks: Task[] = [ask(1)], answer: TasksApi['answer'] = vi.fn(() => new Promise<undefined>(() => {}))) {
  const memory = createSessionMemory(), writing = { current: false };
  const hook = renderHook(({ session, tasks, quiet }) => useRequests({ session, tasksApi: { tasks, answer } as unknown as TasksApi, memory, memoKey: session, off: quiet, held: false, writing }), { initialProps: { session: 'otto', tasks, quiet: false } });
  const now = () => hook.result.current;
  return {
    memory, answer, writing, now, ...hook,
    /** The field the chat shows: what it holds, and what typing in it does. */
    field: () => memory.get(now().answering(false)?.field ?? 'otto').draft,
    type: (text: string) => act(() => memory.set(now().answering(false)?.field ?? 'otto', { draft: text })),
    to: () => now().answering(false)?.title ?? null,
    tasks: (next: Task[]) => hook.rerender({ session: 'otto', tasks: next, quiet: false }),
    reveal: (id: string) => act(() => revealRequest(tasks, id)),
    lines: () => now().lines.map(t => t.id)
  };
}

describe('the one shown', () => {
  it('« Answer » on a line opens that very request, and the one that was open takes a line', () => {
    const c = chat([ask(1), ask(2)]);
    act(() => c.now().fold('t1')); act(() => c.now().fold('t2'));
    act(() => c.now().unfold('t1'));
    expect([c.now().shown?.id, c.lines()]).toEqual(['t1', ['t2']]);
    act(() => c.now().unfold('t2'));
    expect([c.now().shown?.id, c.lines()]).toEqual(['t2', ['t1']]);
    act(() => c.now().unfold('t1'));
    expect([c.now().shown?.id, c.lines()]).toEqual(['t1', ['t2']]);
  });

  it('the island’s notice shows its request, two being open', () => {
    const c = chat([ask(1), ask(2), ask(3)]);
    c.reveal('t2');
    expect([c.now().shown?.id, c.lines()]).toEqual(['t2', ['t1']]);
    act(() => c.now().unfold('t1'));
    c.reveal('t3');
    expect([c.now().shown?.id, c.lines()]).toEqual(['t3', ['t1', 't2']]);
  });

  it('the older ones all take a line, not only the one in front', () => {
    const c = chat([ask(1), ask(2), ask(3)]);
    c.reveal('t3');
    expect([c.now().shown?.id, c.lines()]).toEqual(['t3', ['t1', 't2']]);
  });

  it('the island’s notice shows its request over « Already handled elsewhere », whose text is not lost', () => {
    const c = chat([ask(1), ask(2)]);
    c.type('Mine');
    c.tasks([ask(1, { state: 'done', result: 'Theirs' }), ask(2)]);
    expect([c.now().gone?.task.id, c.now().shown]).toEqual(['t1', null]);
    c.reveal('t2');
    expect([c.now().gone, c.now().shown?.id, c.field()]).toEqual([null, 't2', '']);
    c.tasks([ask(1, { state: 'done', result: 'Theirs' }), ask(2, { state: 'dropped' })]);
    expect([c.now().gone?.task.id, c.field()]).toEqual(['t1', 'Mine']);
  });
});

describe('a text keeps its recipient', () => {
  it('each question has its own, the ordinary message too', () => {
    const c = chat([ask(1), ask(2)]);
    act(() => c.now().fold('t1'));
    c.type('For the second');
    act(() => c.now().unfold('t1'));
    expect([c.to(), c.field()]).toEqual(['t1', '']);
    c.type('For the first');
    act(() => c.now().unfold('t2'));
    expect([c.to(), c.field()]).toEqual(['t2', 'For the second']);
    act(() => c.now().fold('t2'));
    expect([c.to(), c.field()]).toEqual([null, '']);
    c.type('Hello');
    act(() => c.now().unfold('t1'));
    expect([c.to(), c.field()]).toEqual(['t1', 'For the first']);
    act(() => c.now().fold('t1'));
    expect(c.field()).toBe('Hello');
  });

  it('the island’s notice sets the message being written aside, and gives it back', () => {
    const c = chat([ask(1)]);
    act(() => c.now().fold('t1'));
    c.type('Hello');
    c.reveal('t1');
    expect([c.to(), c.field()]).toEqual(['t1', '']);
    act(() => c.now().fold('t1'));
    expect([c.to(), c.field()]).toEqual([null, 'Hello']);
  });

  it('a question that comes while the field is in use, even without a word yet, comes folded', () => {
    const c = chat([]);
    c.writing.current = true;
    c.tasks([ask(1)]);
    expect([c.to(), c.lines()]).toEqual([null, ['t1']]);
  });

  it('what a choice set aside goes back to its own question, the chat closed or another one opened', () => {
    const c = chat([ask(1), ask(2)]);
    c.type('Neither');
    act(() => c.now().choose(0));
    expect(c.field()).toBe('');
    act(() => c.now().unfold('t2'));
    expect([c.to(), c.field()]).toEqual(['t2', '']);
    act(() => c.now().unfold('t1'));
    expect(c.field()).toBe('Neither');
    act(() => c.now().choose(0));
    const was = c.now().answering(false)!.field;
    c.unmount();
    expect(c.memory.get(was).draft).toBe('Neither');
  });

  it('a pane that goes to another session leaves the request behind as it is', () => {
    const c = chat([ask(1)]);
    c.type('Neither');
    act(() => c.memory.set('nova', { draft: 'Hello' }));
    c.rerender({ session: 'nova', tasks: [ask(1)], quiet: false });
    expect([c.now().gone, c.to(), c.memory.get('nova').draft]).toEqual([null, null, 'Hello']);
    c.rerender({ session: 'otto', tasks: [ask(1)], quiet: false });
    expect([c.to(), c.field()]).toEqual(['t1', 'Neither']);
  });
});

describe('a question closes with an answer not sent', () => {
  const closed = (extra: Partial<Task> = {}) => ask(1, { state: 'done', result: 'Theirs', ...extra });

  it('the text stays in the field, still that question’s and sent nowhere; « Close » leaves it to the ordinary message', () => {
    const c = chat();
    c.type('Mine');
    c.tasks([closed()]);
    expect([c.now().gone?.task.id, c.to(), c.field()]).toEqual(['t1', 't1', 'Mine']);
    act(() => c.now().answering(false)!.send('Mine'));
    expect(c.answer).not.toHaveBeenCalled();
    act(() => c.now().dismissGone());
    expect([c.now().gone, c.to(), c.field()]).toEqual([null, null, 'Mine']);
  });

  it('what was added to an answer that arrived shows at once, another request waiting', async () => {
    const c = chat([ask(1), ask(2)], vi.fn(async (): Promise<string | undefined> => ANSWER_SILENT));
    c.type('Yes');
    await act(async () => c.now().answering(false)!.send('Yes'));
    c.type('Yes, and tell Nova');
    c.tasks([ask(1, { state: 'done', result: 'Yes' }), ask(2)]);
    expect([c.now().gone?.task.id, c.field()]).toEqual(['t1', 'Yes, and tell Nova']);
    act(() => c.now().dismissGone());
    expect([c.now().gone, c.memory.get('otto').draft]).toEqual([null, 'Yes, and tell Nova']);
  });

  it('what an option sent instead had set aside is no answer left behind: « Later », then closed with that option, shows no card', async () => {
    const c = chat([ask(1)], vi.fn(async (): Promise<string | undefined> => ANSWER_SILENT));
    c.type('Neither');
    act(() => c.now().choose(0));
    await act(async () => c.now().send('Yes'));
    expect(c.now().error).toBe('silent');
    act(() => c.now().fold('t1'));
    c.tasks([ask(1, { state: 'done', result: 'Yes' })]);
    expect([c.now().gone, c.to(), c.field()]).toEqual([null, null, '']);
  });

  it('the card open when it closes says whether someone else answered', () => {
    for (const [end, ended] of [[closed(), false], [ask(1, { state: 'dropped' }), true]] as const) {
      resetRequestsForTests();
      const c = chat();
      c.type('Mine');
      c.tasks([end]);
      expect([end.state, c.now().gone?.ended, c.now().gone?.arrived, c.field()]).toEqual([end.state, ended, false, 'Mine']);
      c.unmount();
    }
  });

  it('« Close » keeps the message set aside, before it', () => {
    const c = chat();
    act(() => c.now().fold('t1')); c.type('Hello'); act(() => c.now().unfold('t1')); c.type('Mine');
    c.tasks([closed()]);
    act(() => c.now().dismissGone());
    expect(c.field()).toBe('Hello\n\nMine');
  });

  it('folded, its asker ended, or its chat shut meanwhile: found again all the same', () => {
    for (const how of ['folded', 'dropped', 'away'] as const) {
      const c = chat();
      c.type('Mine');
      if (how === 'folded') act(() => c.now().fold('t1'));
      if (how === 'away') c.rerender({ session: 'nova', tasks: [ask(1)], quiet: false });
      const end = how === 'dropped' ? ask(1, { state: 'dropped' }) : closed();
      if (how === 'away') c.rerender({ session: 'nova', tasks: [end], quiet: false });
      c.rerender({ session: 'otto', tasks: [end], quiet: how === 'dropped' });
      expect([how, c.now().gone?.task.id, c.field()]).toEqual([how, 't1', 'Mine']);
      act(() => c.now().dismissGone());
      expect([c.now().gone, c.field()]).toEqual([null, 'Mine']);
      c.unmount(); resetRequestsForTests();
    }
  });

  it('only the very answer sent from here is mine', async () => {
    const sentThen = async (text: string, end: Partial<Task>, reason?: string) => {
      resetRequestsForTests();
      const c = chat([ask(1)], vi.fn(async () => reason as undefined));
      c.type(text);
      // The daemon says the task is closed before it answers.
      act(() => c.now().answering(false)!.send(text));
      if (reason) await act(async () => {});
      c.tasks([ask(1, { state: 'done', ...end })]);
      const seen = c.now().gone ? c.field() : null;
      c.unmount();
      return seen;
    };
    expect(await sentThen('Yes, but wait', { result: 'Yes' }, 'the task t1 is closed')).toBe('Yes, but wait');
    expect(await sentThen('Yes, but wait', { result: 'Yes' })).toBe('Yes, but wait');
    expect(await sentThen('Yes', {}, ANSWER_SILENT)).toBe('Yes');
    expect(await sentThen('Yes,\nbut wait', { result: 'Yes, but wait' })).toBeNull();
    expect(await sentThen('Yes, but wait', { result: 'Yes, b…' })).toBeNull();
  });

  it('what was added to an answer that did arrive, Ledge saying nothing, is found again', async () => {
    for (const how of ['open', 'cut short', 'folded', 'away', 'archived', 'late'] as const) {
      resetRequestsForTests();
      let say = (_: string | undefined) => {};
      const c = chat([ask(1)], vi.fn(() => new Promise<string | undefined>(done => { say = done; })));
      c.type('Yes');
      act(() => c.now().answering(false)!.send('Yes'));
      if (how !== 'late') await act(async () => say(ANSWER_SILENT));
      c.type('Yes, and tell Nova');
      const end = ask(1, { state: 'done', result: how === 'cut short' ? 'Ye…' : 'Yes' }), off = how === 'archived';
      if (how === 'folded') act(() => c.now().fold('t1'));
      if (how === 'away') c.rerender({ session: 'nova', tasks: [ask(1)], quiet: false });
      if (how === 'away') c.rerender({ session: 'nova', tasks: [end], quiet: false });
      c.rerender({ session: 'otto', tasks: [end], quiet: off });
      if (how === 'late') await act(async () => say(undefined));
      expect([how, c.now().gone, c.field()]).toMatchObject([how, { task: { id: 't1' }, text: 'Yes, and tell Nova', ended: true, arrived: true }, 'Yes, and tell Nova']);
      act(() => c.now().dismissGone());
      expect([how, c.now().gone, c.to(), c.field()]).toEqual([how, null, null, 'Yes, and tell Nova']);
      c.unmount();
    }
  });
});
