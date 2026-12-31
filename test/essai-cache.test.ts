import { describe, expect, it } from 'vitest';
import { makeCache } from '../docs/essai/cache.mjs';

// The clock is injected in milliseconds, like Date.now. The TTL is given in seconds.
describe('essai cache TTL', () => {
  it('keeps an entry for the whole TTL given in seconds', () => {
    let clock = 0;
    const cache = makeCache(60, () => clock);
    cache.set('a', 1);
    clock = 1_000; // one second later: far from the 60 s TTL
    expect(cache.get('a')).toBe(1);
    clock = 59_999;
    expect(cache.get('a')).toBe(1);
  });

  it('drops an entry once the TTL in seconds has passed', () => {
    let clock = 0;
    const cache = makeCache(60, () => clock);
    cache.set('a', 1);
    clock = 60_001;
    expect(cache.get('a')).toBeUndefined();
  });

  it('exposes the number of entries kept as size', () => {
    const cache = makeCache(60, () => 0);
    expect(cache.size).toBe(0);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.size).toBe(2);
  });
});
