import { describe, expect, it, vi } from 'vitest';
import { createSessionMemory } from '../src/session/memory';

describe('the session memory tells its readers', () => {
  it('those of that key only, once a value changed, until they leave', () => {
    const memory = createSessionMemory(), otto = vi.fn(), nova = vi.fn();
    const leave = memory.subscribe('otto', otto);
    memory.subscribe('nova', nova);
    memory.set('otto', { draft: 'Hello' });
    expect(otto).toHaveBeenCalledTimes(1);
    expect(memory.get('otto').draft).toBe('Hello');
    expect(nova).not.toHaveBeenCalled();
    memory.set('otto', { draft: 'Hello' });
    expect(otto).toHaveBeenCalledTimes(1);
    leave();
    memory.set('otto', { draft: '' });
    expect(otto).toHaveBeenCalledTimes(1);
  });

  it('a reader that leaves while it is told keeps the others told', () => {
    const memory = createSessionMemory(), last = vi.fn();
    const leave: () => void = memory.subscribe('otto', () => leave());
    memory.subscribe('otto', last);
    memory.set('otto', { draft: 'a' });
    expect(last).toHaveBeenCalledTimes(1);
  });
});
