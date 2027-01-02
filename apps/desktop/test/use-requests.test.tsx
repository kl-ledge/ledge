// The state behind the requests of a chat, where a pane changes session or closes midway (session/useRequests).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { Task } from '@ledge/protocol';
import { createSessionMemory } from '../src/session/memory';
import { resetRequestsForTests, useRequests } from '../src/session/useRequests';
import type { TasksApi } from '../src/tasks/useTasksApi';

const AT = '2026-11-04T10:00:00.000Z';
const ask = (id: string, giver: string): Task => ({ id, title: id, text: '- Yes\n- No', giver, giverName: giver, owner: 'ledge', ownerName: 'Ledge', state: 'open', at: AT, updatedAt: AT, log: [] });
beforeEach(() => resetRequestsForTests());
afterEach(() => cleanup());

function chat() {
  const memory = createSessionMemory();
  const tasksApi = { tasks: [ask('t1', 'otto')], answer: vi.fn() } as unknown as TasksApi;
  const hook = renderHook(({ session }) => useRequests({ session, tasksApi, memory, memoKey: session, off: false, held: false }), { initialProps: { session: 'otto' } });
  return { memory, ...hook };
}

it('a text set aside by a choice comes back to the field when the chat closes', () => {
  const { memory, result, unmount } = chat();
  act(() => memory.set('otto', { draft: 'Neither' }));
  act(() => result.current.choose(0));
  expect(memory.get('otto').draft).toBe('');
  unmount();
  expect(memory.get('otto').draft).toBe('Neither');
});

it('a pane that goes to another session does not take the request left behind for one handled elsewhere', () => {
  const { memory, result, rerender } = chat();
  act(() => memory.set('otto', { draft: 'Neither' }));
  act(() => memory.set('nova', { draft: 'Hello' }));
  rerender({ session: 'nova' });
  expect(result.current.gone).toBeNull();
  expect(memory.get('nova').draft).toBe('Hello');
  expect(memory.get('otto').draft).toBe('Neither');
});
