// The TTL is in seconds.
// Trial only: never imported.
// A tiny cache, only for a trial.
export function makeCache(ttlSeconds, now = Date.now) {
  const kept = new Map();
  return {
    // The number of entries kept, expired ones included until they are overwritten.
    get size() { return kept.size; },
    set(key, value) { kept.set(key, { value, at: now() }); },
    get(key) {
      const entry = kept.get(key);
      if (!entry) return undefined;
      // The clock gives milliseconds (Date.now), the TTL seconds: convert before comparing.
      if (now() - entry.at > ttlSeconds * 1000) {
        return undefined;
      }
      return entry.value;
    }
  };
}

// The number of entries kept, for the trial.
export const sizeOf = cache => cache.size;
