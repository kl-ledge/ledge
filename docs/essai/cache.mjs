// A tiny cache, only for a trial.
export function makeCache(now = Date.now) {
  const kept = new Map();
  return {
    set(key, value) { kept.set(key, { value, at: now() }); },
    get(key) { return kept.get(key)?.value; }
  };
}
