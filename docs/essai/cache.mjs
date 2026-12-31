// A tiny cache, only for a trial.
export function makeCache(ttlSeconds, now = Date.now) {
  const kept = new Map();
  return {
    set(key, value) { kept.set(key, { value, at: now() }); },
    get(key) {
      const entry = kept.get(key);
      if (!entry) return undefined;
      if (now() - entry.at > ttlSeconds) {
        return undefined;
      }
      return entry.value;
    }
  };
}
