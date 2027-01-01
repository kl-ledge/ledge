import { expect, it } from 'vitest';
import { createStore } from '../../src/state/store';
import { fakeLink, MemoryStorage } from './helpers';

it('what removed screens kept on the phone goes at the start; the rest stays', () => {
  const storage = new MemoryStorage();
  const gone = ['ledge.mobile.forge', 'ledge.mobile.sessions.filter', 'ledge.mobile.sessions.mode'];
  for (const k of [...gone, 'ledge.mobile.sessions.groupBy']) storage.setItem(k, 'x');
  createStore(fakeLink('ready').link, storage).close();
  expect(gone.filter(k => storage.getItem(k) !== null)).toEqual([]);
  expect(storage.getItem('ledge.mobile.sessions.groupBy')).toBe('x');
});
